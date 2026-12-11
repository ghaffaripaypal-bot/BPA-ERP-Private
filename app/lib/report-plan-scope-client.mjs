import {parsePlanScope} from './report-plan-scope.mjs';
import {canReadMonthlyPlan} from './monthly-plan-policy.mjs';
import {roleAllowsView} from './role-policy.mjs';
import {isFactoryManager} from './system-access.mjs';

export const partialPeriodProductionMessage='آمار این ماه ناقص است. جمع‌ها فقط ثبت‌های قابل انتساب به ماه و محصول انتخابی با تعداد معتبر را پوشش می‌دهند.';

export function canReadScopedKpis(user){return canReadMonthlyPlan(user)&&roleAllowsView(user?.roleTitle,'plan')&&(isFactoryManager(user)||user?.id==='usr-milad-zamani'||/برنامه.?ریزی|سرپرست تولید|کمک.?سرپرست تولید|تزریق|QC|بسته.?بندی/.test(user?.roleTitle||''));}
export function scopeFromLocation(search){const all=new URLSearchParams(search),params=new URLSearchParams();for(const key of ['period','include_overdue','product_id','product_name'])for(const value of all.getAll(key))params.append(key,value);return parsePlanScope(params);}
export const scopeQuery=scope=>new URLSearchParams({period:scope.period,include_overdue:String(scope.include_overdue),product_id:scope.product_id||'',...(scope.product_name?{product_name:scope.product_name}:{})}).toString();
export const scopeMatches=(a,b)=>!!a&&!!b&&a.period===b.period&&a.include_overdue===b.include_overdue&&a.product_id===b.product_id&&(a.product_name||'')===(b.product_name||'');
export function validScopedKpiResponse(report,scope){
 const count=v=>Number.isSafeInteger(v)&&v>=0,quantity=v=>v===null||count(v);
 if(!report||!scopeMatches(scope,report.scope)||!count(report.plan_count)||!Array.isArray(report.plans)||report.plans.length!==report.plan_count||!Array.isArray(report.issues)||!Array.isArray(report.product_options)||typeof report.complete!=='boolean'||typeof report.cohort_complete!=='boolean'||!report.definitions||typeof report.as_of_date!=='string'||!count(report.overdue?.plan_count))return false;
 if(!['target','produced','produced_in_period'].every(k=>quantity(report[k])))return false;
 if(scope.product_name){
  const identities=new Set();
  for(const plan of report.plans){
   if(plan?.product_name!==scope.product_name||typeof plan.product_id!=='string'||!plan.product_id||plan.product_lineage?.consistent!==true)return false;
   identities.add(plan.product_id);
  }
  if(identities.size>1||(!report.plans.length&&!report.cohort_complete&&['target','produced','produced_in_period'].some(key=>report[key]!==null)))return false;
 }
 const ids=new Set();return report.plans.every(p=>{if(!p||typeof p.id!=='string'||!p.id||ids.has(p.id)||!['target','produced','produced_in_period','scrap','today_produced'].every(k=>quantity(p[k])))return false;ids.add(p.id);return true;});
}
export function scopeLocation(view,scope){return '?'+new URLSearchParams({view,...(view==='reports'?{report:'production'}:{}),...Object.fromEntries(new URLSearchParams(scopeQuery(scope)))});}
export const scopeCaption=report=>`ماه ${report.scope.period}؛ ${report.scope.product_name|| (report.scope.product_id?'شناسه محصول '+report.scope.product_id:'همه محصولات')}؛ ${report.scope.include_overdue?'شامل برنامه‌های فعال ماه‌های قبل':'فقط برنامه‌های فعال همین ماه'}؛ ${report.plan_count} برنامه؛ ${report.overdue.plan_count} معوقه${report.cohort_complete?'':'؛ جمع جزئی، عضویت برخی سوابق نامشخص'}`;
export const scopeRemaining=(target,produced,complete=true)=>complete&&target!==null&&produced!==null?Math.max(0,target-produced):null;
export const scopeAchievement=(target,produced,complete=true)=>complete&&target!==null&&target>0&&produced!==null?Math.round(produced/target*1000)/10:null;
export function scopeProgress(target,produced,complete=true){
 const percent=scopeAchievement(target,produced,complete);
 if(percent===null)return null;
 return {percent,visualPercent:Math.min(100,Math.max(0,percent)),surplusPercent:Math.max(0,Math.round((percent-100)*10)/10),exactPercent:Number((produced/target*100).toPrecision(15))};
}
export const productResolutionLabel=value=>({explicit_plan_product:'محصول منتخب برنامه',plan_bom:'BOM خود برنامه',child_order_bom:'BOM دستور اجرایی مرتبط',unresolved:'هویت محصول نامشخص'}[value]||'منبع هویت مشخص نشده');
export const scopeIssueLabels=Object.freeze({ambiguous_workspace_product:'این نام به چند محصول متفاوت تعلق دارد. برای مشاهدهٔ گزارش، در گزارش مستقل یک شناسهٔ محصول انتخاب کنید.',invalid_plan_month:'ماه برنامه معتبر نیست؛ عضویت آن در دامنه نامشخص است.',unresolved_bom_product_id:'ارتباط شناسه محصول برنامه مشخص نیست.',invalid_parent_bom_product_id:'ارتباط BOM خود برنامه با محصول موجود معتبر نیست؛ سابقه بازنویسی نشده است.',unresolved_child_bom_product_id:'ارتباط BOM یا محصول یکی از دستورهای واقعی ناقص است؛ از ارتباط ناقص محصول حدس زده نمی‌شود.',conflicting_child_product_ids:'دستورهای واقعی این برنامه به بیش از یک شناسه محصول متصل‌اند؛ محصول واحد تعیین نشد.',conflicting_plan_order_product_id:'محصول دستور با BOM معتبر برنامه متفاوت است؛ هویت برنامه حفظ شده و تعارض باید بررسی شود.',invalid_target_quantity:'هدف برنامه معتبر نیست.',invalid_declared_quantity:'تعداد اعلام تولید معتبر نیست.',invalid_scrap_quantity:'تعداد ضایعات معتبر نیست.',invalid_declaration_date:'تاریخ اعلام تولید معتبر نیست.'});
const explicitProductIssueLabels={invalid_explicit_plan_product_id:'شناسه صریح محصول برنامه نامعتبر است؛ هویت محصول نامشخص است.',conflicting_explicit_plan_bom_product_id:'محصول منتخب با BOM برنامه تعارض دارد؛ هویت محصول نامشخص است.',conflicting_explicit_plan_order_product_id:'محصول منتخب با دستور اجرایی تعارض دارد؛ هویت محصول نامشخص است.'};
export const scopeIssueLabel=reason=>explicitProductIssueLabels[reason]||scopeIssueLabels[reason]||'مسئله در منبع گزارش';
const planCodeOrder=new Intl.Collator('fa',{numeric:true,sensitivity:'base'});
export const defaultScopePlans=plans=>[...plans].sort((a,b)=>String(b.period).localeCompare(String(a.period))||planCodeOrder.compare(a.plan_code||a.id,b.plan_code||b.id)||String(a.id).localeCompare(String(b.id)));
export function scopeSheets(report){
 const plans=defaultScopePlans(report.plans);
 const lineage=new Map(plans.map(p=>[p.id,{id:p.id,product_id:p.product_id,product_resolution:p.product_resolution,product_lineage:p.product_lineage}]));
 for(const issue of report.issues)if(issue.product_lineage&&!lineage.has(issue.plan_id))lineage.set(issue.plan_id,{id:issue.plan_id,product_id:issue.product_id??null,product_resolution:issue.product_resolution||'unresolved',product_lineage:issue.product_lineage});
 return [
  {name:'برنامه و تولید',rows:[['شناسه برنامه','برنامه','محصول','ماه','معوقه','هدف','خروج اعلامی تجمعی','تولید در ماه','مانده','تحقق٪','تولید امروز','ضایعات تجمعی'],...plans.map(p=>[p.id,p.plan_code,p.product_name,p.period,p.overdue?'معوقه':'',p.target??'نامشخص',p.produced??'نامشخص',p.produced_in_period??'نامشخص',scopeRemaining(p.target,p.produced)??'نامشخص',scopeAchievement(p.target,p.produced)??'نامشخص',p.today_produced??'نامشخص',p.scrap??'نامشخص'])]},
  {name:'دامنه و تعریف',rows:[['عنوان','مقدار'],['دامنه مؤثر',scopeCaption(report)],['period',report.scope.period],['include_overdue',String(report.scope.include_overdue)],['product_id',report.scope.product_id],['plan_count',report.plan_count],['هدف',report.target??'نامشخص'],['خروج تجمعی',report.produced??'نامشخص'],['تولید ماه',report.produced_in_period??'نامشخص'],['تاریخ امروز',report.as_of_date||'نامشخص'],['کامل بودن داده',report.issues.length===0?'کامل':'دارای مسئله'],['کامل بودن عضویت',report.cohort_complete?'کامل':'جزئی'],['مبنای جمع',report.totals_basis],...Object.entries(report.definitions)]},
  {name:'مسائل منبع',rows:[['شناسه برنامه','شناسه ثبت','شرح مسئله','کد فنی'],...report.issues.map(i=>[i.plan_id,i.record_id||'',scopeIssueLabel(i.reason),i.reason])]},
  {name:'ردیابی هویت محصول',rows:[['شناسه برنامه','مبنای هویت','شناسه محصول منتخب','BOM خود برنامه','محصول BOM برنامه','شناسه دستور واقعی','BOM دستور','محصول BOM دستور','سازگاری ارتباط'],...[...lineage.values()].flatMap(p=>{const source=p.product_lineage,children=source?.child_orders?.length?source.child_orders:[null];return children.map(o=>[p.id,productResolutionLabel(p.product_resolution),p.product_id||'نامشخص',source?.parent_bom_revision_id||'',source?.parent_product_id||'',o?.order_id||'',o?.bom_revision_id||'',o?.product_id||'',source?.consistent===true?'سازگار':'دارای مسئله']);})]},
 ];
}
