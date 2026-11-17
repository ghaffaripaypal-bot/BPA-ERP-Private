import {payloadHash} from './operation-payload.mjs';
import {isAssemblyMaintenanceOwner} from './assembly-maintenance-policy.mjs';
import {todayInTehran} from './factory-integrity.mjs';
import {parseReportDate} from './daily-work-report.mjs';

export const stockAddendumWarehouse='WHS-WH-ASSEMBLY';
export const stockAddendumScope='assembly:stock-addendum';
export class StockAddendumError extends Error {
 constructor(code,status=409){super(code);this.code=code;this.status=status;}
}
const fail=(code,status)=>{throw new StockAddendumError(code,status);};
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const first=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const guard=(db,sql,...args)=>db.prepare("SELECT CASE WHEN ("+sql+") THEN 1 ELSE json('ASSEMBLY_ADDENDUM_CONFLICT') END").bind(...args);
const idsSql="SELECT id FROM assembly_flow_versions LIMIT 1";
const duplicateSql="NOT EXISTS (SELECT 1 FROM audit_events WHERE action='assembly_stock_addendum' AND (entity_id=? OR CASE WHEN json_valid(after_data) THEN json_extract(after_data,'$.sourceSha256') END=?))";
const warehouseSql="SELECT id,code,name,is_active,keeper_user_id FROM warehouses WHERE id=? AND code='WH-ASSEMBLY' AND is_active=1";
const catalogSql='SELECT id,code,name,base_unit,is_active FROM inventory_catalog WHERE code=? COLLATE NOCASE ORDER BY id';
const stockSql="SELECT id,catalog_item_id,item_name,unit,current_qty,lot_number,supplier,item_category FROM inventory_items WHERE warehouse_id=? AND catalog_item_id=? ORDER BY id";
const stageSql='SELECT e.version_id,e.entity_key,e.family,e.name,e.kind,e.catalog_id,e.catalog_code,e.unit,e.stock_status FROM assembly_flow_stock_entities s JOIN assembly_flow_entities e ON e.version_id=s.version_id AND e.entity_key=s.entity_key WHERE s.item_id=? AND s.version_id=?';
const blockedSql="NOT EXISTS (SELECT 1 FROM inventory_counts WHERE warehouse_id=? AND (status='submitted' OR (status IN ('draft','returned') AND EXISTS (SELECT 1 FROM inventory_count_lines WHERE count_id=inventory_counts.id AND actual_qty IS NOT NULL)))) AND NOT EXISTS (SELECT 1 FROM warehouse_transfers WHERE (source_warehouse_id=? OR target_warehouse_id=?) AND status IN ('requested','dispatched'))";

