import {officialInvoicesExportScope,operationFields,pettyCashLedgerExportScope,tehranPaymentsExportScope,supportedOperation,warehouseInventoryOutputScope} from './access-operations.mjs';
import {roleAllowsView} from './role-policy.mjs';
import {factoryManagerAccountId} from './factory-hr-approval.mjs';
import {factoryManagerRole} from './jk4-access-names.mjs';
import {dailyReportReceiveAllScope,dailyReportReceiveAllLabel,warehouseManageSettingsScope,warehouseManageSettingsLabel,warehouseExistingNetworkReadScope,warehouseExistingNetworkReadLabel,warehousePackingLegacyMovementScope,warehousePackingLegacyMovementLabel,warehousePackingAccessAdminScope,warehousePackingAccessAdminLabel,warehouseCatalogIdentityEditScope,warehouseCatalogIdentityEditLabel,warehouseHistoricalOperationsScope,warehouseHistoricalOperationsLabel} from './jk4-access-names.mjs';
import {legacyLeaveManagerId,systemOwnerScope,factoryManagerScope,cleanroomCustodyScope,materialsCustodyScope,assemblyCustodyScope,dailyReportCopyAuthorScope,dailyReportCopyRecipientScope,leaveManageAllScope,leaveWorkforceScope,leaveRegistrationWorkforceScope,leaveDirectTeamScope,assemblyWashScope,bomOwnerScope,systemOwnerLabel,cleanroomCustodyLabel,materialsCustodyLabel,assemblyCustodyLabel,dailyReportCopyAuthorLabel,dailyReportCopyRecipientLabel,leaveManageAllLabel,leaveWorkforceLabel,leaveRegistrationWorkforceLabel,leaveDirectTeamLabel,assemblyWashLabel,bomOwnerLabel} from './jk4-access-names.mjs';

