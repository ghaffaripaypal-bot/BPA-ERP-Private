// Operations are independent grants. An unknown action never becomes approval.
export const operationFields={delete:'canDelete',export:'canExport',print:'canPrint'};
export const pettyCashLedgerExportScope='finance:petty-cash-ledger';
export const tehranPaymentsExportScope='finance:tehran-payments';
export const officialInvoicesExportScope='finance:official-invoices';
export const warehouseInventoryOutputScope='warehouse:inventory-output';
export const deleteScopes=new Set(['chat','bom','master-definitions','plan','module','forms','work-orders','injection-plan','cleanroom-requests','finance','payroll','leave','shift-definitions','qc-inspections','warehouse','warehouse:define','warehouse:access','warehouse:catalog','admin','admin:users','backup']);
export const outputScopes=new Set(['daily-reports','ppc','module','plan','work-orders','production-dossier','progress','injection-plan','qc-inspections','nonconformities','bom','master-definitions','material-needs','warehouse','inventory-counts','cleanroom-requests','packaging','sterile-dispatch','transfer','exit-permits','purchase','finance','forms','reports','monthly-closing','consumption-variance','lot-traceability','performance','payroll','leave','shift-definitions','system-alerts','admin','backup','warehouse:stock','warehouse:history','warehouse:catalog','packaging:batches','packaging:authenticity','admin:roles','admin:users']);
export function supportedOperation(scope,action){
 if(scope===warehouseInventoryOutputScope)return action==='export'||action==='print';
 return scope==='reports:flow'||scope===pettyCashLedgerExportScope||scope===tehranPaymentsExportScope||scope===officialInvoicesExportScope?action==='export':action==='delete'?deleteScopes.has(scope):['export','print'].includes(action)&&outputScopes.has(scope);
}
export const approvalDescriptions={
 purchase:'تأیید درخواست خرید؛ فقط مسئول مصوب این گردش، بدون انتقال مسئولیت با تغییر نقش.',
 'daily-reports':'بررسی گزارش و پاسخ مدیر؛ بدون امتیازدهی.',
 leave:'مرخصی مستقیم ثبت می‌شود و مرحلهٔ تأیید جداگانه ندارد.',
 'injection-plan':'تأیید برنامه یا ردیف قالب توسط مسئول مصوب تولید.',
 'qc-inspections':'ثبت نظر کیفیت اطلاعاتی است؛ تأیید، مجوز تغییر موجودی نیست.',
 backup:'بازیابی با نسخهٔ ایمنی و تأییدهای موجود؛ مجوز چاپ یا خروجی محسوب نمی‌شود.',
 'inventory-counts':'نهایی‌کردن سند شمارش طبق کنترل‌های موجود انبار.',
 'exit-permits':'امضای نهایی مدیریت برای صدور مجوز خروج کالا؛ مراحل انبار و نگهبانی مجوزهای مستقل دارند.',
};
export function approvalDescription(scope){return approvalDescriptions[scope]||'مجوز تصمیم نهایی همین بخش؛ کنترل مسئول گردش و محدودیت رکورد همچنان اعمال می‌شود.';}