async function inspect(db,user,payload,approval){
 if(!isAssemblyMaintenanceOwner(user)||!String(user.displayName||'').trim())fail('OWNER_REQUIRED',403);
 if(!approval||!sha(approval.manifestSha256)||!sha(approval.sourceSha256)||!sha(approval.archiveSha256)||approval.archiveSha256!==approval.independentRestoreArchiveSha256||approval.integrity!=='ok'||approval.foreignKeyViolations!==0)fail('APPROVAL_REQUIRED',403);
 const m=payload?.manifest,reason=typeof payload?.reason==='string'?payload.reason.trim():'';
 if(!m||await payloadHash(m)!==approval.manifestSha256||m.sourceSha256!==approval.sourceSha256||m.warehouseId!==stockAddendumWarehouse||typeof m.sourceDocument!=='string'||!/^[A-Z0-9-]{8,100}$/.test(m.sourceDocument)||!/^14\d\d\/\d\d\/\d\d$/.test(m.documentDate)||!parseReportDate(m.documentDate)||m.documentDate>todayInTehran())fail('APPROVED_MANIFEST_REQUIRED',422);
 if(approval.sourceKind!==undefined&&(approval.sourceKind!=='user-confirmed-transcript-v1'||m.sourceKind!==approval.sourceKind||m.sourceEvidence?.label!==approval.sourceEvidenceLabel||m.sourceEvidence?.imageHash!==null))fail('APPROVED_MANIFEST_REQUIRED',422);
 if(reason.length<5||reason.length>2000||approval.reason!==undefined&&reason!==approval.reason)fail('AUDIT_REASON_REQUIRED',422);
 if(!Array.isArray(m.rows)||m.rows.length!==5||new Set(m.rows.map(r=>r.catalogId)).size!==5||m.rows.some((r,index)=>r.sourceRow!==index+1||!r.catalogId||!r.code||!r.name||!r.anchorItemId||r.unit!=='عدد'||!Number.isSafeInteger(r.quantity)||r.quantity<=0||!['raw','existing-counted-stage'].includes(r.classification)))fail('EXACT_SOURCE_ROWS_REQUIRED',422);
 const sourceKey='IC-ADD-'+(await payloadHash({warehouseId:m.warehouseId,sourceDocument:m.sourceDocument})).slice(0,40);
 if(!(await first(db,'SELECT '+duplicateSql+' ok',sourceKey,m.sourceSha256)).ok)fail('ASSEMBLY_ADDENDUM_CONFLICT');
 const warehouse=await first(db,warehouseSql,m.warehouseId),version=(await first(db,idsSql))?.id;
 if(!warehouse||!version||approval.assemblyVersionId!==undefined&&version!==approval.assemblyVersionId)fail('ASSEMBLY_REFERENCE_REQUIRED');
 if(!(await first(db,'SELECT '+blockedSql+' ok',m.warehouseId,m.warehouseId,m.warehouseId)).ok)fail('ASSEMBLY_OPEN_COUNT_OR_TRANSFER');
 const guards=[
  guard(db,duplicateSql,sourceKey,m.sourceSha256),
  guard(db,blockedSql,m.warehouseId,m.warehouseId,m.warehouseId),
  guard(db,'('+idsSql+')=?',version),
  guard(db,'EXISTS (SELECT 1 FROM ('+warehouseSql+') WHERE name=? AND keeper_user_id IS ?)',m.warehouseId,warehouse.name,warehouse.keeper_user_id),
 ];
 const rows=[],snapshot=[];
 for(const r of m.rows){
  const catalogs=await all(db,catalogSql,r.code),catalog=catalogs[0];
  if(catalogs.length!==1||catalog.id!==r.catalogId||catalog.code!==r.code||catalog.base_unit!==r.unit||catalog.is_active!==1)fail('CATALOG_IDENTITY_CHANGED');
  const stock=await all(db,stockSql,m.warehouseId,r.catalogId),anchor=stock.find(s=>s.id===r.anchorItemId);
  if(!anchor||anchor.item_name!==r.name||anchor.unit!==r.unit||anchor.lot_number!==''||stock.some(s=>s.unit!==r.unit||!Number.isSafeInteger(s.current_qty)||s.current_qty<0))fail('STOCK_STAGE_IDENTITY_CHANGED');
  const stage=await first(db,stageSql,r.anchorItemId,version);
  if(r.classification==='existing-counted-stage'&&(!stage||stage.catalog_id!==r.catalogId||stage.catalog_code!==r.code||stage.unit!==r.unit||stage.family!=='stapler'||!['raw','module'].includes(stage.kind)||stage.stock_status!=='approved_count_baseline'||!stage.entity_key.startsWith('count-baseline:')))fail('STOCK_STAGE_IDENTITY_CHANGED');
  if(r.classification==='raw'&&(stage||catalog.name!==r.name))fail('STOCK_STAGE_IDENTITY_CHANGED');
  if(approval.assemblyVersionId!==undefined&&await payloadHash(stage??null)!==await payloadHash(r.expectedStage??null))fail('STOCK_STAGE_IDENTITY_CHANGED');
  const beforeQuantity=stock.reduce((sum,s)=>sum+s.current_qty,0),afterQuantity=beforeQuantity+r.quantity;
  if(!Number.isSafeInteger(afterQuantity))fail('STOCK_QUANTITY_INVALID');
  snapshot.push({catalog,stock,stage});
  rows.push({...r,beforeQuantity,afterQuantity,stage:stage&&{family:stage.family,name:stage.name,kind:stage.kind}});
  guards.push(guard(db,'(SELECT COUNT(*) FROM ('+catalogSql+'))=1 AND EXISTS (SELECT 1 FROM ('+catalogSql+') WHERE id=? AND code=? AND name=? AND base_unit=? AND is_active=1)',r.code,r.code,catalog.id,catalog.code,catalog.name,catalog.base_unit));
  guards.push(guard(db,'(SELECT COUNT(*) FROM ('+stockSql+'))=?',m.warehouseId,r.catalogId,stock.length));
  for(const row of stock)guards.push(guard(db,'EXISTS (SELECT 1 FROM ('+stockSql+') WHERE id=? AND item_name=? AND unit=? AND current_qty=? AND lot_number=? AND supplier=? AND item_category=?)',m.warehouseId,r.catalogId,row.id,row.item_name,row.unit,row.current_qty,row.lot_number,row.supplier,row.item_category));
  guards.push(stage
   ?guard(db,'EXISTS (SELECT 1 FROM ('+stageSql+') WHERE entity_key=? AND family=? AND name=? AND kind=? AND catalog_id=? AND catalog_code=? AND unit=? AND stock_status=?)',r.anchorItemId,version,stage.entity_key,stage.family,stage.name,stage.kind,stage.catalog_id,stage.catalog_code,stage.unit,stage.stock_status)
   :guard(db,'NOT EXISTS ('+stageSql+')',r.anchorItemId,version));
 }
 const previewToken=await payloadHash({actor:user.id,approval,reason,manifest:m,warehouse,version,snapshot});
 return {guards,warehouse,version,reason,sourceKey,preview:{previewToken,warehouseId:warehouse.id,sourceDocument:m.sourceDocument,sourceSha256:m.sourceSha256,sourceKind:m.sourceKind??null,sourceEvidence:m.sourceEvidence??null,documentDate:m.documentDate,rows}};
}

