import {effectiveInjectionDeliverySql,effectiveInjectionStatusSql} from './injection-material-settlement.mjs';
import {injectionStatsEditWindow} from './injection-stats-edit-window.mjs';
export {injectionStatsEditWindow} from './injection-stats-edit-window.mjs';
import {isInjectionExecutor} from './injection-workflow-policy.mjs';
import {ProductionRevisionError,revisionStatements,stockAdjustment,qualityReleaseRevisionGuard} from './production-revisions.mjs';
import {actualDateError} from './factory-integrity.mjs';
import {injectionPlanDate} from './injection-plan-input.mjs';
import {latinDigits} from './production-period.mjs';
import {injectionOperationDetails} from './injection-daily-details.mjs';
import {injectionOutputRevisionStatements} from './injection-output-stock.mjs';
import {injectionMaterialRevisionStatements} from './injection-material-fifo.mjs';

const fail=(message,status=400)=>{throw new ProductionRevisionError(message,status);};

const fence=(d1,condition,args=[])=>d1.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE json('PRODUCTION_REVISION_CONFLICT') END`).bind(...args);
const decimal=(value,label)=>{const text=latinDigits(value??'').trim().replace('٫','.');const n=Number(text);if(!/^\d+(?:\.\d+)?$/.test(text)||!Number.isFinite(n)||n<0||n>1e9)fail(`${label} باید عدد معتبر و نامنفی باشد.`);return n;};
const count=(value,label)=>{const n=decimal(value,label);if(!Number.isSafeInteger(n))fail(`${label} باید عدد صحیح باشد.`);return n;};
export async function editInjectionStats(d1,user,input,commit) {
 const before=await d1.prepare("SELECT * FROM workflow_records WHERE id=? AND form_type='injection'").bind(String(input.id||'')).first();
 if(!before)fail('آمار تزریق پیدا نشد.',404);
 if(!isInjectionExecutor(user)||before.created_by_user_id!==user.id)fail('فقط عارف‌نیا می‌تواند آمار تزریقی را که خودش ثبت کرده اصلاح کند.',403);
 if(!injectionStatsEditWindow(user,before).allowed)fail('مهلت ویرایش این آمار تمام شده است؛ اصلاح فقط تا ۲۴ ساعت از ثبت اولیه ممکن است.',403);
 const after={...before};
 for(const [field,key,label] of [['total_count','totalCount','تعداد کل'],['accepted_count','acceptedCount','تعداد سالم'],['scrap_count','scrapCount','ضایعات']])after[field]=count(input[key]??before[field],label);
 if(after.total_count<=0||after.accepted_count+after.scrap_count!==after.total_count)fail('جمع سالم و ضایعات باید با تعداد کل برابر باشد.');
 after.cycle_seconds=decimal(input.cycleSeconds??before.cycle_seconds,'زمان سیکل');
 after.work_date=injectionPlanDate(input.workDate??before.work_date);const dateError=actualDateError(after.work_date);if(dateError)fail(dateError);
 for(const [field,key] of [['start_time','startTime'],['end_time','endTime']])after[field]=latinDigits(input[key]??before[field]).trim();
 if(after.start_time||after.end_time){if(![after.start_time,after.end_time].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||after.start_time===after.end_time)fail('ساعت شروع و پایان باید معتبر و متفاوت باشد.');}
 after.notes=String(input.notes??before.notes).trim();if(after.notes.length>5000)fail('توضیحات بیشتر از حد مجاز است.');
 // Identity stays attached to the original production and material documents.
 for(const [key,field] of [['productName','product_name'],['machineCode','machine_code'],['moldCode','mold_code'],['injectionMaterialRequestId','injection_material_request_id']])if(input[key]!==undefined&&String(input[key])!==String(before[field]))fail('قطعه، دستگاه، قالب و درخواست مواد در اصلاح آمار تغییر نمی‌کنند.');
 const storedDetails=await d1.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').bind(before.id).first();
 const nextDetails=injectionOperationDetails(input,storedDetails?.details_json,{colorName:before.color_name,startTime:after.start_time,endTime:after.end_time,counts:{totalCount:after.total_count,acceptedCount:after.accepted_count,scrapCount:after.scrap_count}});
 const previousInjection=JSON.parse(storedDetails?.details_json||'{}').injection;
 if(previousInjection?.returnDeclarationVersion===1&&String(previousInjection.returnedMaterialKg)!==String(nextDetails.injection.returnedMaterialKg)){
  fail('مقدار اعلام برگشت به سند انبار متصل است و در ویرایش آمار تغییر نمی‌کند.',409);
 }
 after.material_kg=nextDetails.injection.consumption?nextDetails.injection.consumption.materialKg:decimal(input.materialKg??before.material_kg,'مصرف ماده');if(after.material_kg<=0)fail('مصرف ماده باید بیشتر از صفر باشد.');
 after.color_name=nextDetails.injection.colorName;
 const releases=(await d1.prepare("SELECT * FROM quality_releases WHERE source_record_id=? AND source_type IN ('injection','injection_scrap') ORDER BY id").bind(before.id).all()).results;
 const structural=after.accepted_count!==before.accepted_count||after.scrap_count!==before.scrap_count;
 const invalidatedInspectionIds=structural?(await d1.prepare("SELECT id FROM qc_inspections WHERE source_release_id IN (SELECT id FROM quality_releases WHERE source_record_id=? AND source_type IN ('injection','injection_scrap'))").bind(before.id).all()).results.map(r=>r.id):[];
 const delta=after.material_kg-Number(before.material_kg);
 const allocation=Math.abs(delta)>1e-9?await injectionMaterialRevisionStatements(d1,before.injection_material_request_id,Number(before.material_kg),after.material_kg,before.id,Number(input.expectedRevision)+1,user):null;
 if(allocation)after.material_lot=allocation.allocations.length===1?allocation.pool.find(row=>row.id===allocation.allocations[0].requestId)?.materialLot||'':'';
 const statements=revisionStatements(d1,user,'workflow',{...before,invalidatedInspectionIds,releases,operationDetails:storedDetails?.details_json||'{}'},{...after,operationDetails:JSON.stringify(nextDetails)},input);
 statements.push(...await injectionOutputRevisionStatements(d1,user,before,after));
 statements.push(d1.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'production',?) ON CONFLICT(record_id) DO UPDATE SET details_json=excluded.details_json").bind(before.id,JSON.stringify(nextDetails)));
 statements.push(fence(d1,"EXISTS(SELECT 1 FROM workflow_records WHERE id=? AND form_type='injection' AND created_by_user_id=? AND created_at=? AND julianday('now')>=julianday(created_at) AND julianday('now')<julianday(created_at)+1)",[before.id,user.id,before.created_at]));
 if(Math.abs(delta)>1e-9){
  if(allocation){statements.push(...allocation.statements);}else{
  const effectiveKg=effectiveInjectionDeliverySql('r'),effectiveStatus=effectiveInjectionStatusSql('r');
  const material=await d1.prepare(`SELECT r.*,${effectiveKg} AS effectiveKg,${effectiveStatus} AS effectiveStatus FROM injection_material_requests r WHERE r.id=?`).bind(before.injection_material_request_id).first();
  if(!material||!['delivered','in_use','consumed'].includes(material.effectiveStatus))fail('درخواست مواد مرتبط قابل اصلاح نیست؛ ابتدا سند تحویل بررسی شود.',409);
  const consumed=Number(material.consumed_kg)+delta;if(consumed< -1e-8||consumed>Number(material.effectiveKg)+1e-8)fail('مصرف اصلاح‌شده از ماندهٔ مواد تحویل‌شده بیشتر است.',409);
  statements.push(fence(d1,`EXISTS(SELECT 1 FROM injection_material_requests r WHERE r.id=? AND r.consumed_kg=? AND (${effectiveKg})=? AND (${effectiveStatus})=?)`,
   [material.id,material.consumed_kg,material.effectiveKg,material.effectiveStatus]),
   d1.prepare(`UPDATE injection_material_requests SET consumed_kg=ROUND(MAX(0,consumed_kg+?),9),status=CASE WHEN consumed_kg+?>=(${effectiveInjectionDeliverySql('injection_material_requests')}) THEN 'consumed' WHEN consumed_kg+?>0 THEN 'in_use' ELSE 'delivered' END WHERE id=?`).bind(delta,delta,delta,material.id));
  }
 }
 statements.push(fence(d1,"(SELECT COUNT(*) FROM quality_releases WHERE source_record_id=? AND source_type IN ('injection','injection_scrap'))=?",[before.id,releases.length]));
 for(const release of releases){
  statements.push(qualityReleaseRevisionGuard(d1,release,structural));
  const quantity=release.source_type==='injection'?after.accepted_count:after.scrap_count;
  if(release.status==='received'&&after.work_date!==before.work_date){const receipt=await d1.prepare('SELECT MIN(movement_date) AS date FROM inventory_movements WHERE reference_no=? AND quantity>0').bind(release.release_no).first();if(!receipt?.date||after.work_date>receipt.date)fail('تاریخ تولید اصلاح‌شده نمی‌تواند پس از تاریخ دریافت انبار باشد.',409);}
  if(!structural)continue;
  if(release.status==='received'){
   const movements=(await d1.prepare('SELECT i.*,SUM(m.quantity) AS net FROM inventory_movements m JOIN inventory_items i ON i.id=m.item_id WHERE m.reference_no=? GROUP BY i.id').bind(release.release_no).all()).results;
   if(!movements.some(m=>Number(m.net)>0))fail('گردش دریافت این بچ پیدا نشد؛ پیش از اصلاح آمار، سند انبار تطبیق داده شود.',409);
   for(const item of movements)if(Number(item.net)>0){if(Number(item.current_qty)<Number(item.net)-1e-8)fail('خروجی این آمار قبلاً مصرف یا خارج شده است؛ ابتدا سند پایین‌دستی اصلاح شود.',409);statements.push(...stockAdjustment(d1,user,item,-Number(item.net),after.work_date,release.release_no,'برگشت دریافت بچ برای اصلاح آمار تزریق'));}
  }
  statements.push(d1.prepare(`UPDATE quality_releases SET quantity=?,status=?${Object.hasOwn(release,'qc_status')?',qc_status=?':''},qc_by_user_id='',qc_by_name='',qc_comment='',qc_at='',received_by_user_id='',received_by_name='',received_at='' WHERE id=?`).bind(quantity,quantity>0?'pending_qc':'voided',...(Object.hasOwn(release,'qc_status')?[quantity>0?'pending_qc':'']:[]),release.id));
 }
 if(structural){
  let identity={};try{identity=JSON.parse((await d1.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').bind(before.id).first())?.details_json||'{}');}catch{ /* best-effort: failure is intentionally ignored */ }
  const good=releases.find(r=>r.source_type==='injection'),scrap=releases.find(r=>r.source_type==='injection_scrap');
  const itemName=identity.outputItemName||good?.item_name||(scrap?.item_name.endsWith(' - ضایعات')?scrap.item_name.slice(0,-' - ضایعات'.length):'');
  const lot=identity.outputLotNumber??good?.lot_number??scrap?.lot_number;
  for(const [type,quantity,code] of [['injection',after.accepted_count,'WH-CLEAN'],['injection_scrap',after.scrap_count,'WH-MILL']]){
   if(quantity<=0||releases.some(r=>r.source_type===type))continue;
   if(!itemName||typeof lot!=='string'||(!lot&&!Object.hasOwn(identity,'outputLotNumber')))fail('هویت قطعه یا لات خروج قبلی روشن نیست؛ برای اصلاح تعداد، تطبیق سند لازم است.',409);
   const warehouse=await d1.prepare('SELECT id FROM warehouses WHERE code=? AND is_active=1').bind(code).first();if(!warehouse)fail('انبار مقصد فعال برای بچ اصلاح‌شده پیدا نشد.',409);
   statements.push(d1.prepare("INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,'عدد',?,?,?,?)").bind('QRL-'+crypto.randomUUID(),'QC-'+crypto.randomUUID(),type,before.id,warehouse.id,type==='injection'?itemName:itemName+' - ضایعات',quantity,lot,user.id,user.displayName));
  }
 }
 statements.push(d1.prepare('UPDATE workflow_records SET total_count=?,accepted_count=?,scrap_count=?,material_kg=?,material_lot=?,cycle_seconds=?,work_date=?,start_time=?,end_time=?,notes=?,color_name=? WHERE id=?').bind(after.total_count,after.accepted_count,after.scrap_count,after.material_kg,after.material_lot,after.cycle_seconds,after.work_date,after.start_time,after.end_time,after.notes,after.color_name,before.id));
 await commit(statements,{id:before.id});return before.id;
}
