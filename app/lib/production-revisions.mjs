import {trocarTyvekReversalFence} from './trocar-tyvek-policy.mjs';
import {trocarSiliconeReversalFence} from './trocar-silicone-policy.mjs';
import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import {staplerIndicatorReversalFence} from './stapler-indicator-policy.mjs';
import {dependentLockQcSql,planLockQc} from './stapler-lock-qc.mjs';
import {ProductionRevisionError} from './production-revision-error.mjs';
export {ProductionRevisionError} from './production-revision-error.mjs';
import {releaseCanReceive,qcReceiptAllowedSql,physicalReceiptLineageAvailableSql,ncrChildLinkSql} from './qc-receipt-policy.mjs';
import {readModuleReceipt,reviseModuleExecution} from './assembly-module-execution.mjs';
import {usesAssemblyMarking} from './assembly-module-family.mjs';
import {readConsumption,reviseConsumptionStatements} from './production-optional-consumption.mjs';
import {validateModuleOperation} from './production-activity.mjs';
import {printingCountsUnchanged,resolvePrintingStatisticPart,validateLegacyPrintingQuantities} from './printing-statistics.mjs';
import {helperMinutes} from './module-labor.mjs';
import {decodeModuleDetails,encodeModuleDetails,validateDetailRows} from './module-context.mjs';
import {productionDateKey,actualDateError} from './factory-integrity.mjs';
import {isStatisticsRecord} from './production-record-mode.mjs';
import {nextPerformanceState} from './assembly-performance-review.mjs';

export const revisionFields = (table,type) => `(SELECT COUNT(*) FROM production_record_revisions v WHERE v.source_type='${type}' AND v.source_id=${table}.id) AS revision,
 (SELECT json_group_array(json_object('revision',revision,'reason',reason,'before',json(before_data),'after',json(after_data),'name',created_by_name,'at',created_at)) FROM production_record_revisions v WHERE v.source_type='${type}' AND v.source_id=${table}.id) AS editHistory`;
export async function ensureProductionRevisions(d1) {
 await d1.prepare(`CREATE TABLE IF NOT EXISTS production_record_revisions(id TEXT PRIMARY KEY NOT NULL,source_type TEXT NOT NULL,source_id TEXT NOT NULL,revision INTEGER NOT NULL,reason TEXT NOT NULL,before_data TEXT NOT NULL,after_data TEXT NOT NULL,created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(source_type,source_id,revision))`).run();
}
const fail=(message,status=400)=>{throw new ProductionRevisionError(message,status);};
async function preserveConsumption(db,before,input){const strict=await readModuleReceipt(db,before.id);if(strict){if(input.actualConsumptionSource)fail('منبع مصرف رسید ماژول قابل تغییر نیست.');return;}const receipt=await readConsumption(db,before.id);if(input.inventoryPolicy!==undefined&&(!receipt||input.inventoryPolicy!=='if_available'))fail('سیاست مصرف ثبت پیشین قابل تغییر نیست.');if(input.actualConsumptionSource!==undefined&&String(input.actualConsumptionSource)!==(receipt?.sourceId||''))fail('منبع مصرف ثبت پیشین قابل تغییر نیست.');}
const preserveMode=(before,input)=>{if(input.recordMode!==undefined&&input.recordMode!==(before.record_mode||'operational'))fail('نوع ثبت پس از ایجاد قابل تغییر نیست.');};
const integer=(input,key)=>{const n=Number(input[key]);if(!['number','string'].includes(typeof input[key])||!String(input[key]??'').trim()||!Number.isSafeInteger(n)||n<0)fail('تعدادها باید عدد صحیح نامنفی باشند.');return n;};
const guard=(d1,condition,args=[])=>d1.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE json('PRODUCTION_REVISION_CONFLICT') END`).bind(...args);
// A quality decision may change while lifecycle status remains unchanged (for
// example QC on a received grace-period batch). Fence the whole decision.
export function qualityReleaseRevisionGuard(d1,release,structural){
 const fields=['status','quantity','lot_number','qc_by_user_id','qc_by_name','qc_at','qc_comment',...(Object.hasOwn(release,'qc_status')?['qc_status']:[])];
 // An NCR alone is informational. Changing the underlying batch would strand
 // an issued rework/disposal document, even before its physical receipt.
 const lineage=structural?`NOT EXISTS(SELECT 1 FROM quality_nonconformities n
  JOIN quality_releases child ON ${ncrChildLinkSql('n','child')}
  WHERE n.source_release_id=revision_release.id AND child.status NOT IN ('cancelled','voided'))`
  :physicalReceiptLineageAvailableSql('revision_release');
 return guard(d1,`EXISTS(SELECT 1 FROM quality_releases revision_release WHERE id=? AND ${fields.map(field=>`${field}=?`).join(' AND ')} AND ${lineage})`,[release.id,...fields.map(field=>release[field])]);
}
export function revisionStatements(d1,user,type,before,after,input,savedModuleDetails=false) {
 const revision=Number(input.expectedRevision);
 if(!Number.isSafeInteger(revision)||revision<0)fail('نسخه سابقه معتبر نیست؛ فهرست را تازه کنید.',409);
 const reason=String(input.reason||'').trim();if(reason.length<5||reason.length>1000)fail('علت ویرایش باید بین ۵ تا ۱۰۰۰ نویسه باشد.');
 const afterSql=savedModuleDetails?"json_set(?, '$.operationDetails', (SELECT CAST(details_json AS TEXT) FROM record_operation_details WHERE record_id=?))":"?";
 const afterArgs=savedModuleDetails?[JSON.stringify(after),before.id]:[JSON.stringify(after)];
 return [guard(d1,`(SELECT COUNT(*) FROM production_record_revisions WHERE source_type=? AND source_id=?)=?`,[type,before.id,revision]),
 d1.prepare(`INSERT INTO production_record_revisions(id,source_type,source_id,revision,reason,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,${afterSql},?,?)`).bind(crypto.randomUUID(),type,before.id,revision+1,reason,JSON.stringify(before),...afterArgs,user.id,user.displayName),
 d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'production','edit_record',?,?,?,?,${afterSql},?,?)`).bind(crypto.randomUUID(),type,before.id,reason,JSON.stringify(before),...afterArgs,user.id,user.displayName)];
}
// Append compensating movements. Original inventory documents are never erased.
export function stockAdjustment(d1,user,item,delta,date,reference,notes,movementType='adjustment') {
 if(!Number.isFinite(delta)||Math.abs(delta)<0.0001)return [];
 return [guard(d1,'EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND current_qty+?>=-0.00001)',[item.id,delta]),
 d1.prepare('UPDATE inventory_items SET current_qty=current_qty+?,last_movement_at=? WHERE id=?').bind(delta,date,item.id),
 d1.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind('MOV-'+crypto.randomUUID(),movementType,item.warehouse_id,item.id,item.item_name,item.unit,delta,item.lot_number,date,reference,notes,user.id,user.displayName)];
}
// Review is itself a revision so an editor holding the pre-review version
// cannot silently discard a concurrent supervisor decision.
export async function reviewModulePerformance(d1,user,input,commit) {
 const {recordId,performanceState,expectedRevision}=input;
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)fail('نسخهٔ ثبت معتبر نیست. فهرست را تازه کنید.',409);
 const before=await d1.prepare('SELECT * FROM module_records WHERE id=?').bind(recordId).first();
 if(!before)fail('ثبت ماژول پیدا نشد.',404);
 const reason=performanceState==='approved'?'تأیید عملکرد توسط سرپرست':'برگشت عملکرد برای بررسی';
 const at=new Date().toISOString().slice(0,19).replace('T',' ');
 const after={...before,performance_state:performanceState,supervisor_review_name:user.displayName,supervisor_review_at:at};
 const eligible=`EXISTS(SELECT 1 FROM module_records m
   WHERE m.id=? AND ${activeModuleRecordSql('m.id')}
     AND m.activity_type='production' AND m.performance_state='pending_supervisor'
     AND m.performance_min_per_hour>0 AND m.performance_max_per_hour>=m.performance_min_per_hour
     AND m.actual_minutes>0 AND m.healthy_count BETWEEN 0 AND m.total_count
     AND EXISTS(SELECT 1 FROM personnel p WHERE p.id=m.operator_user_id)
     AND NOT EXISTS(SELECT 1 FROM module_record_helpers h WHERE h.module_record_id=m.id))`;
 await commit([
   guard(d1,eligible,[recordId]),
   ...revisionStatements(d1,user,'module',before,after,{expectedRevision,reason}),
   d1.prepare(`UPDATE module_records SET performance_state=?,supervisor_review_name=?,supervisor_review_at=? WHERE id=?`)
     .bind(performanceState,user.displayName,at,recordId)
 ],{id:recordId});
}

