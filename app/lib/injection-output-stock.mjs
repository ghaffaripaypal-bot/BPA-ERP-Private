import {factoryManagerAccountId,ownerAccountId} from './factory-hr-approval.mjs';
import {parseIntegerInput} from './integer-input.mjs';
import {ncrChildLinkSql} from './qc-receipt-policy.mjs';
import {stockResultGuard} from './stock-transaction-guard.mjs';
import {exactTransferAvailability} from './warehouse-transfer-exact.mjs';
import {injectionMoldCatalog,matchesInjectionCatalogItem} from './injection-mold-catalog.mjs';
import {injectionClipByCode,injectionClipByMold,isLargeFinishedClipCatalog,matchesInjectionClip} from './injection-clip-identities.mjs';
export class InjectionOutputError extends Error {constructor(message,status=409){super(message);this.status=status;}}
const fail=message=>{throw new InjectionOutputError(message);};
const fence=(db,condition,args=[])=>db.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE json('INJECTION_OUTPUT_CONFLICT') END`).bind(...args);
const count=value=>Number.isSafeInteger(value)&&value>=0;
async function installed(db){return Boolean(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='injection_output_receipts'").first());}
/** Generic inventory writers may mutate legacy stock, never an identified
 * production receipt. Recheck the absence inside their own stock transaction. */
export async function injectionOutputGenericStockGuard(db,itemId){
 if(!await installed(db))return db.prepare('SELECT 1 AS legacy_injection_stock');
 if(await db.prepare('SELECT workflow_record_id FROM injection_output_receipts WHERE inventory_item_id=?').bind(itemId).first())fail('این موجودی به گزارش تزریق متصل است؛ اصلاح فقط از آمار مرتبط و انتقال کامل فقط از دریافت بچ کلین‌روم انجام می‌شود.');
 return fence(db,'NOT EXISTS(SELECT 1 FROM injection_output_receipts WHERE inventory_item_id=?)',[itemId]);
}
async function custody(db){
 const row=await db.prepare(`SELECT i.id,i.keeper_user_id,i.keeper_name FROM warehouses i JOIN warehouses c ON c.code='WH-CLEAN'
 JOIN factory_users u ON u.id=c.keeper_user_id WHERE i.code='WH-INJECTION' AND i.is_active=1 AND c.is_active=1
 AND i.keeper_user_id=c.keeper_user_id AND u.id='usr-vahedi' AND u.is_active=1`).first();
 if(!row)fail('انبار تزریق و مسئولیت فعال واحدی باید پیش از ثبت تولید آماده باشد.');return row;
}
export async function canManageInjectionOutputCustody(db,user,warehouseId){
 if(user?.id!=='usr-vahedi')return false;
 const row=await db.prepare(`SELECT i.id FROM warehouses i JOIN warehouses c ON c.code='WH-CLEAN' JOIN factory_users u ON u.id=c.keeper_user_id
 WHERE i.id=? AND i.code='WH-INJECTION' AND i.is_active=1 AND c.is_active=1 AND i.keeper_user_id=c.keeper_user_id AND u.id='usr-vahedi' AND u.is_active=1`).bind(warehouseId).first();return Boolean(row);
}
const custodyFence=(db,id)=>fence(db,`EXISTS(SELECT 1 FROM warehouses i JOIN warehouses c ON c.code='WH-CLEAN' JOIN factory_users u ON u.id=c.keeper_user_id
 WHERE i.id=? AND i.code='WH-INJECTION' AND i.is_active=1 AND c.is_active=1 AND i.keeper_user_id=c.keeper_user_id AND u.id='usr-vahedi' AND u.is_active=1)`,[id]);
function movement(db,user,{id,warehouseId,itemId,itemName,quantity,lot,date,reference,type,notes}){
 return db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,keeper_user_id,keeper_name,created_by_user_id,created_by_name)
 VALUES(?,?,?,?,?,'عدد',?,?,?,?,?,'usr-vahedi',(SELECT display_name FROM factory_users WHERE id='usr-vahedi'),?,?)`).bind(id,type,warehouseId,itemId,itemName,quantity,lot,date,reference,notes,user.id,user.displayName);
}
/** Resolve legacy mold labels only through reviewed one-to-one catalog mappings. */
export async function resolveInjectionLegacyOutput(db,{requestId,programId='',moldCode,itemName,catalogId=''}){
 const matches=injectionMoldCatalog.filter(row=>row.code===moldCode);
 const ref=matches.length===1?matches[0]:null;
 const clip=injectionClipByMold(moldCode),legacyGuards=[];
 if(clip&&!catalogId){
  const part=await db.prepare("SELECT id,code,name FROM inventory_catalog WHERE id=? AND is_active=1 AND base_unit='عدد'").bind(clip.catalogItemId).first();
  if(!ref||!matchesInjectionClip(clip,part)||![ref.name,part.name].includes(itemName))fail('قالب کلیپس باید به شناسنامهٔ شمارشی همان قطعه متصل باشد.');
  if(itemName!==part.name){
   const exactRequest="EXISTS(SELECT 1 FROM injection_material_requests r WHERE r.id=? AND r.mold_code=? AND r.part_name=? AND NOT EXISTS(SELECT 1 FROM injection_material_program_links m WHERE m.request_id=r.id))";
   const keys=[requestId,ref.code,ref.name];
   if(!(await db.prepare(`SELECT ${exactRequest} AS matched`).bind(...keys).first())?.matched)fail('نام قدیمی خروجی باید با قالب و درخواست همین قطعه برابر باشد.');
   legacyGuards.push(fence(db,exactRequest,keys));
  }
  catalogId=part.id;itemName=part.name;
 }
 if(catalogId){
  if(!ref)fail('قالب انتخاب‌شده به قطعهٔ خروجی متصل نیست.');
  const rows=(await db.prepare("SELECT id,code,name FROM inventory_catalog WHERE id=? AND is_active=1 AND base_unit='عدد' LIMIT 2").bind(catalogId).all()).results;
  const molds=(await db.prepare("SELECT id FROM master_definitions WHERE category='mold' AND code=? AND name=? AND is_active=1 LIMIT 2").bind(ref.code,ref.name).all()).results;
  const row=rows[0],link=programId?await db.prepare('SELECT catalog_item_id FROM injection_supply_links WHERE program_row_id=?').bind(programId).first():await db.prepare('SELECT s.catalog_item_id FROM injection_material_program_links m JOIN injection_supply_links s ON s.program_row_id=m.program_row_id WHERE m.request_id=?').bind(requestId).first();
  if(rows.length!==1||molds.length!==1||!matchesInjectionCatalogItem(ref,row)||row.name!==itemName||(link&&link.catalog_item_id!==catalogId))fail('قطعهٔ انتخاب‌شده با قالب یا برنامهٔ تزریق مطابقت ندارد.');
  const countByCode=await db.prepare("SELECT COUNT(*) AS n FROM inventory_catalog WHERE code=? AND is_active=1 AND base_unit='عدد'").bind(row.code).first();
  if(Number(countByCode?.n)!==1)fail('کد قطعهٔ انتخاب‌شده یکتا نیست؛ کاتالوگ را بررسی کنید.');
  return {itemName:row.name,catalogId,guards:[...legacyGuards,
   fence(db,"(SELECT COUNT(*) FROM master_definitions WHERE category='mold' AND code=? AND name=? AND is_active=1)=1 AND EXISTS(SELECT 1 FROM master_definitions WHERE id=? AND is_active=1)",[ref.code,ref.name,molds[0].id]),
   fence(db,"(SELECT COUNT(*) FROM inventory_catalog WHERE code=? AND is_active=1 AND base_unit='عدد')=1 AND EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND name=? AND base_unit='عدد' AND is_active=1)",[row.code,row.id,row.code,row.name]),
   programId?(link?fence(db,"EXISTS(SELECT 1 FROM injection_supply_links WHERE program_row_id=? AND catalog_item_id=?)",[programId,catalogId]):fence(db,"NOT EXISTS(SELECT 1 FROM injection_supply_links WHERE program_row_id=?)",[programId])):link?fence(db,"EXISTS(SELECT 1 FROM injection_material_program_links m JOIN injection_supply_links s ON s.program_row_id=m.program_row_id WHERE m.request_id=? AND s.catalog_item_id=?)",[requestId,catalogId]):fence(db,"NOT EXISTS(SELECT 1 FROM injection_material_program_links WHERE request_id=?)",[requestId])
  ]};
 }
 if(!ref||ref.catalogCodes.length!==1||itemName!==ref.name)return {itemName,guards:[]};
 const source=await db.prepare("SELECT r.id FROM injection_material_requests r WHERE r.id=? AND r.mold_code=? AND r.part_name=? AND NOT EXISTS(SELECT 1 FROM injection_material_program_links m WHERE m.request_id=r.id)").bind(requestId,ref.code,ref.name).first();
 if(!source)return {itemName,guards:[]};
 const molds=(await db.prepare("SELECT id FROM master_definitions WHERE category='mold' AND code=? AND name=? AND is_active=1 LIMIT 2").bind(ref.code,ref.name).all()).results;
 const catalog=(await db.prepare("SELECT id,name FROM inventory_catalog WHERE code=? AND is_active=1 AND base_unit='عدد' LIMIT 2").bind(ref.catalogCodes[0]).all()).results;
 if(molds.length!==1||catalog.length!==1)return {itemName,guards:[]};
 const entry=catalog[0];
 return {itemName:entry.name,guards:[
  fence(db,"EXISTS(SELECT 1 FROM injection_material_requests r WHERE r.id=? AND r.mold_code=? AND r.part_name=? AND NOT EXISTS(SELECT 1 FROM injection_material_program_links m WHERE m.request_id=r.id))",[requestId,ref.code,ref.name]),
  fence(db,"(SELECT COUNT(*) FROM master_definitions WHERE category='mold' AND code=? AND name=? AND is_active=1)=1 AND EXISTS(SELECT 1 FROM master_definitions WHERE id=? AND is_active=1)",[ref.code,ref.name,molds[0].id]),
  fence(db,"(SELECT COUNT(*) FROM inventory_catalog WHERE code=? AND is_active=1 AND base_unit='عدد')=1 AND EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND name=? AND is_active=1 AND base_unit='عدد')",[ref.catalogCodes[0],entry.id,ref.catalogCodes[0],entry.name]),
 ]};
}
/** New reports fail closed until the additive receipt schema and exact master are installed. */
export async function injectionOutputCreateStatements(db,user,{workflowId,requestId,programId='',moldCode='',itemName,catalogId='',lot,quantity,date}){
 if(!await installed(db))fail('ساختار رسید تولید تزریق آماده نیست؛ ثبت انجام نشد.');
 if(!count(quantity)||quantity<=0||typeof lot!=='string')fail('تعداد سالم خروج تزریق باید عدد صحیح بیشتر از صفر باشد.');
 const warehouse=await custody(db);
 const linked=programId?await db.prepare('SELECT catalog_item_id FROM injection_supply_links WHERE program_row_id=?').bind(programId).first():await db.prepare(`SELECT s.catalog_item_id FROM injection_material_program_links m JOIN injection_supply_links s ON s.program_row_id=m.program_row_id WHERE m.request_id=?`).bind(requestId).first();
 const candidates=(await db.prepare(`SELECT id,code,name,base_unit FROM inventory_catalog WHERE is_active=1 AND base_unit='عدد' AND ${linked||catalogId?'id=?':'name=?'} LIMIT 2`).bind(linked?.catalog_item_id||catalogId||itemName).all()).results;
 if(candidates.length!==1||candidates[0].name!==itemName)fail('کالای خروجی تزریق باید به یک شناسنامهٔ فعال و یکتای شمارشی متصل باشد.');
 const catalog=candidates[0],clip=injectionClipByMold(moldCode);
 if((clip&&!matchesInjectionClip(clip,catalog))||(!clip&&(injectionClipByCode(catalog.code)||isLargeFinishedClipCatalog(catalog))))
  fail('خروجی کلیپس فقط با قالب همان سایز و شناسهٔ شمارشی قطعه ثبت می‌شود.');
 const itemId='INJOUT-'+workflowId,movementId=quantity>0?'MOV-'+crypto.randomUUID():null;
 const statements=[custodyFence(db,warehouse.id),fence(db,"EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND name=? AND code=? AND base_unit='عدد' AND is_active=1)",[catalog.id,itemName,catalog.code])];
 if(!linked&&!catalogId)statements.push(fence(db,"(SELECT COUNT(*) FROM inventory_catalog WHERE name=? AND base_unit='عدد' AND is_active=1)=1",[itemName]));
 statements.push(db.prepare(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,item_category,unit,lot_number,current_qty,last_movement_at)
 VALUES(?,?,?,?,'injection_output','عدد',?,?,?)`).bind(itemId,warehouse.id,catalog.id,itemName,lot,quantity,date));
 if(movementId)statements.push(movement(db,user,{id:movementId,warehouseId:warehouse.id,itemId,itemName,quantity,lot,date,reference:workflowId,type:'in',notes:'رسید خودکار سالمِ گزارش تزریق؛ بدون ورود کلین‌روم'}));
 statements.push(db.prepare(`INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_movement_id,created_by_user_id,created_by_name)
 VALUES(?,?,?,?,?,?,?,?)`).bind(workflowId,warehouse.id,catalog.id,itemId,quantity,movementId,user.id,user.displayName));
 return statements;
}
async function receipt(db,workflowId){
 if(!await installed(db))return null;
 return db.prepare(`SELECT r.*,i.item_name,i.unit,i.lot_number,i.current_qty,i.catalog_item_id AS actual_catalog_id,i.warehouse_id AS actual_warehouse_id
 FROM injection_output_receipts r LEFT JOIN inventory_items i ON i.id=r.inventory_item_id WHERE r.workflow_record_id=?`).bind(workflowId).first();
}
const identityFence=(db,r)=>fence(db,`EXISTS(SELECT 1 FROM injection_output_receipts r JOIN inventory_items i ON i.id=r.inventory_item_id
 WHERE r.workflow_record_id=? AND r.quantity=? AND r.inventory_item_id=? AND r.warehouse_id=? AND r.catalog_item_id=?
 AND i.warehouse_id=r.warehouse_id AND i.catalog_item_id=r.catalog_item_id AND i.item_name=? AND i.unit='عدد' AND i.lot_number=? AND i.current_qty=?)`,
 [r.workflow_record_id,r.quantity,r.inventory_item_id,r.warehouse_id,r.catalog_item_id,r.item_name,r.lot_number,r.current_qty]);
function validReceipt(r){if(r.actual_catalog_id!==r.catalog_item_id||r.actual_warehouse_id!==r.warehouse_id||r.unit!=='عدد'||!count(r.current_qty))fail('هویت یا موجودی رسید تولید تزریق تغییر کرده است؛ سند مبدا را بررسی کنید.');}
/** Legacy reports without a sidecar keep their original correction path. */
export async function injectionOutputRevisionStatements(db,user,before,after){
 const r=await receipt(db,before.id);if(!r)return[];
 validReceipt(r);
 if(Number(r.quantity)!==Number(before.accepted_count))fail('مقدار رسید تزریق با آمار اولیه تطابق ندارد.');
 const structural=after.accepted_count!==before.accepted_count||after.scrap_count!==before.scrap_count;
 if(!structural)return[identityFence(db,r)];
 if(await db.prepare('SELECT 1 FROM injection_output_handoffs WHERE workflow_record_id=?').bind(before.id).first())fail('این تولید به کلین‌روم منتقل شده است؛ ابتدا سند پایین‌دستی باید اصلاح شود.');
 if(await db.prepare(`SELECT 1 FROM component_processing_batches b JOIN quality_releases q ON q.id=b.release_id WHERE q.source_record_id=? AND q.source_type='injection'`).bind(before.id).first())fail('عملیات قطعات این تولید آغاز شده است؛ پیش از اصلاح تعداد، سند پایین‌دستی بررسی شود.');
 const delta=after.accepted_count-Number(r.quantity);
 if(!count(after.accepted_count)||r.current_qty+delta<0)fail('موجودی انبار تزریق برای اصلاح تعداد کافی نیست.');
 const statements=[custodyFence(db,r.warehouse_id),identityFence(db,r),fence(db,'NOT EXISTS(SELECT 1 FROM injection_output_handoffs WHERE workflow_record_id=?)',[before.id]),
 fence(db,"NOT EXISTS(SELECT 1 FROM component_processing_batches b JOIN quality_releases q ON q.id=b.release_id WHERE q.source_record_id=? AND q.source_type='injection')",[before.id])];
 // A produced batch already used by another stock operation cannot be silently rebuilt.
 if(r.current_qty!==Number(r.quantity))fail('خروجی این تولید قبلاً از انبار تزریق خارج شده است؛ ابتدا سند پایین‌دستی بررسی شود.');
 if(delta){statements.push(stockResultGuard(db,r.inventory_item_id,r.warehouse_id,delta),db.prepare('UPDATE inventory_items SET current_qty=current_qty+?,last_movement_at=? WHERE id=?').bind(delta,after.work_date,r.inventory_item_id),
 movement(db,user,{id:'MOV-'+crypto.randomUUID(),warehouseId:r.warehouse_id,itemId:r.inventory_item_id,itemName:r.item_name,quantity:delta,lot:r.lot_number,date:after.work_date,reference:before.id,type:delta>0?'count_adjustment_in':'count_adjustment_out',notes:'اصلاح تعداد سالم گزارش تزریق با حفظ رسید اولیه'}));}
 statements.push(db.prepare('UPDATE injection_output_receipts SET quantity=? WHERE workflow_record_id=?').bind(after.accepted_count,before.id));return statements;
}
export const isInjectionVarianceReviewer = id => id===factoryManagerAccountId || id===ownerAccountId;

export async function closeInjectionReceiptVariance(db,user,id,note){
 if(!isInjectionVarianceReviewer(user.id))throw new InjectionOutputError('بستن مغایرت فقط برای تصمیم‌گیر تعیین‌شده مجاز است.',403);
 const reason=typeof note==='string'?note.trim():'';
 if(!reason||reason.length>1000)throw new InjectionOutputError('توضیح نهایی بین ۱ تا ۱۰۰۰ نویسه الزامی است.',400);
 const row=await db.prepare('SELECT status,closed_by,resolution FROM injection_receipt_variances WHERE release_id=?').bind(id).first();
 if(!row)throw new InjectionOutputError('مغایرت تحویل پیدا نشد.',404);
 const active="EXISTS(SELECT 1 FROM factory_users WHERE id=? AND is_active=1)";
 await db.batch([
   fence(db,active,[user.id]),
   db.prepare(`UPDATE injection_receipt_variances SET status='closed',closed_by=?,closed_by_name=?,closed_at=CURRENT_TIMESTAMP,resolution=?
    WHERE release_id=? AND status='open'`).bind(user.id,user.displayName,reason,id),
   db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
    SELECT ?,'inventory','close_injection_receipt_variance','quality_release',?,'بستن مغایرت تحویل تزریق','{"status":"open"}',?,?,? WHERE changes()=1`).bind('AUD-'+crypto.randomUUID(),id,JSON.stringify({status:'closed',resolution:reason}),user.id,user.displayName),
   fence(db,"EXISTS(SELECT 1 FROM injection_receipt_variances WHERE release_id=? AND status='closed' AND closed_by=? AND resolution=?)",[id,user.id,reason])
 ]);
 return {status:'closed',releaseId:id};
}