export async function previewStockAddendum(db,user,payload,approval){
 return (await inspect(db,user,payload,approval)).preview;
}

export async function prepareStockAddendum(db,user,payload,approval){
 const {guards,warehouse,version,reason,sourceKey,preview}=await inspect(db,user,payload,approval);
 if(payload.previewToken!==preview.previewToken)fail('ASSEMBLY_ADDENDUM_CONFLICT');
 if(approval.verifiedDayTehran!==parseReportDate(todayInTehran()))fail('SAME_DAY_BACKUP_REQUIRED',403);
 const {warehouseId,sourceDocument,sourceSha256,sourceKind,sourceEvidence,documentDate}=preview,databaseDate=todayInTehran(),countNo=sourceKey;
 const rows=preview.rows.map(r=>({...r,itemId:sourceKey+'-ROW-'+r.sourceRow,lotNumber:''}));
 const receipt={warehouseId,sourceDocument,sourceSha256,sourceKind,sourceEvidence,documentDate,id:sourceKey,countNo,appliedDate:databaseDate,reason,rows};
 const statements=[...guards,db.prepare("INSERT INTO inventory_counts(id,count_no,warehouse_id,warehouse_name,count_date,status,notes,approval_comment,created_by_user_id,created_by_name,submitted_by_name,submitted_at,approved_by_name,approved_at) VALUES (?,?,?,?,?,'approved',?,?,?,?,?,CURRENT_TIMESTAMP,?,CURRENT_TIMESTAMP)").bind(sourceKey,countNo,warehouse.id,warehouse.name,databaseDate,'افزودهٔ شمارش مونتاژ · '+sourceDocument,reason,user.id,user.displayName,user.displayName,user.displayName)];
 for(const r of rows){
  const note=sourceDocument+' / ردیف '+r.sourceRow+' · تاریخ منبع '+documentDate+' · '+reason;
  statements.push(db.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,item_category,unit,lot_number,current_qty,last_movement_at) VALUES (?,?,?,?,'assembly_stock_addendum',?,'',?,?)").bind(r.itemId,warehouse.id,r.catalogId,r.name,r.unit,r.quantity,databaseDate));
  if(r.stage){
   const key='count-addendum:'+sourceSha256+':'+r.sourceRow;
   statements.push(db.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES (?,?,?,?,?,?,?,?,'approved_count_addendum')").bind(version,key,r.stage.family,r.stage.name,r.stage.kind,r.catalogId,r.code,r.unit),
    db.prepare('INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES (?,?,?)').bind(r.itemId,version,key));
  }
  statements.push(db.prepare("INSERT INTO inventory_count_lines(id,count_id,inventory_item_id,item_name,lot_number,unit,system_qty,actual_qty,variance_qty,notes,counted_by_user_id,counted_by_name,counted_at) VALUES (?,?,?,?,'',?,0,?,?,?,?,?,CURRENT_TIMESTAMP)").bind('ICL-'+crypto.randomUUID(),sourceKey,r.itemId,r.name,r.unit,r.quantity,r.quantity,note,user.id,user.displayName),
   db.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES (?,'count_adjustment_in',?,?,?,?,?,'',?,?,?,?,?)").bind('MOV-'+crypto.randomUUID(),warehouse.id,r.itemId,r.name,r.unit,r.quantity,databaseDate,countNo,note,user.id,user.displayName));
 }
 statements.push(db.prepare("INSERT INTO inventory_count_history(id,count_id,action,detail,created_by_user_id,created_by_name) VALUES (?,?,'assembly_stock_addendum',?,?,?)").bind('ICH-'+crypto.randomUUID(),sourceKey,JSON.stringify(receipt),user.id,user.displayName),
  db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES (?,'inventory','assembly_stock_addendum','inventory_count',?,?,?,?,?,?)").bind('AUD-'+crypto.randomUUID(),sourceKey,'افزودهٔ شمارش مونتاژ '+sourceDocument,JSON.stringify({backupSha256:approval.archiveSha256,backupKind:approval.archiveKind??null,backupVerifiedDayTehran:approval.verifiedDayTehran,rows:rows.map(r=>({catalogId:r.catalogId,quantity:r.beforeQuantity}))}),JSON.stringify(receipt),user.id,user.displayName));
 return {receipt,statements};
}

export async function readStockAddendum(db,id){
 const row=await first(db,"SELECT detail FROM inventory_count_history WHERE count_id=? AND action='assembly_stock_addendum'",id);
 if(!row)fail('ADDENDUM_RECEIPT_NOT_FOUND');
 return JSON.parse(row.detail);
}
