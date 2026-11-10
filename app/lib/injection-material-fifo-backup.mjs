const names=['injection_material_allocations','injection_material_requests','workflow_records'];
const equal=(a,b)=>JSON.stringify(Object.keys(a).sort().map(k=>[k,a[k]]))===JSON.stringify(Object.keys(b).sort().map(k=>[k,b[k]]));

export async function prepareInjectionMaterialBackup(db,target,current,allowed,invalid){
 const selected=names.filter(name=>allowed.includes(name));
 if(!selected.length)return target;
 let live=current?.data?.injection_material_allocations;
 if(!Array.isArray(live)){
  const exists=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_material_allocations'").first();
  if(!exists)return target; // Schema predates the allocation ledger.
  live=(await db.prepare('SELECT * FROM injection_material_allocations').all()).results;
 }
 if(!names.every(name=>allowed.includes(name)))invalid('بازیابی تخصیص مواد تزریق باید همراه آمار و درخواست‌های مواد باشد.');
 if(!Object.hasOwn(target?.data||{},'injection_material_allocations')){
  if(live.length||!Array.isArray(target?.tables))invalid('پشتیبان دفتر تخصیص مواد را ندارد و سابقه قابل حذف نیست.');
  target={...target,tables:[...target.tables,'injection_material_allocations'],data:{...target.data,injection_material_allocations:[]}};
 }
 const rows=target.data.injection_material_allocations;
 const requests=target.data.injection_material_requests,workflows=target.data.workflow_records;
 if(!Array.isArray(rows)||!Array.isArray(requests)||!Array.isArray(workflows))invalid('دفتر تخصیص مواد یا اسناد مرتبط معتبر نیست.');
 for(const row of live)if(!rows.some(candidate=>candidate.id===row.id&&equal(row,candidate)))invalid('سابقه تخصیص مواد قابل حذف یا بازنویسی نیست.');
 const requestMap=new Map(requests.map(row=>[row.id,row])),workflowMap=new Map(workflows.map(row=>[row.id,row]));
 const ids=new Set(),perWorkflow=new Map(),perRequest=new Map(),perPair=new Map();
 for(const row of rows){
  const request=requestMap.get(row.request_id),workflow=workflowMap.get(row.workflow_record_id),delta=Number(row.quantity_delta_kg);
  if(!row.id||ids.has(row.id)||!request||!workflow||workflow.form_type!=='injection'||!Number.isFinite(delta)||delta===0||!Number.isSafeInteger(row.revision_no)||row.revision_no<0||!row.created_by_user_id||!row.created_by_name||row.material_item_id!==request.material_item_id||row.material_lot!==request.material_lot)invalid('دفتر تخصیص مواد با آمار یا سند تحویل سازگار نیست.');
  ids.add(row.id);perWorkflow.set(row.workflow_record_id,(perWorkflow.get(row.workflow_record_id)||0)+delta);
  perRequest.set(row.request_id,(perRequest.get(row.request_id)||0)+delta);
  const pair=`${row.workflow_record_id}\u0000${row.request_id}`;perPair.set(pair,(perPair.get(pair)||0)+delta);
 }
 for(const value of perPair.values())if(value< -1e-8)invalid('تخصیص منفی برای یک تحویل معتبر نیست.');
 for(const [id,total] of perWorkflow)if(Math.abs(total-Number(workflowMap.get(id).material_kg))>1e-8)invalid('جمع تخصیص مواد با مصرف آمار یکسان نیست.');
 for(const [id,total] of perRequest)if(total< -1e-8||total>Number(requestMap.get(id).consumed_kg)+1e-8)invalid('جمع تخصیص از مصرف سند تحویل بیشتر است.');
 return target;
}
