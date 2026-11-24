import {resolveAccess,monthlyPlanScope} from '../../app/lib/access-policy.mjs';
import {factoryManagerScope} from '../../app/lib/jk4-access-names.mjs';
import {factoryManagerAccountId} from '../../app/lib/factory-hr-approval.mjs';
import {tehranPaymentsExportScope} from '../../app/lib/access-operations.mjs';

type FixtureActor={id:string;displayName:string;roleTitle:string;views:string[];scopes?:string[]};
// Explicit protected grants belong to the selected synthetic account only.
// Production's role boundary is still applied by the real access resolver.
export const managerSuiteRoles:Record<string,FixtureActor>={
  manager:{id:'SAMPLE-MANAGER',displayName:'مدیر نمونهٔ محلی',roleTitle:'ممیز جامع سامانه',views:['purchase','module','performance','qc-inspections','finance','reports','plan','material-needs','work-orders','nonconformities','progress','monthly-closing','chat'],scopes:[monthlyPlanScope,factoryManagerScope]},
  owner:{id:'usr-milad-zamani',displayName:'میلاد نمونهٔ محلی',roleTitle:'ممیز جامع سامانه',views:['purchase','reports','plan','warehouse','chat','tasks','leave','inventory-counts'],scopes:[monthlyPlanScope,'dashboard:tasks','warehouse:stock']},
  factoryTehran:{id:factoryManagerAccountId,displayName:'مدیر کارخانه نمونه',roleTitle:'مدیر کارخانه',views:[],scopes:[factoryManagerScope]},
  production:{id:'usr-yazdan',displayName:'سرپرست نمونهٔ محلی',roleTitle:'سرپرست تولید',views:['module','work-orders','forms','performance','injection-plan','cleanroom-requests','chat']},
  qc:{id:'LOCAL-QC',displayName:'QC نمونهٔ محلی',roleTitle:'سرپرست QC',views:['qc-inspections','transfer','nonconformities','chat']},
  warehouse:{id:'LOCAL-WH',displayName:'انبار نمونهٔ محلی',roleTitle:'مسئول انبار کلین‌روم',views:['warehouse','transfer','cleanroom-requests','chat']},
  purchase:{id:'usr-saghian',displayName:'خرید نمونهٔ محلی',roleTitle:'مسئول خرید',views:['purchase','chat']},
  receiver:{id:'usr-ghavamzadeh',displayName:'دریافت نمونهٔ محلی',roleTitle:'مسئول انبار',views:['purchase','warehouse','chat']},
  finance:{id:'LOCAL-FINANCE',displayName:'مالی نمونهٔ محلی',roleTitle:'مسئول مالی و پرسنل',views:['finance','payroll','chat']},
};
export function managerSuiteUser(actor:FixtureActor){
 const grants=[...actor.views,'dashboard',...(actor.scopes||[])].map(viewId=>({roleTitle:actor.roleTitle,viewId,canView:1,canRecord:1,canEdit:1,canApprove:1}));
 const permissions=resolveAccess(actor.roleTitle,grants);
 if(actor.id===factoryManagerAccountId){
  const scoped=permissions.find(row=>row.viewId===tehranPaymentsExportScope);
  if(scoped){scoped.canView=1;scoped.canExport=1;}
 }
 return {...actor,username:'local.fixture',email:'',mobile:'',avatarKey:'',mustChangePin:0,accessResolved:true,permissions};
}
