import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import {productionPeriod,productionMonthForDate,latinDigits,jalaliMonths} from './production-period.mjs';
import {reportDate} from './management-report-filters.mjs';

// Monthly-plan cohort KPIs. This does not describe QC release, packaging receipts,
// cleanroom documentary totals, or inventory. Those retain their own definitions.
export function parsePlanScope(params,now=new Date()){
 const allowed=new Set(['period','include_overdue','product_id','product_name']);
 for(const key of params.keys())if(!allowed.has(key)||params.getAll(key).length!==1)throw Error('پارامتر دامنه گزارش معتبر نیست.');
 const current=productionMonthForDate(reportDate(now.toISOString()));
 const raw=latinDigits(params.has('period')?params.get('period'):productionPeriod(current).key);
 if(!/^1[2-6]\d{2}\/(0[1-9]|1[0-2])$/.test(raw))throw Error('ماه گزارش باید به صورت 1405/08 باشد.');
 const [year,month]=raw.split('/').map(Number),period=productionPeriod(`${jalaliMonths[month-1]} ${year}`);
 const overdue=params.get('include_overdue')??'false';
 if(!['true','false','1','0'].includes(overdue))throw Error('گزینه برنامه‌های معوق معتبر نیست.');
 const product_id=params.get('product_id')??'';
 if(product_id.length>120||product_id!==product_id.trim()||[...product_id].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))throw Error('شناسه محصول معتبر نیست.');
 const product_name=params.get('product_name')??'';
 // eslint-disable-next-line no-control-regex -- the pattern deliberately matches control characters
 if(params.has('product_name')&&(!product_name.trim()||product_name.length>240||product_id||/[\x00-\x1f\x7f]/u.test(product_name)))throw Error('انتخاب محصول معتبر نیست.');
 return {period:period.key,include_overdue:overdue==='true'||overdue==='1',product_id,...(product_name?{product_name}:{}),
  start:period.start,end_exclusive:period.end,plan_status:'active',
  production_basis:'plan_id_lifetime_declared_accepted_plus_repaired',
  period_production_basis:'same_plan_cohort_declarations_by_work_date',
  product_basis:'explicit_plan_product_or_legacy_bom_lineage'};
}

function quantity(value){
 if(typeof value==='number')return Number.isSafeInteger(value)&&value>=0?value:null;
 if(typeof value!=='string')return null;
 const raw=value.trim();
 // Check the source lexeme before Number can round a fraction into an integer,
 // accept hex/exponents, or turn missing whitespace into an authoritative zero.
 if(!/^\+?\d+(?:\.\d+)?$/.test(raw))return null;
 const [integer,fraction='']=raw.replace(/^\+/,'').split('.');
 if(fraction&&/[^0]/.test(fraction))return null;
 const exact=BigInt(integer);
 return exact<=BigInt(Number.MAX_SAFE_INTEGER)?Number(exact):null;
}
function sourcePlanMonth(value){
 if(typeof value!=='string')throw Error('invalid_plan_month');
 const parts=latinDigits(value).trim().split(/\s+/);
 if(parts.length!==2||!jalaliMonths.includes(parts[0])||!/^1[2-6]\d{2}$/.test(parts[1]))throw Error('invalid_plan_month');
 return productionPeriod(parts.join(' ')).key;
}
const sum=(rows,key)=>rows.some(row=>row[key]===null)?null:rows.reduce((n,row)=>{const next=n+row[key];return Number.isSafeInteger(next)?next:NaN;},0);
const safeSum=(rows,key)=>{const n=sum(rows,key);return Number.isFinite(n)?n:null;};
function productionDate(value){
 const raw=latinDigits(value??'').trim();
 return /^\d{4}[/-]\d{1,2}[/-]\d{1,2}$/.test(raw)?reportDate(raw):'';
}
function planProduct(p,orders){
 const child_orders=orders.filter(o=>o.plan_id===p.id).map(o=>({order_id:o.id,bom_revision_id:o.bom_revision_id,product_id:o.product_id||null,bom_product_id:o.bom_product_id||null}));
 const childProducts=new Set(child_orders.map(o=>o.product_id).filter(Boolean)),reasons=[];
 const parent_product_id=p.parent_product_id||null,parent_bom_revision_id=p.bom_revision_id||'';
 if(parent_bom_revision_id&&!parent_product_id)reasons.push('invalid_parent_bom_product_id');
 if(child_orders.some(o=>!o.product_id))reasons.push('unresolved_child_bom_product_id');
 if(childProducts.size>1)reasons.push('conflicting_child_product_ids');
 let product_id=parent_product_id,product_resolution=parent_product_id?'plan_bom':'unresolved';
 if(p.explicit_product_id==null&&parent_product_id&&[...childProducts].some(id=>id!==parent_product_id))reasons.push('conflicting_plan_order_product_id');
 if(!parent_product_id&&child_orders.length&&!child_orders.some(o=>!o.product_id)&&childProducts.size===1){product_id=[...childProducts][0];product_resolution='child_order_bom';}
 const explicit_product_id=p.explicit_product_id??null,explicit_master_product_id=p.explicit_master_product_id||null;
 // NULL alone identifies historical plans. A dangling/blank explicit choice
 // must never fall back to a BOM, order, or coincidentally matching name.
 if(explicit_product_id!==null){
  if(!explicit_master_product_id)reasons.push('invalid_explicit_plan_product_id');
  if(parent_product_id&&parent_product_id!==explicit_master_product_id)reasons.push('conflicting_explicit_plan_bom_product_id');
  if([...childProducts].some(id=>id!==explicit_master_product_id))reasons.push('conflicting_explicit_plan_order_product_id');
  product_id=reasons.length?null:explicit_master_product_id;
  product_resolution=product_id?'explicit_plan_product':'unresolved';
 }
 if(!product_id)reasons.push('unresolved_bom_product_id');
 return {product_id,product_resolution,product_lineage:{explicit_product_id,explicit_master_product_id,parent_bom_revision_id,parent_product_id,parent_bom_product_id:p.parent_bom_product_id||null,child_orders,consistent:reasons.length===0},reasons};
}