// Each destructive action is mapped to its actual owning scope; no role-name bypass.
export const apiScopes={
 catalog:'bom','master-definitions':'master-definitions','exit-permit-types':'master-definitions','injection-weight-standards':'master-definitions',chat:'chat','cleanroom-material-requests':'cleanroom-requests',
 'injection-weekly-plans':'injection-plan','injection-changeovers':'injection-plan','module-records':'module','workflow-records':'forms','production-plans':'plan','production-supply':'work-orders',
 finance:'finance','tehran-payments':tehranPaymentsExportScope,'finance-counterparties':'finance','bank-reconciliation':'finance',payroll:'payroll','payroll-attendance':'payroll','personnel-summary':'payroll',
 'leave-entitlement':'leave','manual-attendance':'leave','qc-inspections':'qc-inspections','qc-product-reports':'qc-inspections','qc-trace-forms':'qc-inspections',
 warehouses:'warehouse','inventory-counts':'inventory-counts','inventory-adjustments':'inventory-counts','assembly-count-baseline':'inventory-counts','assembly-stock-addendum':'inventory-counts','warehouse-transfers':'transfer','injection-material-requests':'warehouse:injection',
 'purchase-requests':'purchase','purchase-catalog':'purchase','purchase-minimum':'purchase','purchase-cleanroom-custody':'purchase','exit-permits':'exit-permits',
 'packaging-batches':'packaging','physical-packaging':'packaging','ready-product-packaging':'packaging','sterile-dispatches':'sterile-dispatch',
 'flow-report':'reports:flow','audit-log':'reports','production-progress':'progress','production-kpis':'reports','tehran-monthly-cardex':'reports',
 'material-needs':'material-needs','consumption-variance':'consumption-variance','lot-traceability':'lot-traceability','monthly-closing':'monthly-closing',
 'daily-reports':'daily-reports','manager-daily-log':'admin:daily-log','production-orders':'work-orders','production-plan-shortages':'material-needs',
 'assembly-opening':'warehouse','component-processing':'forms','nonconformities':'nonconformities','quality-releases':'qc-inspections',
 users:'admin:users','admin/backups':'backup','admin/system-maintenance':'backup','admin/users':'admin:users','admin/roles':'admin:roles','admin/access':'admin',
};
const deleteActions=new Set(['delete','delete-line','delete-product','delete-revision','delete-message','delete-account','delete-transaction','delete-template','delete-template-item','archive-personnel','cancel-leave','cancel-duplicate','cancel-order','cancel-draft','cancel','archive-warehouse','remove-access','reset','cleanup','reset-test-data']);
const requestOperations=new WeakMap();
async function resolveRequestOperation(request){
 const url=new URL(request.url),path=decodeURIComponent(url.pathname).replace(/^\/api\//,'').replace(/\/$/,'');
 let scope=apiScopes[path];
 if(!scope)return url.searchParams.has('purpose')||url.searchParams.get('complete')==='1'||url.searchParams.has('export')||url.searchParams.has('print')?{scope:'invalid',action:'invalid'}:null;
 if(path==='warehouses'){
  const section=url.searchParams.get('section');
  if('warehouse:'+section===warehouseInventoryOutputScope)return {scope:'invalid',action:'invalid'};
  scope=url.searchParams.get('action')==='movement-history'||url.searchParams.has('catalogItemId')?'warehouse:history':section!==null?'warehouse:'+section:'warehouse:stock';
 }
 if(path==='admin/access')scope=url.searchParams.get('kind')==='user'?'admin:users':'admin:roles';
 const purpose=url.searchParams.get('purpose');
 if(purpose&&!['export','print'].includes(purpose))return {scope,action:'invalid'};
 if(request.method==='GET'){
  if(path==='admin/system-maintenance'&&url.searchParams.get('action')==='backup')return {scope,action:'export'};
  if(url.searchParams.has('deleteAccountId')||url.searchParams.has('cancelTransactionId'))return {scope,action:'delete'};
  if(url.searchParams.has('download')||(url.searchParams.get('complete')==='1'&&!purpose)||url.searchParams.has('export'))return {scope,action:'export'};
  if(purpose)return {scope,action:purpose};
  if(url.searchParams.has('print'))return {scope,action:'print'};
  return null;
 }
 if(!['POST','DELETE'].includes(request.method))return null;
 if(path==='admin/system-maintenance')return {scope,action:'delete'};
 if(request.method==='DELETE')return {scope,action:'delete'};
 // Read the cloned request only. The route retains its original body and validation.
 const body=await request.clone().json().catch(()=>null),action=String(body?.action||'').trim(),status=String(body?.status||'').trim(),revisionStatus=String(body?.revisionStatus||'').trim();
 if(['inventory-adjustments','assembly-count-baseline','assembly-stock-addendum'].includes(path)&&['preview','apply'].includes(action))return {scope,action:'approve'};
 if(path==='admin/users'&&body?.isActive===false)return {scope,action:'delete'};
 if(path==='payroll'&&action==='cancel-leave')scope='leave';
 if(path==='payroll'&&action==='save-shift')scope='shift-definitions';
 if(path==='warehouses')scope='warehouse';
 if(path==='warehouses'&&action==='archive-warehouse')scope='warehouse:define';
 if(path==='warehouses'&&action==='remove-access')scope='warehouse:access';
 if(path==='warehouses'&&action==='set-catalog-item-active')scope='warehouse:catalog';
 if(action==='set-advance-status'&&status==='cancelled')return {scope,action:'delete'};
 if(['set-active','set-template-active','set-catalog-item-active'].includes(action)&&(path==='warehouses'?body?.isActive!==true:!body?.isActive))return {scope,action:'delete'};
 if(['cancelled','archived'].includes(status)||revisionStatus==='archived')return {scope,action:'delete'};
 if(deleteActions.has(action)||(body?.isActive===false&&['save-category','save-shift','save-personnel','save'].includes(action)))return {scope,action:'delete'};
 if(path==='admin/backups'&&['export','stored'].includes(action))return {scope,action:'export'};
 return null;
}

export async function requestOperation(request){
 if(!requestOperations.has(request))requestOperations.set(request,resolveRequestOperation(request));
 return requestOperations.get(request);
}
export async function enforceRequestOperation(user,request,allows){
 const operation=await requestOperation(request);
 if(operation&&!await allows(user,operation.scope,operation.action))throw Object.assign(new Error('ROLE_PERMISSION_DENIED'),{code:'ACCESS_OPERATION_DENIED'});
}