export const accessFields = ['canView','canRecord','canEdit','canApprove','canDelete','canExport','canPrint'];
export const mainAccessViews = ['dashboard','daily-reports','chat','ppc','module','plan','work-orders','production-dossier','progress','injection-plan','qc-inspections','nonconformities','bom','master-definitions','material-needs','warehouse','inventory-counts','cleanroom-requests','packaging','sterile-dispatch','transfer','exit-permits','purchase','finance','forms','reports','monthly-closing','consumption-variance','lot-traceability','performance','payroll','leave','shift-definitions','system-alerts','admin','backup'];
export const extraAccessViews = [factoryManagerScope,'org-chart'];
export const accessSections = {
 warehouse: [['stock','موجودی انبار'],['inventory-output','اکسل و PDF موجودی در دستیار'],['in','ورود به انبار'],['out','خروج و تحویل'],['return','برگشت به انبار'],['injection','درخواست مواد تزریق'],['history','گردش و سوابق'],['suggestions','پیشنهادهای تولید و QC'],['catalog','کالاها و لیبل‌ها'],['define','تعریف انبارها'],['import','ورود اولیه اکسل'],['access','دسترسی انبارها'],['custody-cleanroom',cleanroomCustodyLabel],['custody-materials',materialsCustodyLabel],['custody-assembly',assemblyCustodyLabel],['manage-settings',warehouseManageSettingsLabel],['existing-network-read',warehouseExistingNetworkReadLabel],['packing-legacy-movement',warehousePackingLegacyMovementLabel],['packing-access-admin',warehousePackingAccessAdminLabel],['catalog-identity-legacy-edit',warehouseCatalogIdentityEditLabel],['historical-operations',warehouseHistoricalOperationsLabel]],
 packaging: [['batches','ثبت بسته‌بندی محصول نهایی'],['authenticity','درخواست و چاپ برچسب اصالت'],['physical-custody','مسئولیت دریافت بسته‌بندی']],
 purchase: [['decision','تصمیم درخواست خرید'],['buy','انجام خرید'],['receive','دریافت خرید']],
 'exit-permits': [['warehouse','تأیید انبار و ثبت برگشت مجوز خروج'],['security','تأیید نگهبانی و خروج در درب'],['management','امضای نهایی مدیریت مجوز خروج']],
 finance: [['petty-cash-ledger','خروجی دفتر تنخواه خود کاربر'],['tehran-payments','خروجی اکسل پرداخت تهران']],
 plan: [['monthly','برنامهٔ ماهانه مادر']],
 'injection-plan': [['manual','ثبت برنامهٔ تزریق'],['shortage','پیش‌نویس کسری تزریق'],['review','تأیید برنامهٔ تزریق'],['review-shortage','تأیید برنامهٔ متصل به کسری'],['manage-others','مدیریت برنامهٔ دیگران'],['execute','اجرای برنامهٔ تزریق']],
 reports: [['flow','تطبیق کل جریان']],
 admin: [['roles','نقش‌ها و مجوزها'],['users','کاربران و استثنای دسترسی'],['daily-log','سوابق روزانهٔ مدیر'],['system-owner',systemOwnerLabel]],
 'daily-reports': [['copy-author',dailyReportCopyAuthorLabel],['copy-recipient',dailyReportCopyRecipientLabel],['receive-all',dailyReportReceiveAllLabel]],
 leave: [['manage-all',leaveManageAllLabel],['workforce',leaveWorkforceLabel],['registration-workforce',leaveRegistrationWorkforceLabel],['direct-team',leaveDirectTeamLabel]],
 module: [['assembly-wash',assemblyWashLabel]],
 bom: [['owner',bomOwnerLabel]],
 dashboard: [['tasks','وظایف و پروژه‌ها']]
};
export const flowReportScope='reports:flow';
export const monthlyPlanScope='plan:monthly';
export const managerDailyLogScope='admin:daily-log';
export const purchaseStageScopes={decision:'purchase:decision',buy:'purchase:buy',receive:'purchase:receive'};
const purchaseWorkflowScopes=new Set(Object.values(purchaseStageScopes));
export const exitPermitStageScopes={warehouse:'exit-permits:warehouse',security:'exit-permits:security',management:'exit-permits:management'};
const exitPermitWorkflowScopes=new Set(Object.values(exitPermitStageScopes));
/* Retired hardcoded account map. Purchase stages come only from role or user grants. */
export const legacyPurchaseStages=_user=>[];
export function purchaseStageAssigned(user,stage){
 const row=user?.permissions?.find(row=>row.viewId===purchaseStageScopes[stage]);
 return row?Boolean(row.canView):!user?.accessResolved&&legacyPurchaseStages(user).includes(stage);
}
const injectionWorkflowScopes=new Set(accessSections['injection-plan'].map(([section])=>'injection-plan:'+section));
const roleOnlyAccessScopes=new Set([warehouseManageSettingsScope,warehouseExistingNetworkReadScope,warehousePackingLegacyMovementScope,warehousePackingAccessAdminScope,warehouseCatalogIdentityEditScope,warehouseHistoricalOperationsScope,pettyCashLedgerExportScope]);
export const isRoleOnlyAccessScope=id=>roleOnlyAccessScopes.has(id);
// A personal denial can narrow this role grant, but a personal grant cannot create it.
const jk4ExplicitScopes=new Set([...roleOnlyAccessScopes,systemOwnerScope,factoryManagerScope,cleanroomCustodyScope,materialsCustodyScope,assemblyCustodyScope,dailyReportCopyAuthorScope,dailyReportCopyRecipientScope,dailyReportReceiveAllScope,leaveManageAllScope,leaveWorkforceScope,leaveRegistrationWorkforceScope,leaveDirectTeamScope,assemblyWashScope,bomOwnerScope,'packaging:physical-custody']);
export const isProtectedAccessScope=id=>id===warehouseInventoryOutputScope||id===tehranPaymentsExportScope||id===flowReportScope||id===managerDailyLogScope||id===monthlyPlanScope||purchaseWorkflowScopes.has(id)||exitPermitWorkflowScopes.has(id)||injectionWorkflowScopes.has(id)||jk4ExplicitScopes.has(id);
export const accessScopeIds = [...mainAccessViews,...extraAccessViews,...Object.entries(accessSections).flatMap(([parent,rows])=>rows.map(([id])=>parent+':'+id))];
export const emptyAccess = {canView:0,canRecord:0,canEdit:0,canApprove:0,canDelete:0,canExport:0,canPrint:0};
export function accessParent(id) {return String(id).split(':')[0];}
export function isFactoryManagerTehranAccount(user) {
 return user.id===factoryManagerAccountId&&user.roleTitle===factoryManagerRole;
}
// Material requests are also used by the injection daily form. Preserve that
// existing path without granting inventory movement or warehouse administration.
function scopeBase(rows,id,requestedStock) {
 const root=rows.find(r=>r.viewId===accessParent(id));
 if(id===warehouseInventoryOutputScope){
   const stock=requestedStock??rows.find(r=>r.viewId==='warehouse:stock')??root;
   const visible=Boolean(root?.canView&&stock?.canView);
   return {...emptyAccess,canView:visible,canExport:visible,canPrint:visible};
 }
 if(id===flowReportScope||id===pettyCashLedgerExportScope||id===tehranPaymentsExportScope)return {...emptyAccess,canView:root?.canView,canExport:root?.canView};
 if(id!=='warehouse:injection')return root;
 const forms=rows.find(r=>r.viewId==='forms');
 return {...root,canView:Number(Boolean(root?.canView||forms?.canView)),canRecord:Number(Boolean((root?.canView&&root?.canRecord)||(forms?.canView&&forms?.canRecord)))};
}
export function scopeFields(id) {
 if(id==='org-chart')return ['canView','canEdit'];
 if(id===warehouseInventoryOutputScope)return ['canView','canExport','canPrint'];
 if(id===pettyCashLedgerExportScope||id===tehranPaymentsExportScope)return ['canView','canExport'];
 if(id===monthlyPlanScope)return ['canView','canRecord','canEdit','canApprove'];
 if(id===warehouseManageSettingsScope)return ['canView','canRecord','canEdit'];
 if(id===warehouseHistoricalOperationsScope)return ['canView','canRecord','canEdit','canApprove'];
 if(id===warehousePackingLegacyMovementScope)return ['canView','canRecord'];
 if(id===warehousePackingAccessAdminScope||id===warehouseCatalogIdentityEditScope)return ['canView','canEdit'];
 if(id===managerDailyLogScope||purchaseWorkflowScopes.has(id)||exitPermitWorkflowScopes.has(id)||injectionWorkflowScopes.has(id)||jk4ExplicitScopes.has(id))return id===cleanroomCustodyScope||id===materialsCustodyScope||id===assemblyCustodyScope||id==='packaging:physical-custody'||id===assemblyWashScope?['canView','canRecord']:['canView'];
 const supported={
 'dashboard':['canView'],'chat':['canView','canRecord','canEdit'],'daily-reports':['canView','canRecord','canApprove'],
 'leave':['canView','canRecord','canEdit','canApprove'],'shift-definitions':['canView','canRecord','canEdit'],
 'admin':['canView','canEdit'],'backup':['canView','canRecord','canApprove'],
 'system-alerts':['canView'],'reports':['canView'],[flowReportScope]:['canView'],'performance':['canView'],'material-needs':['canView'],'lot-traceability':['canView'],'consumption-variance':['canView'],
 'warehouse:stock':['canView','canEdit'],'warehouse:in':['canView','canRecord'],'warehouse:out':['canView','canRecord'],'warehouse:return':['canView','canRecord'],
 'warehouse:history':['canView','canEdit'],'warehouse:suggestions':['canView'],'warehouse:catalog':['canView','canRecord','canEdit'],
 'warehouse:define':['canView','canRecord','canEdit'],'warehouse:import':['canView','canRecord'],'warehouse:access':['canView','canEdit'],
 'packaging:batches':['canView','canRecord'],'packaging:authenticity':['canView'],'packaging:physical-custody':['canView','canRecord'],'admin:roles':['canView','canEdit'],'admin:users':['canView','canEdit']};
 return [...(supported[id]||accessFields.slice(0,4)),...Object.entries(operationFields).filter(([action])=>supportedOperation(id,action)).map(([,field])=>field)];
}
export function permissionAllows(user,id,action='view') {
 // A navigation shortcut, with exactly the existing material-request scope.
 if(id==='injection-materials')id='warehouse:injection';
 if(id===officialInvoicesExportScope){
  // This report may be exported by existing finance exporters and by Rostami's
  // active commercial account while it retains view access to finance.
  return action==='export' && Boolean(permissionAllows(user,'finance','export') ||
    (user.accessResolved && user.id==='usr-0a582200-0' && user.roleTitle==='مسئول بازرگانی' && permissionAllows(user,'finance')));
 }
 if(!accessScopeIds.includes(id))return false;
 const parent=accessParent(id);
 if(!roleAllowsView(user.roleTitle,parent))return false;
 const rows=user.permissions||[];
 const root=scopeBase(rows,id);
 const row=rows.find(r=>r.viewId===id)||(isProtectedAccessScope(id)?emptyAccess:root);
 const field={view:'canView',record:'canRecord',edit:'canEdit',approve:'canApprove',...operationFields}[action];
 if(!field||((id==='org-chart'||isProtectedAccessScope(id))&&!scopeFields(id).includes(field))||(operationFields[action]&&!supportedOperation(id,action)))return false;
 // The authenticated resolver sets this child grant without opening general finance.
 if(id===tehranPaymentsExportScope&&user.accessResolved&&isFactoryManagerTehranAccount(user))return Boolean(row?.canView&&row?.canExport);
 return Boolean(root?.canView && row?.canView && root?.[field] && row?.[field]);
}
// An absent subsection inherits its parent; an absent main view stays closed.
// Explicit user overrides are applied last, then intersected with the parent.
export function resolveAccess(roleTitle,base,overrides=[],userId='') {
 const source=new Map(base.map(r=>[r.viewId,r]));
 for(const row of overrides)if(!isRoleOnlyAccessScope(row.viewId)||!row.canView)source.set(row.viewId,row);
 // Without an explicit chart grant, retain the original HR authorization.
 // An inherited baseline may be re-resolved after a user changes leave or payroll.
 const chart=source.get('org-chart');
 if(!chart||(chart.inheritedOrgChart&&!overrides.some(row=>row.viewId==='org-chart'))){
   const payroll=source.get('payroll');
   const edit=Boolean(payroll?.canView&&payroll.canEdit)||legacyLeaveManagerId(userId);
   source.set('org-chart',{viewId:'org-chart',canView:Number(edit||Boolean(source.get('leave')?.canView)),canEdit:Number(edit),inheritedOrgChart:true});
 }
 const roots=[...mainAccessViews,...extraAccessViews].map(viewId=>({roleTitle,viewId,...emptyAccess,...source.get(viewId)}));
 return [...roots,...accessScopeIds.filter(id=>id.includes(':')).map(viewId=>{
   const root=scopeBase(roots,viewId,viewId===warehouseInventoryOutputScope?source.get('warehouse:stock'):undefined);
   const explicitOnly=isProtectedAccessScope(viewId);
   const allowedFields=explicitOnly?scopeFields(viewId):accessFields;
   const requested=source.get(viewId)||(explicitOnly?emptyAccess:root);
   return {roleTitle,viewId,...Object.fromEntries(accessFields.map(field=>[field,Number(Boolean(root?.canView && root?.[field] && requested?.canView && requested?.[field] && allowedFields.includes(field)))]))};
 })].map(row=>{
   if(!roleAllowsView(roleTitle,accessParent(row.viewId)))return {...row,...emptyAccess};
   return {...row,...Object.fromEntries(Object.values(operationFields).filter(field=>!scopeFields(row.viewId).includes(field)).map(field=>[field,0]))};
 });
}