export async function readPlanKpis(db,scope,now=new Date()){
 const as_of_date=reportDate(now.toISOString());
 // One SQLite statement: cohort and declaration snapshots cannot drift between
 // reads. No schema creation/repair, pagination, work-order-code/name joins.
 const snapshot=await db.prepare(`WITH plans AS (
  SELECT p.id,p.plan_code,p.plan_month,p.target_count,p.product_name,p.product_id AS explicit_product_id,e.id AS explicit_master_product_id,p.bom_revision_id,b.product_id AS parent_bom_product_id,m.id AS parent_product_id
  FROM production_plans p LEFT JOIN bom_revisions b ON b.id=p.bom_revision_id AND p.bom_revision_id<>''
  LEFT JOIN products e ON e.id=p.product_id
  LEFT JOIN products m ON m.id=b.product_id AND b.product_id<>'' WHERE p.status='active'
 ), orders AS (
  SELECT o.id,o.plan_id,o.bom_revision_id,b.product_id AS bom_product_id,m.id AS product_id
  FROM production_orders o JOIN plans p ON p.id=o.plan_id
  LEFT JOIN bom_revisions b ON b.id=o.bom_revision_id AND o.bom_revision_id<>''
  LEFT JOIN products m ON m.id=b.product_id AND b.product_id<>'' WHERE o.status<>'cancelled'
 ), declarations AS (
  SELECT w.id,w.plan_id,w.work_date,w.accepted_count,w.repaired_count,w.scrap_count
  FROM workflow_records w JOIN plans p ON p.id=w.plan_id
  WHERE w.form_type='production' AND w.result<>'cancelled'
 ) SELECT json_object('plans',json((SELECT json_group_array(json_object('id',id,'plan_code',plan_code,'plan_month',plan_month,'target_count',target_count,'product_name',product_name,'explicit_product_id',explicit_product_id,'explicit_master_product_id',explicit_master_product_id,'bom_revision_id',bom_revision_id,'parent_product_id',parent_product_id,'parent_bom_product_id',parent_bom_product_id)) FROM plans)),
 'orders',json((SELECT json_group_array(json_object('id',id,'plan_id',plan_id,'bom_revision_id',bom_revision_id,'product_id',product_id,'bom_product_id',bom_product_id)) FROM (SELECT * FROM orders ORDER BY id))),
 'declarations',json((SELECT json_group_array(json_object('id',id,'plan_id',plan_id,'work_date',work_date,'accepted_count',accepted_count,'repaired_count',repaired_count,'scrap_count',scrap_count)) FROM declarations))) AS snapshot`).bind().first();
 if(!snapshot||typeof snapshot.snapshot!=='string')throw Error('خواندن کامل منابع گزارش انجام نشد.');
 const data=JSON.parse(snapshot.snapshot);
 if(!Array.isArray(data.plans)||!Array.isArray(data.orders)||!Array.isArray(data.declarations))throw Error('منابع گزارش کامل نیست.');
 const issues=[],plans=[],productOptions=new Map();
 let unresolvedNamedMembership=false;
 for(const p of data.plans){
  if(scope.product_name&&p.product_name!==scope.product_name)continue;
  const product=planProduct(p,data.orders);
  let month;try{month=sourcePlanMonth(p.plan_month);}catch{if(!scope.product_id||!product.product_id||product.product_id===scope.product_id||product.reasons.length)issues.push({plan_id:p.id,reason:'invalid_plan_month'});continue;}
  if(month!==scope.period&&!(scope.include_overdue&&month<scope.period))continue;
  for(const reason of product.reasons)issues.push({plan_id:p.id,reason,product_id:product.product_id,product_resolution:product.product_resolution,product_lineage:product.product_lineage});
  if(scope.product_name&&(!product.product_id||!product.product_lineage.consistent)){
   unresolvedNamedMembership=true;
   continue;
  }
  if(product.product_id&&!productOptions.has(product.product_id))productOptions.set(product.product_id,{id:product.product_id,name:p.product_name||product.product_id});
  if(scope.product_id&&product.product_id!==scope.product_id)continue;
  const target=quantity(p.target_count),linked=data.declarations.filter(w=>w.plan_id===p.id),records=[];
  if(target===null)issues.push({plan_id:p.id,reason:'invalid_target_quantity'});
  for(const w of linked){
   const a=quantity(w.accepted_count),b=quantity(w.repaired_count),scrap=quantity(w.scrap_count),date=productionDate(w.work_date);
   const produced=a===null||b===null||!Number.isSafeInteger(a+b)?null:a+b;
   if(produced===null)issues.push({plan_id:p.id,record_id:w.id,reason:'invalid_declared_quantity'});
   if(scrap===null)issues.push({plan_id:p.id,record_id:w.id,reason:'invalid_scrap_quantity'});
   if(!date)issues.push({plan_id:p.id,record_id:w.id,reason:'invalid_declaration_date'});
   records.push({id:w.id,produced,scrap,today_produced:!date?null:date===as_of_date?produced:0,produced_in_period:!date?null:date>=scope.start&&date<scope.end_exclusive?produced:0});
  }
  plans.push({id:p.id,plan_code:p.plan_code,product_name:p.product_name||'',period:month,product_id:product.product_id,product_resolution:product.product_resolution,product_lineage:product.product_lineage,overdue:month<scope.period,
   target,produced:safeSum(records,'produced'),produced_in_period:safeSum(records,'produced_in_period'),scrap:safeSum(records,'scrap'),today_produced:safeSum(records,'today_produced'),declaration_ids:records.map(w=>w.id)});
 }
 const totals=(rows,unknown=false)=>{
  const sum=key=>unknown?null:safeSum(rows,key);
  return {plan_count:rows.length,target:sum('target'),produced:sum('produced'),produced_in_period:sum('produced_in_period'),scrap:sum('scrap'),today_produced:sum('today_produced')};
 };
 const membershipIssues=new Set(['unresolved_bom_product_id','unresolved_child_bom_product_id','conflicting_child_product_ids','conflicting_plan_order_product_id']);
 const ambiguous=Boolean(scope.product_name&&productOptions.size>1);
 if(ambiguous)issues.push({plan_id:'',reason:'ambiguous_workspace_product'});
 const cohort_complete=!ambiguous&&!unresolvedNamedMembership&&!issues.some(i=>i.reason==='invalid_plan_month'||(scope.product_id&&membershipIssues.has(i.reason)));
 const reportPlans=ambiguous?[]:plans;
 const unknown=Boolean(scope.product_name&&!cohort_complete&&!reportPlans.length);
 return {scope,as_of_date,complete:issues.length===0,cohort_complete,totals_basis:'known_selected_plans',...totals(reportPlans,unknown),overdue:totals(reportPlans.filter(p=>p.overdue),unknown),plans:reportPlans,product_options:[...productOptions.values()],issues,
  definitions:{target:'هدف کامل برنامه‌های فعال ماه منتخب؛ با گزینه معوقه، برنامه‌های فعال ماه‌های قبل نیز جدا مشخص می‌شوند.',
   produced:'جمع تعداد سالم و ترمیمی ثبت تولید غیرابطال‌شده متصل به شناسه همین برنامه‌ها در تمام تاریخ‌ها؛ خروج اعلامی، نه تأیید QC یا رسید انبار.',
   produced_in_period:'همان برنامه‌ها و همان تعریف تعداد، فقط ثبت‌های تاریخ تولید در ماه منتخب؛ مستقل از جمع کلین‌روم و روزهای بسته‌بندی.',
   scrap:'ضایعات ثبت تولید غیرابطال‌شده همین برنامه‌ها در تمام تاریخ‌ها؛ به تعداد خروج اعلامی افزوده نمی‌شود.',
   today_produced:'خروج اعلامی همین برنامه‌ها فقط در تاریخ امروز به وقت تهران؛ تاریخ مبنا در پاسخ گزارش آمده است.',
   product:'برنامه جدید: شناسه صریح محصول منتخب، مستقل از BOM؛ شناسه نامعتبر یا تعارض با BOM و دستور، هویت نامشخص دارد. برنامه تاریخی فاقد شناسه صریح: BOM معتبر خود برنامه؛ در نبود آن فقط دستورهای واقعی غیرابطال‌شده با BOM موجود، محصول یکتا و ارتباط کامل. BOMهای متفاوت همان محصول یک هویت‌اند. تعارض دستور با BOM معتبر برنامه تاریخی با مسئله صریح مشخص است و هویت تاریخی بازنویسی نمی‌شود؛ نام محصول مبنای تطبیق نیست.',
   overdue:'برنامه فعال با ماه برنامه پیش از ماه منتخب؛ به معنی تأخیر بر مبنای تاریخ سررسید نیست.',
   unknown:'مقدار یا تاریخ نامعتبر، نامشخص برمی‌گردد و با صفر جایگزین نمی‌شود.',
   completeness:'جمع‌ها فقط مربوط به برنامه‌های با عضویت مشخص هستند؛ cohort_complete=false یعنی عضویت برخی سوابق نامشخص و جمع ارائه‌شده جزئی است. complete=false وجود مسئله در هویت، تاریخ یا مقدار منبع را نشان می‌دهد.'}};
}

