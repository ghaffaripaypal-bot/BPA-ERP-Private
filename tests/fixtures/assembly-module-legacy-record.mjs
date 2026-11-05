import {beginOperation} from '../../app/lib/operation-guard.mjs';
import {encodeModuleDetails} from '../../app/lib/module-context.mjs';
import {validateModuleOperation} from '../../app/lib/production-activity.mjs';
import {optionalConsumptionStatements,readConsumption} from '../../app/lib/production-optional-consumption.mjs';

/** Explicit pre-module-receipt fixture, not a replacement for today's create API.
 * Historical optional consumption and its idempotency claim share one batch.
 * Tests exercise replay and edits through the current route after this setup.
 */
export async function seedLegacyModule({db,user,payload,key=crypto.randomUUID()}){
 if(payload.recordMode!=='statistics_only')throw Error('Legacy fixture requires explicit statistics_only mode');
 const id='LEGACY-MOD-'+crypto.randomUUID(),activityType=payload.activityType||'production';
 const wasteRows=payload.wasteRows||[],returns=payload.previousModuleReturnDetails||[];
 const details=validateModuleOperation(payload,{moduleName:payload.moduleName,activityName:payload.activityName||'',totalCount:payload.totalCount,healthyCount:payload.healthyCount,repairPendingCount:payload.repairPendingCount||0},{productName:payload.productName});
 const minutes=time=>{const [h,m]=time.split(':').map(Number);return h*60+m;};
 const record={id,work_date:payload.workDate,operator_user_id:payload.operatorPersonnelId||payload.operatorUserId||'',operator_name:payload.operatorName,shift:payload.shift||'1',module_name:payload.moduleName,product_name:payload.productName,activity_type:activityType,activity_name:payload.activityName||'',work_order:payload.workOrder||'',total_count:payload.totalCount,healthy_count:payload.healthyCount,repaired_count:payload.repairedCount||0,repair_pending_count:payload.repairPendingCount||0,washing_count:payload.washingCount||0,returned_count:payload.returnedCount||0,scrap_count:wasteRows.reduce((n,w)=>n+w.count,0),start_time:payload.startTime,end_time:payload.endTime,actual_minutes:minutes(payload.endTime)-minutes(payload.startTime)-(payload.downtimeMinutes||0),downtime_minutes:payload.downtimeMinutes||0,downtime_reason:payload.downtimeReason||'',scrap_details:encodeModuleDetails(returns,wasteRows),performance_min_per_hour:payload.performanceMinPerHour||0,performance_max_per_hour:payload.performanceMaxPerHour||0,performance_state:'not_applicable',notes:payload.notes||'',record_mode:'statistics_only'};
 const request=new Request('http://fixture.invalid/legacy-module',{method:'POST',headers:{'Idempotency-Key':key}});
 const operation=await beginOperation(db,request,user.id,'module:create',payload);
 const respond=async(recordId,status)=>{const saved=await db.prepare('SELECT * FROM module_records WHERE id=?').bind(recordId).first();return Response.json({record:{...saved,consumption:await readConsumption(db,recordId)}},{status});};
 return operation.run(async()=>{
  const statements=payload.inventoryPolicy==='if_available'?await optionalConsumptionStatements(db,user,{recordId:id,sourceType:'module',productName:payload.productName,moduleName:payload.moduleName,activityType,totalCount:payload.totalCount,healthyCount:payload.healthyCount,workDate:payload.workDate,wasteRows}):[];
  await operation.commit([
   db.prepare(`INSERT INTO module_records (${Object.keys(record).join(',')}) VALUES (${Object.keys(record).map(()=>'?').join(',')})`).bind(...Object.values(record)),
   db.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'module',?)").bind(id,JSON.stringify(details)),
   ...statements,
  ],{id});
  return respond(id,201);
 },result=>respond(result.id,200));
}