export function inventoryOutputScopeFor(user,action){
 return permissionAllows(user,warehouseInventoryOutputScope,action)?warehouseInventoryOutputScope:'warehouse:stock';
}
export function validateAccessRows(rows) {
 if(!Array.isArray(rows)||rows.length>accessScopeIds.length)throw new Error('فهرست دسترسی معتبر نیست.');
 const seen=new Set();
 return rows.map(row=>{
   if(!row||!accessScopeIds.includes(row.viewId)||seen.has(row.viewId))throw new Error('بخش تکراری یا نامعتبر در فهرست دسترسی است.');
   seen.add(row.viewId);
   if(accessFields.some(f=>![0,1,true,false].includes(row[f]??(Object.values(operationFields).includes(f)?0:undefined))))throw new Error('مقدار مجوز باید فعال یا غیرفعال باشد.');
  const restrictedFields=(row.viewId==='org-chart'||isProtectedAccessScope(row.viewId))?accessFields:Object.values(operationFields);
  if(restrictedFields.some(field=>row[field]&&!scopeFields(row.viewId).includes(field)))throw new Error('این عملیات در بخش انتخابی وجود ندارد.');
   const next={viewId:row.viewId,...Object.fromEntries(accessFields.map(f=>[f,Number(Boolean(row[f]))]))};
   if(!next.canView)Object.assign(next,emptyAccess);
   if(row.viewId==='dashboard')next.canView=1;
   return next;
 });
}

// The database-backed review assignment is resolved on the server. Keep it out
// of the initial client bundle used for navigation permissions.
export async function injectionSubstitutePermissions(db,userId,permissions) {
 const policy=await import('./injection-workflow-policy.mjs');
 return policy.injectionSubstitutePermissions(db,userId,permissions);
}