async function tableExists(db,name){
 const row=await db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?").bind(name).first();
 return Boolean(row&&row.ok);
}

function matchesProductScope(scope,row,selectedProduct){
 if(!scope.product_id)return true;
 if(row.product_id!=null&&row.product_id!=='')return row.product_id===scope.product_id;
 if(!row.product_name||row.product_name!==selectedProduct?.name)return false;
 return selectedProduct.name_count===1?true:null;
}

export const unavailablePeriodProduction=Object.freeze({
 produced:0,record_count:0,module_healthy:0,module_record_count:0,complete:false,
});

/** Independent/unlinked product statistics and module-stage healthy counts for the same month and product scope.
 *  These are not added to plan-linked produced totals. */
export async function readUnlinkedPeriodProduction(db,scope){
 if(!await tableExists(db,'workflow_records'))return unavailablePeriodProduction;
 if(scope.product_name&&!scope.product_id){
  if(!await tableExists(db,'products'))return unavailablePeriodProduction;
  const {results}=await db.prepare('SELECT id FROM products WHERE name=? LIMIT 2').bind(scope.product_name).all();
  if(results?.length!==1)return unavailablePeriodProduction;
  scope={...scope,product_id:results[0].id};
 }
 let selectedProduct;
 if(scope.product_id&&await tableExists(db,'products')){
  selectedProduct=await db.prepare(`SELECT p.name,(SELECT COUNT(*) FROM products same_name WHERE same_name.name=p.name) AS name_count
   FROM products p WHERE p.id=?`).bind(scope.product_id).first();
 }
 const columnRows=await db.prepare("SELECT name FROM pragma_table_info('workflow_records')").bind().all();
 const columns=new Set((columnRows.results||[]).map(row=>row.name));
 const hasName=columns.has('product_name');
 const hasDetails=await tableExists(db,'record_operation_details');
 const productionSql=`SELECT w.id,w.work_date,w.accepted_count,w.repaired_count,${hasName?'w.product_name':'NULL AS product_name'},${hasDetails?"(SELECT json_extract(d.details_json,'$.productId') FROM record_operation_details d WHERE d.record_id=w.id)":'NULL'} AS product_id
  FROM workflow_records w WHERE w.form_type='production' AND COALESCE(w.result,'')<>'cancelled' AND TRIM(COALESCE(w.plan_id,''))=''`;
 const production=await db.prepare(productionSql).bind().all();
 let produced=0,record_count=0,complete=true;
 const inScope=row=>{
  const product=matchesProductScope(scope,row,selectedProduct);
  if(product===false)return false;
  const date=productionDate(row.work_date);
  if(date&&(date<scope.start||date>=scope.end_exclusive))return false;
  if(!date||product===null){complete=false;return false;}
  return true;
 };
 for(const row of production.results||[]){
  if(!inScope(row))continue;
  const accepted=quantity(row.accepted_count),repaired=quantity(row.repaired_count);
  const count=accepted===null||repaired===null||!Number.isSafeInteger(accepted+repaired)?null:accepted+repaired;
  if(count===null){complete=false;continue;}
  produced+=count;record_count+=1;
 }
 let module_healthy=0,module_record_count=0;
 if(await tableExists(db,'module_records')){
  const modules=await db.prepare(`SELECT product_name AS product_name,work_date,healthy_count FROM module_records ${hasDetails?'WHERE '+activeModuleRecordSql('module_records.id'):''}`).bind().all();
  for(const row of modules.results||[]){
   if(!inScope(row))continue;
   const healthy=quantity(row.healthy_count);
   if(healthy===null){complete=false;continue;}
   module_healthy+=healthy;module_record_count+=1;
  }
 }
 return {produced,record_count,module_healthy,module_record_count,complete};
}
