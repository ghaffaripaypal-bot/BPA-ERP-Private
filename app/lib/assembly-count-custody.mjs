import {returnedHolderIssueSql} from './holder-custody-ledger.mjs';
const all=async(db,q,...args)=>(await db.prepare(q).bind(...args).all()).results;
const conflict="json('ASSEMBLY_EXECUTION_CONFLICT')";
const sameRow=(db,table,row)=>{const columns=Object.keys(row);return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM ${table} WHERE ${columns.map(c=>c+' IS ?').join(' AND ')}) THEN 1 ELSE ${conflict} END`).bind(...columns.map(c=>row[c]));};
const outgoing=m=>m.quantity<0||['out','count_adjustment_out','production_consume','ledger_baseline_out'].includes(m.movement_type);
/** Aliases come only from the sealed count manifest and its exact catalog ID. */
export async function countedBaselineIdentities(db){
 const histories=await all(db,"SELECT h.id,h.count_id,h.detail FROM inventory_count_history h JOIN inventory_counts c ON c.id=h.count_id WHERE h.action='assembly_current_baseline' AND c.status='approved'");
 const identities=new Map();
 for(const h of histories){const receipt=JSON.parse(h.detail);if(!Array.isArray(receipt.rows))continue;
  const count=await db.prepare("SELECT id,status FROM inventory_counts WHERE id=? AND status='approved'").bind(h.count_id).first();
  const actual=await all(db,'SELECT i.id,i.warehouse_id,i.catalog_item_id,i.unit,c.code,c.name,c.base_unit,c.is_active,l.id line_id,l.actual_qty,l.system_qty FROM inventory_count_lines l JOIN inventory_items i ON i.id=l.inventory_item_id JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE l.count_id=?',h.count_id);
  for(const row of receipt.rows){if(row.kind!=='raw')continue;const item=actual.find(i=>i.id===row.itemId);if(!item||item.warehouse_id!==receipt.warehouseId||item.catalog_item_id!==row.catalogId||item.code!==row.catalogCode||item.name!==row.catalogName||item.unit!==row.unit||item.base_unit!==row.unit||item.is_active!==1||item.system_qty!==0||item.actual_qty!==row.quantity)continue;
   identities.set(item.id,{family:row.family,recovered:row.provenanceKind==='counted_recovered_holder',names:[row.stageName,...(Array.isArray(row.stageAliases)?row.stageAliases:[])],guards:[sameRow(db,'inventory_count_history',h),sameRow(db,'inventory_counts',count),sameRow(db,'inventory_count_lines',{id:item.line_id,count_id:h.count_id,inventory_item_id:item.id,system_qty:0,actual_qty:row.quantity}),sameRow(db,'inventory_catalog',{id:row.catalogId,code:row.catalogCode,name:row.catalogName,base_unit:row.unit,is_active:1})]});
  }
 }
 return identities;
}
/** Count-origin custody is not an assembly production or demontage receipt.
 * Only the genuinely approved baseline line and its one count credit establish
 * capacity. Later generic credits cannot revive spent custody entitlement. */
export async function countedHolderSources(db,{recordId='',restoringMovementIds=[]}={}){
 const histories=await all(db,"SELECT h.count_id,h.detail FROM inventory_count_history h JOIN inventory_counts c ON c.id=h.count_id WHERE h.action='assembly_current_baseline' AND c.status='approved' ORDER BY h.count_id");
 const receiptRows=await all(db,'SELECT * FROM assembly_module_receipts ORDER BY record_id,revision_no'),claims=new Set(),latest=new Map();
 for(const r of receiptRows){const data=JSON.parse(r.receipt_json);for(const a of data.allocations||[])if(a.kind==='count_reuse_custody')claims.add(a.movementId);latest.set(r.record_id,data);}
 const output=[];
 for(const h of histories){const receipt=JSON.parse(h.detail);if(!Array.isArray(receipt.rows))continue;
  for(const source of receipt.rows.filter(r=>r.sourceRow===19&&r.family==='stapler'&&r.kind==='raw'&&r.provenanceKind==='counted_recovered_holder')){
   const count=await db.prepare("SELECT * FROM inventory_counts WHERE id=? AND status='approved'").bind(h.count_id).first(),line=await db.prepare('SELECT * FROM inventory_count_lines WHERE count_id=? AND inventory_item_id=?').bind(h.count_id,source.itemId).first(),item=await db.prepare('SELECT id,warehouse_id,catalog_item_id,item_name,unit,lot_number FROM inventory_items WHERE id=?').bind(source.itemId).first(),catalog=await db.prepare('SELECT id,code,name,base_unit,is_active FROM inventory_catalog WHERE id=?').bind(source.catalogId).first();
   if(!count||count.count_no!==receipt.countNo||!line||line.actual_qty!==source.quantity||line.system_qty!==0||!item||item.warehouse_id!==receipt.warehouseId||item.catalog_item_id!==source.catalogId||item.unit!=='عدد'||!catalog||catalog.is_active!==1||catalog.code!==source.catalogCode||catalog.base_unit!==item.unit||catalog.name!==source.catalogName)continue;
   const raw=await db.prepare('SELECT current_qty FROM inventory_items WHERE id=?').bind(item.id).first();
   const movements=await all(db,`SELECT m.id,m.movement_type,m.quantity,m.reference_no,${returnedHolderIssueSql} AS returned FROM inventory_movements m WHERE item_id=? ORDER BY m.id`,item.id),opening=movements.filter(m=>m.movement_type==='count_adjustment_in'&&m.reference_no===count.count_no&&m.quantity===source.quantity);
   if(opening.length!==1)continue;
   const used=[...latest].filter(([id,data])=>id!==recordId&&data.status!=='cancelled').reduce((n,[,data])=>n+(data.allocations||[]).filter(a=>a.kind==='count_reuse_custody'&&a.itemId===item.id&&a.sourceCountId===count.id).reduce((v,a)=>v+a.quantity,0),0);
   const external=movements.filter(m=>outgoing(m)&&!m.returned&&!claims.has(m.id)).reduce((n,m)=>n+Math.abs(m.quantity),0),capacity=Math.max(0,source.quantity-external),available=Math.max(0,Math.min(raw.current_qty,capacity-used));
   const moveSql=`SELECT json_group_array(json_object('id',id,'type',movement_type,'quantity',quantity,'reference',reference_no)) value FROM (SELECT id,movement_type,quantity,reference_no FROM inventory_movements WHERE item_id=? ${restoringMovementIds.length?'AND id NOT IN('+restoringMovementIds.map(()=>'?').join(',')+')':''} ORDER BY id)`,moveArgs=[item.id,...restoringMovementIds];
   const receiptSql="SELECT json_group_array(json_object('id',id,'record',record_id,'revision',revision_no,'data',receipt_json)) value FROM (SELECT id,record_id,revision_no,receipt_json FROM assembly_module_receipts WHERE record_id<>? ORDER BY id)",moves=(await db.prepare(moveSql).bind(...moveArgs).first()).value,otherReceipts=(await db.prepare(receiptSql).bind(recordId).first()).value;
   const guards=[sameRow(db,'inventory_counts',count),sameRow(db,'inventory_count_lines',line),sameRow(db,'inventory_items',item),sameRow(db,'inventory_catalog',catalog),sameRow(db,'inventory_count_history',h),db.prepare(`SELECT CASE WHEN (${moveSql})=? AND (${receiptSql})=? THEN 1 ELSE ${conflict} END`).bind(...moveArgs,moves,recordId,otherReceipts)];
   output.push({itemId:item.id,sourceCountId:count.id,sourceCountNo:count.count_no,sourceRow:19,sourceQuantity:source.quantity,available,capacity,used,external,guards,label:'هولدر برگشتی شمارش مصوب · '+count.count_no+' · '+available+' عدد'});
  }
 }
 return output;
}