export async function editModuleRecord(d1,user,input,rebuild,commit,resolveContext) {
 const before=await d1.prepare('SELECT * FROM module_records WHERE id=?').bind(String(input.id||'')).first();if(!before)fail('آمار ماژول پیدا نشد.',404);
 if(!await d1.prepare(`SELECT 1 WHERE ${activeModuleRecordSql("?")}`).bind(before.id).first())fail("ثبت ابطال‌شده قابل ویرایش نیست.",409);
 const storedDefective=await d1.prepare("SELECT details_json FROM record_operation_details WHERE record_type='module' AND record_id=?").bind(before.id).first();
 if(storedDefective?.details_json&&JSON.parse(storedDefective.details_json).forcepsDefect)fail('اصلاح ثبت دارای ضایعات فورسپس تا آماده‌شدن برگشت مستند موجودی مجاز نیست.',409);
 preserveMode(before,input);await preserveConsumption(d1,before,input);
 const helperRows=(await d1.prepare('SELECT * FROM module_record_helpers WHERE module_record_id=?').bind(before.id).all()).results;
 const removedLastHelper=helperRows.length>0&&Array.isArray(input.helpers)&&input.helpers.length===0;
 const context=resolveContext?await resolveContext(before,input,removedLastHelper):{};
 const after={...before,...(context.fields||{})};
 const identityChanged=['module_name','product_name','activity_type','activity_name','work_order'].some(k=>after[k]!==before[k]);
 if(identityChanged&&usesAssemblyMarking(after.product_name,after.module_name))fail('مرحلهٔ لیزر به مشخصات واقعی ردیابی نیاز دارد. آن را از فرم ثبت جدید وارد کنید.',409);
 for(const [field,key] of Object.entries({total_count:'totalCount',healthy_count:'healthyCount',repair_pending_count:'repairPendingCount',repaired_count:'repairedCount',washing_count:'washingCount',downtime_minutes:'downtimeMinutes'}))after[field]=integer(input,key);
 for(const [field,key] of Object.entries({work_date:'workDate',start_time:'startTime',end_time:'endTime',notes:'notes',downtime_reason:'downtimeReason'}))after[field]=String(input[key]??before[field]).trim();
 const error=actualDateError(after.work_date);if(error)fail(error);
 if(after.activity_type!=='support'&&(after.total_count<=0||after.healthy_count+after.repair_pending_count!==after.total_count||after.repaired_count>after.healthy_count))fail('جمع سالم و تعمیری باید برابر کل باشد؛ اصلاح‌شده زیرمجموعه سالم است.');
 const minutes=time=>/^([01]\d|2[0-3]):[0-5]\d$/.test(time)?Number(time.slice(0,2))*60+Number(time.slice(3)):NaN;
 const start=minutes(after.start_time),end=minutes(after.end_time),elapsed=end>start?end-start:end<start?end+1440-start:0;
 after.actual_minutes=elapsed-after.downtime_minutes;if(!Number.isFinite(start+end)||after.actual_minutes<=0)fail('ساعت شروع، پایان و توقف باید کارکرد مفید مثبت ایجاد کنند.');
 let nextHelpers=helperRows;
 if(input.helpers!==undefined){
  if(!Array.isArray(input.helpers)||input.helpers.length>20)fail('فهرست نفرات کمکی معتبر نیست.');
  const seen=new Set([after.operator_user_id]);nextHelpers=[];
  for(const row of input.helpers){
   if(!row||seen.has(row.personnelId))fail('اپراتور و نفرات کمکی نباید تکرار شوند.');seen.add(row.personnelId);
   const person=await d1.prepare('SELECT id,full_name FROM personnel WHERE id=? AND is_active=1').bind(String(row.personnelId||'')).first();
   if(!person)fail('نفر کمکی را از پرسنل فعال انتخاب کنید.');
   const next={personnel_id:person.id,name_snapshot:person.full_name,start_time:String(row.startTime||''),end_time:String(row.endTime||''),downtime_minutes:Number(row.downtimeMinutes||0)};
   try{next.actual_minutes=helperMinutes({startTime:next.start_time,endTime:next.end_time,downtimeMinutes:next.downtime_minutes},{startTime:after.start_time,endTime:after.end_time});}catch(e){fail(e.message);}
   nextHelpers.push(next);
  }
 }else for(const row of nextHelpers){
  if(row.personnel_id===after.operator_user_id)fail('اپراتور اصلی در نفرات کمکی تکرار شده است.');
  try{helperMinutes({startTime:row.start_time,endTime:row.end_time,downtimeMinutes:row.downtime_minutes},{startTime:after.start_time,endTime:after.end_time});}catch(e){fail(e.message);}
 }
 if(nextHelpers.length){after.performance_min_per_hour=0;after.performance_max_per_hour=0;}
 const oldParts=decodeModuleDetails(before.scrap_details),waste=input.wasteRows??oldParts.waste,returns=input.returnRows??oldParts.returns;
 if(!validateDetailRows(waste)||!validateDetailRows(returns)||waste.some(row=>!(context.wasteParts||oldParts.waste.map(r=>r.part)).includes(row.part))||returns.some(row=>!(context.returnParts||oldParts.returns.map(r=>r.part)).includes(row.part)))fail('قطعه ضایعات یا مرجوعی باید با محصول و ماژول انتخاب‌شده تطابق داشته باشد.');
 after.scrap_details=encodeModuleDetails(returns,waste);after.scrap_count=waste.reduce((sum,row)=>sum+row.count,0);after.returned_count=returns.reduce((sum,row)=>sum+row.count,0);
 const changedCounts=identityChanged||after.total_count!==before.total_count||after.healthy_count!==before.healthy_count||JSON.stringify(waste)!==JSON.stringify(oldParts.waste);
 if(changedCounts&&await d1.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_module_trace_pairs'").first()&&(await d1.prepare('SELECT 1 FROM assembly_module_trace_pairs WHERE record_id=? LIMIT 1').bind(before.id).first()||await d1.prepare('SELECT 1 FROM assembly_module_brand_marks WHERE record_id=? LIMIT 1').bind(before.id).first()||await d1.prepare("SELECT 1 FROM assembly_module_trace_uses WHERE record_id=? AND event='mark' LIMIT 1").bind(before.id).first()))fail('این آمار دارای علامت‌گذاری یا هویت ردیابی است؛ تعداد و هویت آن قابل بازنویسی نیست.',409);
 after.performance_state=nextPerformanceState({activityType:after.activity_type,helperCount:nextHelpers.length,minPerHour:after.performance_min_per_hour,maxPerHour:after.performance_max_per_hour});after.supervisor_review_name='';after.supervisor_review_at='';
 if(after.notes.length>5000||after.downtime_reason.length>1000)fail('توضیحات بیش از حد مجاز است.');
 const operationDetails=await d1.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').bind(before.id).first();
 const nextDetails={...JSON.parse(operationDetails?.details_json||'{}')};
 if(nextDetails.trocarTyvekApproval&&identityChanged)fail('محصول و مرحلهٔ سند دارای مصرف تایوک قابل تغییر نیست.',409);
 if(nextDetails.trocarSiliconeApproval&&identityChanged)fail('محصول و مرحلهٔ سند دارای مصرف سیلیکون ET034 قابل تغییر نیست.',409);
 if(nextDetails.staplerIndicatorApproval&&identityChanged)fail('محصول و مرحلهٔ سند دارای مصرف اندیکاتور EO863 قابل تغییر نیست.',409);
 if(!isStatisticsRecord(before)&&identityChanged&&after.module_name==='QC قفل')fail('برای ثبت QC قفل، مرجع فایر سالم را در فرم جدید انتخاب کنید.',409);
 let lockReferenceGuard;
 if(nextDetails.operationalHolder&&(identityChanged||(input.operationalHolderItemId&&input.operationalHolderItemId!==nextDetails.operationalHolder.itemId)))fail('هویت ماژول و منبع هولدر برگشتی سند قبلی قابل تغییر نیست.',409);
 if(!isStatisticsRecord(before)&&identityChanged&&after.module_name==='مونتاژ هولدر فلزی محصول نهایی')fail('مونتاژ هولدر محصول نهایی را با منبع واقعی در فرم جدید ثبت کنید.',409);
 if(nextDetails.fireQcReference){
  if(identityChanged)fail('این ثبت به فایر سالم متصل است. برای تغییر مرحله، سند آزمون و مرجع فایر را تعیین تکلیف کنید.',409);
  if(input.fireQcRecordId!==undefined&&input.fireQcRecordId!==nextDetails.fireQcReference.recordId)fail('مرجع ثبت قبلی آزمون قابل جایگزینی نیست.',409);
  if(after.total_count!==before.total_count||after.work_date!==before.work_date){
   const plan=await planLockQc(d1,{recordId:nextDetails.fireQcReference.recordId,totalCount:after.total_count,workDate:after.work_date,productName:after.product_name});
   nextDetails.fireQcReference=plan.reference;lockReferenceGuard=plan.guard;
  }
 }
 if(nextDetails.operationalObservation&&(identityChanged||returns.length||(waste.length&&!context.observationWasteAllowed)))fail('هویت و گردش موجودی این ثبت اطلاعاتی قابل تغییر نیست.',409);
 if(isStatisticsRecord(before)||nextDetails.operationalObservation){
  if(!identityChanged&&after.module_name==='چاپ قطعات')try{validateLegacyPrintingQuantities(oldParts,{waste,returns},context.printingParts||[]);}catch(e){fail(e.message);}
  let printedPart;try{printedPart=resolvePrintingStatisticPart(input.printedPart,{productName:after.product_name,moduleName:after.module_name,activityType:after.activity_type,options:context.printingParts||[],previous:nextDetails.printedPart,unchanged:printingCountsUnchanged(before,after,oldParts,{waste,returns})});}catch(e){fail(e.message);}
  delete nextDetails.printedPart;if(printedPart)nextDetails.printedPart=printedPart;
 }
 if(input.workInstruction!==undefined){nextDetails.workInstruction=String(input.workInstruction).trim();if(nextDetails.workInstruction.length>2000)fail('دستورالعمل بیش از حد مجاز است.');}
 const operationInput={...nextDetails,...input};
 // A changed operation starts without unrelated needle/leak metadata.
 if(after.module_name!==before.module_name){for(const key of ['needleType','defectRows','leakTests','jawCondition'])if(input[key]===undefined)delete operationInput[key];}
 if(after.module_name!=='تست نشتی')delete operationInput.leakTests;
 if(after.activity_type!=='support')delete operationInput.supportWork;
 const allowLegacySupport=before.activity_type==='support'&&after.activity_type==='support'&&before.activity_name===after.activity_name&&!nextDetails.supportWork;
 let validated;try{validated=validateModuleOperation(operationInput,{moduleName:after.activity_type==='support'?'':after.module_name,activityName:after.activity_name,totalCount:after.total_count,healthyCount:after.healthy_count,repairPendingCount:after.repair_pending_count},{allowLegacySupport,productName:after.product_name,allowLegacyLeakTests:before.product_name===after.product_name&&before.module_name===after.module_name&&input.leakTests===undefined&&input.defectRows===undefined});}catch(e){fail(e.message);}
 for(const key of ['needleType','defectRows','leakTests','disassemblySize','jawCondition','supportWork'])delete nextDetails[key];Object.assign(nextDetails,validated);
 const savedCustody=Boolean(nextDetails.operationalHolder&&changedCounts);
 const revision=revisionStatements(d1,user,'module',{...before,helpers:helperRows,operationDetails:operationDetails?.details_json||'{}'},{...after,helpers:nextHelpers,operationDetails:JSON.stringify(nextDetails)},input,savedCustody);
 const statements=savedCustody?[revision[0]]:revision;
 if(context.activeProductGuard)statements.push(context.activeProductGuard);
 if(lockReferenceGuard)statements.push(lockReferenceGuard);
 if(before.module_name==='QC فایر'&&(identityChanged||after.healthy_count<before.healthy_count||after.work_date!==before.work_date)){
  if(await d1.prepare(dependentLockQcSql).bind(before.id).first())fail('این فایر مرجع آزمون قفل است؛ اصلاح نتیجه یا تاریخ آن نیاز به تعیین تکلیف آزمون مرتبط دارد.',409);
  statements.push(guard(d1,'NOT EXISTS('+dependentLockQcSql+')',[before.id]));
 }
 statements.push(d1.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'module',?) ON CONFLICT(record_id) DO UPDATE SET details_json=excluded.details_json").bind(before.id,JSON.stringify(nextDetails)));
 if(identityChanged){
  if(await d1.prepare("SELECT 1 FROM qc_inspections WHERE trace_reference=? LIMIT 1").bind('module-record:'+before.id).first())fail('این آمار بازرسی مرتبط دارد؛ تغییر محصول یا ماژول نیازمند اصلاح زنجیرهٔ بازرسی است.',409);
  statements.push(guard(d1,'NOT EXISTS(SELECT 1 FROM qc_inspections WHERE trace_reference=?)',['module-record:'+before.id]));
 }
 const strictRevision=await reviseModuleExecution(d1,user,before,after,waste,{definitionRevisionId:String(input.definitionRevisionId||'')});
 if(strictRevision)statements.push(...strictRevision);
 else if(isStatisticsRecord(before))statements.push(...await reviseConsumptionStatements(d1,user,{recordId:before.id,sourceType:'module',productName:after.product_name,moduleName:after.module_name,activityType:after.activity_type,totalCount:after.total_count,healthyCount:after.healthy_count,workDate:after.work_date,wasteRows:waste}));
 if(!strictRevision&&changedCounts&&!isStatisticsRecord(before)&&!nextDetails.operationalObservation){
  if(nextDetails.staplerIndicatorApproval!==undefined)
   statements.unshift(await staplerIndicatorReversalFence(d1,before,nextDetails.staplerIndicatorApproval));
  if(nextDetails.trocarTyvekApproval!==undefined)
   statements.unshift(await trocarTyvekReversalFence(d1,before,nextDetails.trocarTyvekApproval));
  if(nextDetails.trocarSiliconeApproval!==undefined)
   statements.unshift(await trocarSiliconeReversalFence(d1,before,nextDetails.trocarSiliconeApproval));
  if(await d1.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_module_washes'").first()){
   if(await d1.prepare("SELECT 1 FROM assembly_module_washes WHERE item_id='ASMOUT-'||?").bind(before.id).first())fail('این ماژول شست‌وشوی ثبت‌شده دارد؛ اصلاح تعداد یا هویت نیازمند تعیین تکلیف سند شست‌وشو و مرحله بعد است.',409);
   statements.push(guard(d1,"NOT EXISTS(SELECT 1 FROM assembly_module_washes WHERE item_id='ASMOUT-'||?)",[before.id]));
  }
  const allocated=await d1.prepare('SELECT declared_quantity+legacy_quantity AS qty FROM stapler_output_sources WHERE id=?').bind(before.id).first()||{qty:0};
  if(await d1.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_ready_allocations'").first()){
   const ready=await d1.prepare('SELECT COALESCE(SUM(quantity),0) qty FROM assembly_ready_allocations WHERE module_id=?').bind(before.id).first();allocated.qty=Math.max(Number(allocated.qty||0),Number(ready?.qty||0));
   statements.push(guard(d1,'(SELECT COALESCE(SUM(quantity),0) FROM assembly_ready_allocations WHERE module_id=?)<=?',[before.id,identityChanged?0:after.healthy_count]));
  }
  statements.push(guard(d1,'NOT EXISTS(SELECT 1 FROM stapler_output_sources WHERE id=? AND declared_quantity+legacy_quantity>?)',[before.id,after.healthy_count]));
  if(identityChanged&&Number(allocated?.qty||0)>0)fail('از این آمار خروج محصول اعلام شده است؛ ابتدا سند خروج مرتبط را اصلاح کنید.',409);
  if(identityChanged)statements.push(guard(d1,'NOT EXISTS(SELECT 1 FROM stapler_output_sources WHERE id=? AND declared_quantity+legacy_quantity>0)',[before.id]));
  if(Number(allocated?.qty||0)>after.healthy_count)fail('تعداد سالم کمتر از خروج قبلاً اعلام‌شده است؛ ابتدا سند خروج مرتبط را اصلاح کنید.',409);
  const movements=(await d1.prepare(`SELECT i.*,SUM(m.quantity) AS net FROM inventory_movements m JOIN inventory_items i ON i.id=m.item_id WHERE m.reference_no=? AND m.id NOT GLOB 'HLDI-*' AND m.id NOT GLOB 'HLDR-*' GROUP BY i.id`).bind(before.id).all()).results;
  const restored=new Map();
  for(const item of movements){
   if(Number(item.net)<0){restored.set(item.id,-Number(item.net));statements.push(...stockAdjustment(d1,user,item,-Number(item.net),after.work_date,before.id,'برگشت مصرف قبلی برای اصلاح آمار ماژول','production_consume'));}
   else if(Number(item.net)>0){if(identityChanged)restored.set(item.id,-Number(item.net));statements.push(...stockAdjustment(d1,user,item,identityChanged?-Number(item.net):after.healthy_count-before.healthy_count,after.work_date,before.id,'اصلاح تعداد یا ماژول خروجی','production_output'));}
  }
  if(identityChanged)for(const item of movements.filter(r=>Number(r.net)>0)){
   if(Number(item.current_qty)<Number(item.net)||await d1.prepare('SELECT 1 FROM inventory_movements WHERE item_id=? AND reference_no<>? AND quantity<0 LIMIT 1').bind(item.id,before.id).first())fail('خروجی این آمار مصرف یا منتقل شده است؛ ابتدا سند وابسته باید اصلاح شود.',409);
   statements.push(guard(d1,'NOT EXISTS(SELECT 1 FROM inventory_movements WHERE item_id=? AND reference_no<>? AND quantity<0)',[item.id,before.id]));
  }
  const consumed=(await d1.prepare('SELECT * FROM assembly_consumptions WHERE workflow_record_id=?').bind(before.id).all()).results;
  for(const row of consumed)statements.push(d1.prepare(`INSERT INTO assembly_consumptions(id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),before.id,row.production_order_id,row.cleanroom_request_id,row.request_line_id,row.item_name,row.unit,-row.quantity,user.id,user.displayName));
  statements.push(...await rebuild(before,after,restored,movements.some(item=>Number(item.net)>0)));
 }
 after.performance_state=nextPerformanceState({activityType:after.activity_type,helperCount:nextHelpers.length,minPerHour:after.performance_min_per_hour,maxPerHour:after.performance_max_per_hour});after.supervisor_review_name='';after.supervisor_review_at='';
 const keys=['operator_user_id','operator_name','product_name','module_name','activity_type','activity_name','work_order','shift','performance_min_per_hour','performance_max_per_hour','total_count','healthy_count','repair_pending_count','repaired_count','washing_count','downtime_minutes','work_date','start_time','end_time','notes','downtime_reason','actual_minutes','performance_state','supervisor_review_name','supervisor_review_at','scrap_details','scrap_count','returned_count'];
 if(input.helpers!==undefined){statements.push(d1.prepare('DELETE FROM module_record_helpers WHERE module_record_id=?').bind(before.id));for(const row of nextHelpers)statements.push(d1.prepare('INSERT INTO module_record_helpers(id,module_record_id,personnel_id,name_snapshot,start_time,end_time,downtime_minutes,actual_minutes,created_by_user_id) VALUES(?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),before.id,row.personnel_id,row.name_snapshot,row.start_time,row.end_time,row.downtime_minutes,row.actual_minutes,user.id));}
 statements.push(d1.prepare(`UPDATE module_records SET ${keys.map(k=>k+'=?').join(',')} WHERE id=?`).bind(...keys.map(k=>after[k]),before.id));
 if(savedCustody)statements.push(...revision.slice(1));
 statements.unshift(guard(d1,activeModuleRecordSql("?"),[before.id]));
 await commit(statements,{id:before.id});return before.id;
}
export async function editProductionOutput(d1,user,input,commit) {
 const before=await d1.prepare("SELECT * FROM workflow_records WHERE id=? AND form_type='production'").bind(String(input.id||'')).first();if(!before)fail('سند تولید پیدا نشد.',404);if(before.result==='cancelled')fail('سند ابطال‌شده قابل ویرایش نیست.',409);
 preserveMode(before,input);await preserveConsumption(d1,before,input);
 const details=await d1.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').bind(before.id).first();
 if(isStatisticsRecord(before)){
  const total=integer(input,'totalCount'),date=String(input.workDate??before.work_date).trim(),error=actualDateError(date);if(error)fail(error);if(total<=0)fail('تعداد تولید باید مثبت باشد.');
  if(['repairedCount','scrapCount','rejectedCount'].some(k=>input[k]!==undefined&&Number(input[k])!==0)||(input.acceptedCount!==undefined&&Number(input.acceptedCount)!==total))fail('شمارش آمار مستقل معتبر نیست.');
  const old=JSON.parse(details?.details_json||'{}'),next={...old,lotNumber:String(input.lotNumber??input.outputLotNumber??old.lotNumber??'').trim(),counter:String(input.counter??old.counter??'').trim(),productionConditions:String(input.productionConditions??old.productionConditions??'').trim()};
  const after={...before,total_count:total,accepted_count:total,repaired_count:0,work_date:date,notes:String(input.notes??before.notes).trim()};
  if(!next.lotNumber||next.lotNumber.length>120||next.counter.length>120||next.productionConditions.length>500||after.notes.length>5000)fail('لات، شمارنده یا توضیحات معتبر نیست.');
  if(['productId','productName','planId','workOrderCode','bomRevisionId','sourceModuleId','cleanroomRequestId','outputWarehouseId'].some(k=>input[k]!==undefined&&String(input[k]).trim()!==String(({productId:old.productId,productName:before.product_name})[k]||'')))fail('هویت محصول یا اتصال عملیاتی آمار قابل تغییر نیست.');
  const statements=revisionStatements(d1,user,'workflow',{...before,operationDetails:details?.details_json||'{}'},{...after,operationDetails:JSON.stringify(next)},input);
  statements.push(guard(d1,"EXISTS(SELECT 1 FROM workflow_records WHERE id=? AND record_mode='statistics_only' AND result<>'cancelled')",[before.id]),d1.prepare('UPDATE workflow_records SET total_count=?,accepted_count=?,work_date=?,notes=? WHERE id=?').bind(total,total,date,after.notes,before.id),d1.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'production',?) ON CONFLICT(record_id) DO UPDATE SET details_json=excluded.details_json").bind(before.id,JSON.stringify(next)));
  statements.push(...await reviseConsumptionStatements(d1,user,{recordId:before.id,sourceType:'workflow',productId:old.productId,productName:before.product_name,totalCount:total,workDate:date}));
  await commit(statements,{id:before.id});return before.id;
 }
 const release=await d1.prepare('SELECT * FROM quality_releases WHERE source_record_id=? AND source_type IN (\'production\',\'packaging_stapler\')').bind(before.id).first();if(!release)fail('بچ خروج مرتبط پیدا نشد؛ سند قدیمی باید تطبیق داده شود.',409);
 const after={...before,total_count:integer(input,'totalCount'),accepted_count:0,repaired_count:input.repairedCount===undefined?before.repaired_count:integer(input,'repairedCount'),notes:String(input.notes??before.notes).trim(),work_date:String(input.workDate??before.work_date).trim()};
 after.accepted_count=after.total_count-after.repaired_count;
 if(after.total_count<=0||after.accepted_count<0)fail('تعداد خروج باید مثبت و کمتر از تعداد تعمیری نباشد.');const error=actualDateError(after.work_date);if(error)fail(error);
 const lot=String(input.lotNumber??release.lot_number).trim();if(!lot||lot.length>120)fail('شماره لات الزامی و حداکثر ۱۲۰ نویسه است.');
 const order=await d1.prepare('SELECT * FROM production_orders WHERE order_code=? LIMIT 1').bind(before.work_order_code).first();
 if(order?.status==='closed'&&after.work_date!==before.work_date&&order.completed_date&&productionDateKey(after.work_date)>productionDateKey(order.completed_date))fail('تاریخ اصلاح‌شده از پایان واقعی دستور بسته‌شده دیرتر است؛ ابتدا پایان واقعی دستور باید با مجوز اصلاح شود.',409);
 const structural=after.total_count!==before.total_count||lot!==release.lot_number;
 const inspectionIds=(await d1.prepare('SELECT id FROM qc_inspections WHERE source_release_id=?').bind(release.id).all()).results.map(row=>row.id);
 const oldDetails=JSON.parse(details?.details_json||'{}');
 const nextDetails={...oldDetails,lotNumber:lot,counter:String(input.counter??oldDetails.counter??'').trim(),productionConditions:String(input.productionConditions??oldDetails.productionConditions??'').trim()};
 const statements=revisionStatements(d1,user,'workflow',{...before,inspectionIds,invalidatedInspectionIds:structural?inspectionIds:[],outputLot:release.lot_number,release,operationDetails:details?.details_json||'{}'},{...after,outputLot:lot,operationDetails:JSON.stringify(nextDetails)},input);
 if(order){const hasCompletion=Object.hasOwn(order,'completed_date');statements.push(guard(d1,`EXISTS(SELECT 1 FROM production_orders WHERE id=? AND status=? ${hasCompletion?'AND completed_date=?':''})`,[order.id,order.status,...(hasCompletion?[order.completed_date]:[])]));}
 statements.push(qualityReleaseRevisionGuard(d1,release,structural));
 if(structural){
  statements.push(guard(d1,'NOT EXISTS(SELECT 1 FROM packaging_batches WHERE source_workflow_record_id=?)',[before.id]));
  const packed=await d1.prepare('SELECT id FROM packaging_batches WHERE source_workflow_record_id=? LIMIT 1').bind(before.id).first();if(packed)fail('این خروج به بسته‌بندی بعدی متصل است؛ ابتدا سند بسته‌بندی مرتبط را تعیین تکلیف کنید تا Lot و موجودی پایین‌دست خراب نشود.',409);
  if(await d1.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_ready_allocations'").first()){
   const allocation=await d1.prepare('SELECT * FROM assembly_ready_allocations WHERE workflow_id=?').bind(before.id).first();
   if(allocation){const item=await d1.prepare('SELECT * FROM inventory_items WHERE id=?').bind(allocation.item_id).first();if(!item)fail('موجودی منبع تولید پیدا نشد.',409);
    const delta=after.total_count-Number(allocation.quantity);
    statements.push(guard(d1,'EXISTS(SELECT 1 FROM assembly_ready_allocations WHERE workflow_id=? AND quantity=?)',[before.id,allocation.quantity]));
    statements.push(...stockAdjustment(d1,user,item,-delta,after.work_date,before.id,'اصلاح مصرف خروجی کامل ماژول','production_consume'));
    statements.push(d1.prepare('UPDATE assembly_ready_allocations SET quantity=? WHERE workflow_id=?').bind(after.total_count,before.id));
   }
  }
  const source=await d1.prepare('SELECT module_record_id,quantity FROM workflow_module_outputs WHERE workflow_record_id=?').bind(before.id).first();
  if(source){statements.push(d1.prepare('DELETE FROM workflow_module_outputs WHERE workflow_record_id=?').bind(before.id),d1.prepare('INSERT INTO workflow_module_outputs(workflow_record_id,module_record_id,quantity) VALUES(?,?,?)').bind(before.id,source.module_record_id,after.total_count));}
  const consumes=(await d1.prepare('SELECT request_line_id,item_name,unit,production_order_id,cleanroom_request_id,SUM(quantity) AS qty FROM assembly_consumptions WHERE workflow_record_id=? GROUP BY request_line_id').bind(before.id).all()).results;
  for(const line of consumes){const delta=Math.round((after.total_count-before.total_count)*Number(line.qty)/before.total_count*1000)/1000;
   const item=await d1.prepare('SELECT * FROM inventory_items WHERE id=?').bind('CRASM-'+line.request_line_id).first();if(!item&&delta)fail('ردیف مصرف قدیمی هنوز موجودی رسمی مونتاژ ندارد؛ تطبیق انبار لازم است.',409);
   if(item)statements.push(...stockAdjustment(d1,user,item,-delta,after.work_date,before.id,'اصلاح مصرف سند خروج','production_consume'));
   if(delta)statements.push(d1.prepare(`INSERT INTO assembly_consumptions(id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),before.id,line.production_order_id,line.cleanroom_request_id,line.request_line_id,line.item_name,line.unit,delta,user.id,user.displayName));
  }
  // A changed quantity/Lot invalidates the previous quality decision. Reverse
  // only this batch's receipt and put the corrected batch back in the QC queue.
  if(release.status==='received'){
   const movements=(await d1.prepare('SELECT i.*,SUM(m.quantity) AS net FROM inventory_movements m JOIN inventory_items i ON i.id=m.item_id WHERE m.reference_no=? GROUP BY i.id').bind(release.release_no).all()).results;
   if(!movements.length)fail('سند دریافت انبار این بچ پیدا نشد؛ اصلاح موجودی نیازمند تطبیق سند است.',409);
   for(const item of movements)if(Number(item.net)>0)statements.push(...stockAdjustment(d1,user,item,-Number(item.net),after.work_date,release.release_no,'برگشت دریافت بچ اصلاح‌شده؛ منتظر کنترل کیفیت مجدد'));
  }
  statements.push(d1.prepare(`UPDATE quality_releases SET quantity=?,lot_number=?,status='pending_qc'${Object.hasOwn(release,'qc_status')?",qc_status='pending_qc'":''},qc_by_user_id='',qc_by_name='',qc_at='',qc_comment='',received_by_user_id='',received_by_name='',received_at='' WHERE id=?`).bind(after.total_count,lot,release.id));
  statements.push(d1.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) SELECT ?||id,?||id,id,'خروج محصول اصلاح شد؛ کنترل مجدد لازم است',?,'qc-inspections' FROM factory_users WHERE is_active=1 AND (role_title LIKE '%کیفیت%' OR id=?)`).bind('NTF-'+crypto.randomUUID(),`output-edit:${crypto.randomUUID()}:`,release.release_no+' · '+lot,release.received_by_user_id));
 }
 if(String(input.counter??'').length>120||String(input.productionConditions??'').length>500||after.notes.length>5000)fail('طول شمارنده، شرایط یا توضیحات بیشتر از حد مجاز است.');

 statements.push(d1.prepare('UPDATE workflow_records SET total_count=?,accepted_count=?,repaired_count=?,work_date=?,notes=?,result=? WHERE id=?').bind(after.total_count,after.accepted_count,after.repaired_count,after.work_date,after.notes,structural?'pending_qc':before.result,before.id),d1.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'production',?) ON CONFLICT(record_id) DO UPDATE SET details_json=excluded.details_json").bind(before.id,JSON.stringify(nextDetails)));
 await commit(statements,{id:before.id});return before.id;
}

// A duplicate is cancelled, never erased. Only an undelivered chain without downstream use is eligible.
export async function cancelDuplicateProduction(d1,user,input,commit){
 const id=String(input.id||''),keepId=String(input.duplicateOfId||'');
 const before=await d1.prepare("SELECT * FROM workflow_records WHERE id=? AND form_type='production'").bind(id).first();
 const keep=await d1.prepare("SELECT * FROM workflow_records WHERE id=? AND form_type='production'").bind(keepId).first();
 if(!before||!keep||id===keepId)fail('سند تکراری و سند اصلی را جدا انتخاب کنید.');
 preserveMode(before,input);await preserveConsumption(d1,before,input);if(isStatisticsRecord(before)!==isStatisticsRecord(keep))fail('سند آماری و عملیاتی تکرار یکدیگر نیستند.');
 if(before.result==='cancelled'||keep.result==='cancelled')fail('یکی از سندها قبلاً ابطال شده است.',409);
 const details=await d1.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').bind(id).first();
 const keptDetails=await d1.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').bind(keepId).first();
 const a=JSON.parse(details?.details_json||'{}'),b=JSON.parse(keptDetails?.details_json||'{}');
 if(['product_name','work_order_code','work_date','total_count','accepted_count','repaired_count','bom_revision_id'].some(k=>before[k]!==keep[k])||a.lotNumber!==b.lotNumber||a.counter!==b.counter)fail('محصول، دستور، تاریخ، تعداد، BOM، لات و شمارندهٔ دو سند باید یکسان باشند.');
 if(isStatisticsRecord(before)){
  const after={...before,result:'cancelled',total_count:0,accepted_count:0,repaired_count:0,scrap_count:0,rejected_count:0},next={...a,cancellation:{duplicateOfId:keepId,originalQuantity:before.total_count,reason:String(input.reason||''),by:user.displayName,at:new Date().toISOString()}};
  const statements=revisionStatements(d1,user,'workflow',{...before,operationDetails:details?.details_json||'{}'},{...after,operationDetails:JSON.stringify(next)},input);
  statements.push(guard(d1,"EXISTS(SELECT 1 FROM workflow_records WHERE id=? AND record_mode='statistics_only' AND result<>'cancelled' AND total_count=? AND work_date=? AND product_name=? AND work_order_code=? AND accepted_count=? AND repaired_count=? AND bom_revision_id=?)",[keepId,keep.total_count,keep.work_date,keep.product_name,keep.work_order_code,keep.accepted_count,keep.repaired_count,keep.bom_revision_id]),guard(d1,"EXISTS(SELECT 1 FROM workflow_records WHERE id=? AND record_mode='statistics_only' AND result<>'cancelled')",[id]),guard(d1,"COALESCE((SELECT details_json FROM record_operation_details WHERE record_id=?),'{}')=?",[keepId,keptDetails?.details_json||'{}']),d1.prepare("UPDATE workflow_records SET result='cancelled',total_count=0,accepted_count=0,repaired_count=0,scrap_count=0,rejected_count=0 WHERE id=?").bind(id),d1.prepare('UPDATE record_operation_details SET details_json=? WHERE record_id=?').bind(JSON.stringify(next),id));
  statements.push(...await reviseConsumptionStatements(d1,user,{recordId:id,sourceType:'workflow',workDate:before.work_date},{cancel:true}));
  await commit(statements,{id,duplicateOfId:keepId});return id;
 }
 const releases=(await d1.prepare('SELECT * FROM quality_releases WHERE source_record_id=?').bind(id).all()).results;
 if(!releases.length||releases.some(r=>!releaseCanReceive(r.status)))fail('این سند دریافت یا ابطال شده است؛ ابتدا سند پایین‌دست باید با مجوز اصلاح شود.',409);
 if(await d1.prepare('SELECT 1 FROM packaging_batches WHERE source_workflow_record_id=? LIMIT 1').bind(id).first())fail('سند بسته‌بندی مرتبط دارد؛ ابطال مستقیم مجاز نیست.',409);
 const order=await d1.prepare('SELECT * FROM production_orders WHERE order_code=? LIMIT 1').bind(before.work_order_code).first();
 if(order?.status==='closed'&&(order.completed_date||order.closed_at))fail('دستور به‌صورت رسمی بسته شده؛ پیش از ابطال با مجوز بازگشایی شود.',409);
 const after={...before,result:'cancelled',total_count:0,accepted_count:0,repaired_count:0,scrap_count:0,rejected_count:0};
 const nextDetails={...a,cancellation:{duplicateOfId:keepId,originalQuantity:before.total_count,reason:String(input.reason||''),by:user.displayName,at:new Date().toISOString()}};
 const statements=revisionStatements(d1,user,'workflow',{...before,operationDetails:details?.details_json||'{}',releases},{...after,operationDetails:JSON.stringify(nextDetails)},input);
 statements.push(guard(d1,"COALESCE((SELECT details_json FROM record_operation_details WHERE record_id=?),'{}')=?",[keepId,keptDetails?.details_json||'{}']));
 statements.push(guard(d1,'EXISTS(SELECT 1 FROM workflow_records WHERE id=? AND result<>? AND total_count=? AND work_date=? AND work_order_code=?)',[keepId,'cancelled',keep.total_count,keep.work_date,keep.work_order_code]),guard(d1,"EXISTS(SELECT 1 FROM workflow_records WHERE id=? AND result<>? AND total_count=?)",[id,'cancelled',before.total_count]),guard(d1,'NOT EXISTS(SELECT 1 FROM packaging_batches WHERE source_workflow_record_id=?)',[id]));
 for(const release of releases){
 statements.push(qualityReleaseRevisionGuard(d1,release,true),guard(d1,`EXISTS(SELECT 1 FROM quality_releases q WHERE q.id=? AND ${qcReceiptAllowedSql('q')} AND q.quantity=?)`,[release.id,release.quantity]));
 statements.push(d1.prepare(`UPDATE quality_releases SET quantity=0${Object.hasOwn(release,'qc_status')?",qc_status=CASE WHEN status IN ('qc_rejected','rejected','quarantine','quarantined','hold') THEN status WHEN qc_status<>'' THEN qc_status ELSE status END":''},status='cancelled' WHERE id=?`).bind(release.id));
 }
 const movements=(await d1.prepare('SELECT i.*,SUM(m.quantity) AS net FROM inventory_movements m JOIN inventory_items i ON i.id=m.item_id WHERE m.reference_no=? GROUP BY i.id').bind(id).all()).results;
 if(movements.some(m=>Number(m.net)>0))fail('سند خروجی انبار دارد؛ ابتدا گردش وابسته باید اصلاح شود.',409);
 for(const item of movements)if(Number(item.net)<0)statements.push(...stockAdjustment(d1,user,item,-Number(item.net),before.work_date,id,'برگشت مصرف سند تولید تکراری','production_consume'));
 const consumed=(await d1.prepare('SELECT request_line_id,item_name,unit,production_order_id,cleanroom_request_id,SUM(quantity) AS qty FROM assembly_consumptions WHERE workflow_record_id=? GROUP BY request_line_id').bind(id).all()).results;
 for(const line of consumed)if(Number(line.qty)>0){
 const item=await d1.prepare('SELECT * FROM inventory_items WHERE id=?').bind('CRASM-'+line.request_line_id).first();
 if(!item)fail('موجودی رسمی مصرف پیدا نشد؛ تطبیق سند انبار لازم است.',409);
 if(!movements.some(m=>m.id===item.id&&Number(m.net)<0))statements.push(...stockAdjustment(d1,user,item,Number(line.qty),before.work_date,id,'برگشت مصرف سند تولید تکراری','production_consume'));
 statements.push(d1.prepare('INSERT INTO assembly_consumptions(id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),id,line.production_order_id,line.cleanroom_request_id,line.request_line_id,line.item_name,line.unit,-Number(line.qty),user.id,user.displayName));
 }
 if(await d1.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_ready_allocations'").first())statements.push(d1.prepare('DELETE FROM assembly_ready_allocations WHERE workflow_id=?').bind(id));
 statements.push(d1.prepare('DELETE FROM workflow_module_outputs WHERE workflow_record_id=?').bind(id));
 statements.push(d1.prepare("UPDATE workflow_records SET result='cancelled',total_count=0,accepted_count=0,repaired_count=0,scrap_count=0,rejected_count=0 WHERE id=?").bind(id),d1.prepare("UPDATE record_operation_details SET details_json=? WHERE record_id=?").bind(JSON.stringify(nextDetails),id));
 if(order?.status==='closed')statements.push(d1.prepare("UPDATE production_orders SET status='released' WHERE id=? AND completed_date='' AND closed_at='' AND target_count>(SELECT COALESCE(SUM(total_count),0) FROM workflow_records WHERE work_order_code=? AND form_type='production')").bind(order.id,before.work_order_code));
 await commit(statements,{id,duplicateOfId:keepId});return id;
}
