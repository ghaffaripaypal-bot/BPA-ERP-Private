import {countedHolderSources} from './assembly-count-custody.mjs';
import {externalReuseSql} from './holder-custody-ledger.mjs';

export const finalHolderName='مونتاژ هولدر فلزی محصول نهایی';
const predecessor='دمونتاژ کارتریج';
const fail=(message,status=422)=>{throw Object.assign(Error(message),{status});};
const conflict="json('ASSEMBLY_EXECUTION_CONFLICT')";
const guard=(db,condition,...args)=>db.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE ${conflict} END`).bind(...args);

async function selectedSource(db,itemId,warehouseId){
 const count=(await countedHolderSources(db)).find(s=>s.itemId===itemId);
 if(count)return {sourceCountId:count.sourceCountId,sourceRow:count.sourceRow,remaining:count.sourceQuantity-count.used-count.external,guards:count.guards};
 const link=await db.prepare(`SELECT l.receipt_id,r.record_id,r.receipt_json FROM assembly_module_output_links l
  JOIN assembly_module_receipts r ON r.id=l.receipt_id
  WHERE l.item_id=? AND l.family='stapler' AND l.module_id=? AND l.disposition='reusable'
  AND r.id=(SELECT latest.id FROM assembly_module_receipts latest WHERE latest.record_id=r.record_id ORDER BY revision_no DESC LIMIT 1)`)
  .bind(itemId,'stapler:'+predecessor).first();
 if(!link)return null;
 const receipt=JSON.parse(link.receipt_json);
 const out=receipt.outputs?.find(o=>o.itemId===itemId&&o.disposition==='reusable'&&o.warehouseId===warehouseId&&o.unit==='عدد');
 if(receipt.status==='cancelled'||!out||!Number.isSafeInteger(out.quantity)||out.quantity<=0)return null;
 const claimedSql='SELECT coalesce(sum(quantity),0) n FROM assembly_module_reuse_claims WHERE item_id=?';
 const used=(await db.prepare(claimedSql).bind(itemId).first()).n,external=(await db.prepare(externalReuseSql).bind(itemId).first()).n;
 return {sourceReceiptId:link.receipt_id,remaining:out.quantity-used-external,guards:[
  guard(db,`EXISTS(SELECT 1 FROM assembly_module_output_links WHERE item_id=? AND receipt_id=? AND family='stapler' AND module_id=? AND disposition='reusable')
   AND (SELECT id FROM assembly_module_receipts WHERE record_id=? ORDER BY revision_no DESC LIMIT 1)=?
   AND (${claimedSql})=? AND (${externalReuseSql})=?`,itemId,link.receipt_id,'stapler:'+predecessor,link.record_id,link.receipt_id,itemId,used,itemId,external),
 ]};
}

// Unallocated legacy reservations use the same FIFO lot order as reservationStock.
// Re-evaluate inside the write transaction, after returning a previous issue on edit.
function freeStockGuard(db,item,quantity){
 return guard(db,`(
  WITH holds AS (
   SELECT a.item_id, SUM(MAX(0,r.quantity-r.fulfilled_qty)) qty FROM stock_reservations r
   JOIN production_stock_allocations a ON a.reservation_id=r.id WHERE r.status='active' GROUP BY a.item_id
  ), lots AS (
   SELECT i.id,i.current_qty-COALESCE(h.qty,0) free,
    COALESCE(SUM(MAX(0,i.current_qty-COALESCE(h.qty,0))) OVER (ORDER BY i.created_at,i.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) earlier
   FROM inventory_items i LEFT JOIN holds h ON h.item_id=i.id
   WHERE i.warehouse_id=? AND COALESCE(NULLIF(i.catalog_item_id,''),i.item_name)=?
   AND NOT EXISTS(SELECT 1 FROM module_records m WHERE 'ASMOUT-'||m.id=i.id AND m.record_mode<>'operational')
  ), legacy AS (
   SELECT COALESCE(SUM(MAX(0,r.quantity-r.fulfilled_qty)),0) qty FROM stock_reservations r
   WHERE r.status='active' AND r.warehouse_id=? AND COALESCE(NULLIF(r.catalog_item_id,''),r.item_name)=?
   AND NOT EXISTS(SELECT 1 FROM production_stock_allocations a WHERE a.reservation_id=r.id)
  )
  SELECT free-MAX(0,legacy.qty-earlier) FROM lots,legacy WHERE lots.id=?
 )>=?`,item.warehouse_id,item.catalog_item_id||item.item_name,item.warehouse_id,item.catalog_item_id||item.item_name,item.id,quantity);
}

function movement(db,id,type,p,item,delta,note){
 return db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,
  movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  .bind(id,type,item.warehouse_id,item.id,item.item_name,item.unit,delta,item.lot_number||'',p.workDate,p.recordId,note,p.userId,p.userName);
}

export async function planOperationalHolder(db,p,{prior,stock,warehouseId,versionId}){
 // A historical operational record without a custody receipt keeps its own original basis.
 if(p.restored&&!prior)return [];
 if(prior&&(prior.versionId!==versionId||p.operationalHolderItemId&&p.operationalHolderItemId!==prior.itemId))fail('هویت هولدر سند قبلی تغییر کرده است.',409);
 if(prior&&prior.quantity===p.totalCount)return [];
 const itemId=prior?.itemId||p.operationalHolderItemId;
 const item=stock.find(s=>s.id===itemId&&s.unit==='عدد'&&s.warehouse_id===warehouseId);
 const source=item?await selectedSource(db,itemId,warehouseId):null;
 const previous=prior?.quantity||0;
 if(prior&&(!source||prior.sourceReceiptId!==source.sourceReceiptId||prior.sourceCountId!==source.sourceCountId))fail('سند منبع هولدر قبلی قابل تطبیق نیست.',409);
 const available=source?Math.max(0,Math.min(item.current_qty+previous,source.remaining+previous)):0;
 const name='هولدر برگشتی';
 if(p.preview)p.preview.inputs.push({name,unit:'عدد',requiredQty:p.totalCount,availableQty:available,shortage:Math.max(0,p.totalCount-available),reusable:true});
 if(!source||available<p.totalCount){
  const message=source?`مانده قابل مصرف هولدر برگشتی منبع انتخابی ${available} عدد است؛ نیاز ${p.totalCount} عدد.`:'منبع هولدر برگشتی همان انبار را از شمارش مصوب یا رسید دمونتاژ انتخاب کنید.';
  if(p.preview){p.preview.issues.push(message);return [];}fail(message);
 }
 if(p.preview)return [];
 const statements=[...source.guards];
 const previousId=prior?.movementId??null;
 statements.push(guard(db,`EXISTS(SELECT 1 FROM record_operation_details WHERE record_id=? AND record_type='module'
  AND json_extract(details_json,'$.operationalHolder.movementId') IS ?)`,p.recordId,previousId));
 if(prior){
  statements.push(guard(db,`EXISTS(SELECT 1 FROM inventory_movements WHERE id=? AND reference_no=? AND item_id=? AND warehouse_id=?
   AND unit=? AND lot_number=? AND quantity=? AND movement_type='production_consume') AND NOT EXISTS(SELECT 1 FROM inventory_movements WHERE id=?)`,
   previousId,p.recordId,itemId,warehouseId,item.unit,item.lot_number||'',-previous,'HLDR-'+previousId));
  statements.push(db.prepare('UPDATE inventory_items SET current_qty=current_qty+?,last_movement_at=? WHERE id=?').bind(previous,p.workDate,itemId),
   movement(db,'HLDR-'+previousId,'adjustment',p,item,previous,'برگشت مستند هولدر برگشتی برای اصلاح همان ثبت'));
 }
 const issueId='HLDI-'+crypto.randomUUID(),quantity=p.totalCount;
 const marker={versionId,itemId,quantity,movementId:issueId,...(source.sourceCountId?{sourceCountId:source.sourceCountId,sourceRow:source.sourceRow}:{sourceReceiptId:source.sourceReceiptId})};
 statements.push(freeStockGuard(db,item,quantity),db.prepare(`UPDATE inventory_items SET current_qty=current_qty-?,last_movement_at=? WHERE id=? AND warehouse_id=?
  AND item_name=? AND unit=? AND catalog_item_id=? AND lot_number=? AND current_qty>=?`).bind(quantity,p.workDate,itemId,warehouseId,item.item_name,item.unit,item.catalog_item_id||'',item.lot_number||'',quantity),
  guard(db,'changes()=1'),movement(db,issueId,'production_consume',p,item,-quantity,'تحویل هولدر برگشتی به مونتاژ محصول نهایی'),
  db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.operationalHolder',json(?)) WHERE record_id=? AND record_type='module'").bind(JSON.stringify(marker),p.recordId),guard(db,'changes()=1'));
 return statements;
}
