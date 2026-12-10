import {processingRule,requiredProcessing,processingRuleVersion} from './component-processing.mjs';
import {injectionClipByCatalogId,matchesInjectionClip} from './injection-clip-identities.mjs';
import {releaseCanReceive} from './qc-receipt-policy.mjs';
import {actualDateError} from './factory-integrity.mjs';
const actors=new Set(['usr-milad-zamani','usr-yazdan','usr-azizi']);
const problem=message=>{throw Error(message);};
export async function readProcessingBatch(db,id){
 const exists=await db.prepare("SELECT 1 AS installed FROM sqlite_master WHERE type='table' AND name='component_processing_policy'").first();
 if(!exists)return {inactive:true};
 const source=await db.prepare(`SELECT q.*,w.code AS warehouse_code,CASE WHEN datetime(q.created_at)<datetime(p.activated_at) THEN 1 ELSE 0 END AS historical
 FROM quality_releases q JOIN warehouses w ON w.id=q.target_warehouse_id CROSS JOIN component_processing_policy p WHERE q.id=? AND p.id=1`).bind(id).first();
 if(!source)problem('بچ پیدا نشد.');
 if(source.historical||source.warehouse_code!=='WH-CLEAN')return {source,grandfathered:true};
 const receiptInstalled=source.source_type==='injection'&&await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_output_receipts'").first();
 const receipt=receiptInstalled&&await db.prepare(`SELECT r.catalog_item_id AS id,c.code,r.quantity,i.catalog_item_id AS stock_catalog_item_id,
  i.item_name,i.unit,i.lot_number,i.warehouse_id,r.warehouse_id AS receipt_warehouse_id
  FROM injection_output_receipts r LEFT JOIN inventory_items i ON i.id=r.inventory_item_id
  LEFT JOIN inventory_catalog c ON c.id=r.catalog_item_id AND c.is_active=1 AND c.base_unit=? WHERE r.workflow_record_id=?`)
  .bind(source.unit,source.source_record_id).first();
 const clip=injectionClipByCatalogId(receipt?.id),pinned=clip?receipt:null;
 if(pinned&&(!matchesInjectionClip(clip,pinned)||pinned.id!==pinned.stock_catalog_item_id||pinned.item_name!==source.item_name||pinned.unit!==source.unit
    ||pinned.lot_number!==source.lot_number||pinned.quantity!==source.quantity||pinned.warehouse_id!==pinned.receipt_warehouse_id))
  problem('هویت بچ برای عملیات با رسید انبار تزریق تطابق ندارد.');
 const matches=pinned?[pinned]:(await db.prepare('SELECT id,code FROM inventory_catalog WHERE name=? AND base_unit=? AND is_active=1').bind(source.item_name,source.unit).all()).results;
 if(matches.length!==1)problem('کد قطعهٔ این بچ در کاتالوگ باید یکتا و مشخص باشد؛ نگاشت نام یا واحد را اصلاح کنید.');
 const {id:catalogItemId,code}=matches[0],rule=processingRule(code,catalogItemId);
 const batch=await db.prepare('SELECT * FROM component_processing_batches WHERE release_id=?').bind(id).first();
 const sameHistoricalClip=Boolean(pinned&&batch?.catalog_code===clip.legacyCode&&code===clip.partCode);
 if(batch&&(batch.item_name!==source.item_name||batch.unit!==source.unit||batch.lot_number!==source.lot_number||batch.source_quantity!==source.quantity||(!sameHistoricalClip&&batch.catalog_code!==code)))problem('مشخصات بچ پس از عملیات تغییر کرده است؛ مغایرت را تعیین تکلیف کنید.');
 const events=(await db.prepare('SELECT * FROM component_processing_events WHERE release_id=? ORDER BY created_at,id').bind(id).all()).results;
 return {source,catalogItemId,code,rule,batch,events,context:batch?JSON.parse(batch.context_json):{},stages:batch?JSON.parse(batch.stages_json):null};
}
function stageState(state,context){
 const stages=state.stages||requiredProcessing(state.code,context,state.catalogItemId),progress=[];let capacity=state.source.quantity;
 for(const stage of stages){const events=state.events.filter(e=>e.stage===stage),good=events.reduce((n,e)=>n+e.good,0),scrap=events.reduce((n,e)=>n+e.scrap,0);
  progress.push({stage,capacity,good,scrap,completed:Math.abs(good+scrap-capacity)<1e-7,version:events.length});capacity=good;
 }return progress;
}
export async function processingReceipt(db,id){
 const state=await readProcessingBatch(db,id);if(state.inactive)return {inactive:true};
 if(state.grandfathered)return {quantity:state.source.quantity,grandfathered:true};
 const progress=stageState(state,state.context);
 if(progress.some(p=>!p.completed))problem('عملیات شست‌وشو، چاپ یا لیزر لازم برای این بچ تکمیل نشده است؛ از ثبت آمار ماژول، عملیات قطعات را باز کنید.');
 const quantity=progress.length?progress.at(-1).good:state.source.quantity;
 return {quantity,scrap:state.source.quantity-quantity,progress,code:state.code,context:state.context};
}
export async function recordProcessing(db,input,user){
 if(!actors.has(user?.id))problem('دسترسی ثبت عملیات قطعات ندارید.');
 if(!input||typeof input.id!=='string'||!input.id||input.id.length>100||typeof input.releaseId!=='string'||!['wash','print','laser','context'].includes(input.stage)||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<0||typeof input.reason!=='string'||input.reason.trim().length<5||input.reason.length>2000||actualDateError(input.workDate))problem('اطلاعات عملیات معتبر نیست.');
 const context={};for(const key of ['deburred','injected','printed'])if(typeof input.context?.[key]==='boolean')context[key]=input.context[key];
 const saved=await db.prepare('SELECT * FROM component_processing_events WHERE id=?').bind(input.id).first();
 const matches=e=>e&&e.release_id===input.releaseId&&e.stage===input.stage&&e.good===input.good&&e.scrap===input.scrap&&e.reason===input.reason.trim()&&e.work_date===input.workDate&&e.actor_id===user.id&&e.expected_version===input.expectedVersion;
 if(saved){if(!matches(saved))problem('شناسهٔ تکراری با اطلاعات تغییرکرده است.');return {replayed:true};}
 const state=await readProcessingBatch(db,input.releaseId);
 if(state.inactive||state.grandfathered||!releaseCanReceive(state.source.status))problem('این بچ برای عملیات جدید باز نیست.');
 const hasWorkflow=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workflow_records'").first();
 const sourceDate=hasWorkflow?await db.prepare('SELECT work_date FROM workflow_records WHERE id=?').bind(state.source.source_record_id||'').first():null;
 if(sourceDate&&input.workDate<sourceDate.work_date)problem('تاریخ عملیات نمی‌تواند قبل از تولید باشد.');
 if(state.batch&&JSON.stringify(state.context)!==JSON.stringify(context))problem('شرایط ثبت‌شدهٔ بچ قابل تغییر نیست.');
 const stages=state.stages||requiredProcessing(state.code,context,state.catalogItemId),progress=stageState(state,context),index=stages.indexOf(input.stage);
 const statements=[];
 if(!state.batch)statements.push(db.prepare(`INSERT INTO component_processing_batches(release_id,catalog_code,item_name,unit,lot_number,source_quantity,context_json,stages_json,rule_version,created_by_id,created_by_name,reason,work_date) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(input.releaseId,state.code,state.source.item_name,state.source.unit,state.source.lot_number,state.source.quantity,JSON.stringify(context),JSON.stringify(stages),processingRuleVersion,user.id,user.displayName,input.reason.trim(),input.workDate));
 if(input.stage==='context'){
  if(stages.length)problem('عملیات لازم را ثبت کنید؛ این بچ معاف از همهٔ مراحل نیست.');
  if(state.batch)return {replayed:true};
 }else{
  if(index<0||progress.slice(0,index).some(p=>!p.completed))problem('مرحلهٔ قبلی تکمیل نشده یا این مرحله برای قطعه تعریف نشده است.');
  if(![input.good,input.scrap].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1e9&&(state.source.unit!=='عدد'||Number.isSafeInteger(n)))||input.good+input.scrap<=0||progress[index].good+progress[index].scrap+input.good+input.scrap>progress[index].capacity+1e-7)problem('تعداد عملیات از ماندهٔ همین مرحله بیشتر است یا عدد صحیح نیست.');
  if(progress[index].version!==input.expectedVersion)problem('مانده هم‌زمان تغییر کرده است؛ تازه‌سازی کنید.');
  statements.push(db.prepare('INSERT INTO component_processing_events(id,release_id,stage,expected_version,good,scrap,stage_capacity,reason,work_date,actor_id,actor_name) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(input.id,input.releaseId,input.stage,input.expectedVersion,input.good,input.scrap,progress[index].capacity,input.reason.trim(),input.workDate,user.id,user.displayName));
 }
 try{await db.batch(statements);}catch {if(matches(await db.prepare('SELECT * FROM component_processing_events WHERE id=?').bind(input.id).first()))return {replayed:true};problem('بچ یا مانده هم‌زمان تغییر کرده است؛ تازه‌سازی کنید.');}
 return {replayed:false};
}
export function processingProgress(state,context=state.context){return stageState(state,context);}