export function injectionReceiptCount(payload, expected) {
 if (!Object.hasOwn(payload, 'countedQuantity')) return {quantity: expected, difference: 0, reason: ''};
 const input = payload.countedQuantity;
 const parsed = parseIntegerInput(input);
 if (!['number','string'].includes(typeof input) || !parsed.valid || parsed.empty)
  throw new InjectionOutputError('تعداد واقعی تحویل باید عدد صحیح نامنفی باشد.',400);
 const reason = typeof payload.varianceReason === 'string' ? payload.varianceReason.trim() : '';
 if (parsed.value !== expected && !reason)
  throw new InjectionOutputError('برای اختلاف تعداد تحویل، علت مغایرت را وارد کنید.',400);
 if (reason.length > 1000)
  throw new InjectionOutputError('علت مغایرت حداکثر ۱۰۰۰ نویسه است.',400);
 return {quantity: parsed.value, difference: parsed.value - expected, reason};
}
/** Pin new cleanroom receipts to the exact production stock, never a name match. */
export async function injectionOutputReceiptPin(db,current){
 if(current.rawSourceType!=='injection'&&!current.rawSourceType?.startsWith('ncr_'))return null;
 const r=current.rawSourceType==='injection'?await receipt(db,current.sourceRecordId):null;
 // Reinspection keeps the original injection source type. Its NCR reference
 // must not be mistaken for a legacy workflow without a tracked stock receipt.
 if(!r){
  if(!await db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name IN
    ('quality_nonconformities','injection_output_receipts') GROUP BY type HAVING COUNT(*)=2`).first())return null;
  const represented=await db.prepare(`SELECT r.workflow_record_id FROM quality_releases child
   JOIN quality_nonconformities n ON ${ncrChildLinkSql('n','child')}
   JOIN quality_releases q ON q.id=n.source_release_id
   JOIN injection_output_receipts r ON r.workflow_record_id=q.source_record_id
   WHERE child.id=? AND q.source_type='injection'`).bind(current.id).first();
  if(represented)fail('این تعیین تکلیف به موجودی انبار تزریق متصل است؛ دریافت فیزیکی را از سند اصلی انتقال همین تولید ثبت کنید.');
  return null;
 }
 validReceipt(r);
 if(r.current_qty!==Number(r.quantity))fail('ماندهٔ همین رسید تزریق با تولید ثبت‌شده برابر نیست؛ پیش از انتقال، سند اصلاحی مرتبط را بررسی کنید.');
 if(r.item_name!==current.itemName||r.lot_number!==current.lotNumber||current.unit!=='عدد'||Number(r.quantity)!==Number(current.quantity))fail('بچ دریافت با رسید انبار تزریق تطابق ندارد.');
 return {catalogId:r.catalog_item_id,separateUnlottedBatch:r.lot_number==='',destinationFence(itemId){if(r.lot_number==='')return db.prepare('SELECT 1 AS separate_unlotted_batch');return fence(db,`(SELECT COUNT(*) FROM inventory_items WHERE warehouse_id=? AND catalog_item_id=? AND item_name=? AND unit='عدد' AND lot_number=?)=?
 AND NOT EXISTS(SELECT 1 FROM inventory_items WHERE warehouse_id=? AND catalog_item_id=? AND item_name=? AND unit='عدد' AND lot_number=? AND id<>?)`,
 [current.targetWarehouseId,r.catalog_item_id,r.item_name,r.lot_number,itemId?1:0,current.targetWarehouseId,r.catalog_item_id,r.item_name,r.lot_number,itemId]);},async statements(user,{quantity,scrap,date}){
  if(user.id!=='usr-vahedi')throw new InjectionOutputError('انتقال این تولید فقط برای واحدی فعال است.',403);
  const target=await db.prepare("SELECT id FROM warehouses WHERE id=? AND code='WH-CLEAN' AND is_active=1 AND keeper_user_id='usr-vahedi'").bind(current.targetWarehouseId).first();
  if(!target||!count(quantity)||!count(scrap)||quantity+scrap!==Number(r.quantity)||r.quantity<=0)fail('مقدار انتقال و ضایعات عملیات با رسید تولید تطابق ندارد.');
  if(await db.prepare('SELECT 1 FROM injection_output_handoffs WHERE workflow_record_id=?').bind(r.workflow_record_id).first())fail('رسید این تولید قبلاً به کلین‌روم منتقل شده است.');
  const availability=await exactTransferAvailability(db,r.inventory_item_id,r.warehouse_id,Number(r.quantity));
  const transferId=quantity>0?'TR-INJ-'+crypto.randomUUID():null,sourceMovement=quantity>0?'MOV-'+crypto.randomUUID():null,scrapMovement=scrap>0?'MOV-'+crypto.randomUUID():null;
  const ss=[custodyFence(db,r.warehouse_id),identityFence(db,r),...availability.guards,
   fence(db,"EXISTS(SELECT 1 FROM quality_releases WHERE id=? AND source_type='injection' AND source_record_id=?)",[current.id,r.workflow_record_id]),
   fence(db,"EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='WH-CLEAN' AND is_active=1 AND keeper_user_id='usr-vahedi')",[target.id]),
   fence(db,'NOT EXISTS(SELECT 1 FROM injection_output_handoffs WHERE workflow_record_id=?)',[r.workflow_record_id]),
   stockResultGuard(db,r.inventory_item_id,r.warehouse_id,-Number(r.quantity)),
   db.prepare('UPDATE inventory_items SET current_qty=current_qty-?,last_movement_at=? WHERE id=?').bind(r.quantity,date,r.inventory_item_id)];
  if(sourceMovement)ss.push(movement(db,user,{id:sourceMovement,warehouseId:r.warehouse_id,itemId:r.inventory_item_id,itemName:r.item_name,quantity,lot:r.lot_number,date,reference:current.releaseNo,type:'out',notes:'انتقال سالم شمارش‌شده از انبار تزریق به کلین‌روم'}));
  if(scrapMovement)ss.push(movement(db,user,{id:scrapMovement,warehouseId:r.warehouse_id,itemId:r.inventory_item_id,itemName:r.item_name,quantity:-scrap,lot:r.lot_number,date,reference:current.releaseNo,type:'processing_scrap',notes:'خروج ضایعات عملیات پیش از کلین‌روم؛ مطابق سند عملیات همین بچ'}));
  if(transferId)ss.push(db.prepare(`INSERT INTO warehouse_transfers(id,transfer_no,status,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,notes,requested_by_user_id,requested_by_name,dispatched_by_user_id,dispatched_by_name,received_by_user_id,received_by_name,requested_at,dispatched_at,received_at,qc_status)
   VALUES(?,?,'received',?,?,?,?,'عدد',?,?,?, ?,?,?,?,?,?,?,?,?,'not_required')`).bind(transferId,current.releaseNo,r.warehouse_id,target.id,r.inventory_item_id,r.item_name,quantity,r.lot_number,'انتقال کامل سالم تولید تزریق؛ QC اطلاعاتی است',user.id,user.displayName,user.id,user.displayName,user.id,user.displayName,date,date,date));
  ss.push(db.prepare(`INSERT INTO injection_output_handoffs(workflow_record_id,release_id,transfer_id,source_movement_id,scrap_movement_id,received_quantity,scrap_quantity,actor_id,actor_name) VALUES(?,?,?,?,?,?,?,?,?)`).bind(r.workflow_record_id,current.id,transferId,sourceMovement,scrapMovement,quantity,scrap,user.id,user.displayName));return ss;
 }};
}
