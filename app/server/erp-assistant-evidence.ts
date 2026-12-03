import type { ReportPresentation } from './erp-assistant-dialogue';
import {reportLabel} from '../lib/report-labels.mjs';
import {assistantAnswerStyle} from './erp-assistant-intent';

// Only the current, authorized reader outputs are used for numbers, dates and
// causes. The question selects a presentation, never a value to put in the answer.
type Cells = Record<string,unknown>;
type Evidence = { tool:string; data:unknown; presentation?:ReportPresentation; summary?:string };
const record=(v:unknown):Cells=>v && typeof v==='object' && !Array.isArray(v)?v as Cells:{};
const records=(v:unknown):Cells[]=>Array.isArray(v)?v.map(record):[];
const number=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:12});
const cell=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?number.format(v):typeof v==='string'?v.slice(0,320):'';
const join=(cells:unknown[])=>cells.map(cell).filter(Boolean).join(' · ');
const amount=(q:unknown,u:unknown)=>typeof q==='number'&&Number.isFinite(q)?[cell(q),cell(u)].filter(Boolean).join(' '):'مقدار نامشخص';
const missing='ردیف منطبقی در اطلاعات قابل مشاهدهٔ شما پیدا نشد.';
const stages:Record<string,string>={finished:'محصول نهایی',bulk:'فله',preproduction:'پیش‌تولید',raw:'خام',unclassified:'مرحلهٔ تفکیک‌نشده'};
const noCause='دلیل این وضعیت در دادهٔ خوانده‌شده مشخص نیست.';
type Style=ReturnType<typeof assistantAnswerStyle>;

// These fields are additive in the native ERP tables. Identifiers, rates,
// cumulative balances and differently dimensioned quantities must not be added.
const additiveKeys=new Set(['credit','debit','net','gross','deductions','worked','overtime','minutes','quantity','totalCount','acceptedCount','recordCount','repairedCount','healthyCount','scrapCount','rejectedCount']);
function reportSum(style:Style,columns:Cells[],rows:Cells[],complete:boolean) {
 if(!style.total)return [];
 const numeric=columns.filter(c=>c.type==='number'&&additiveKeys.has(String(c.key)));
 const matching=numeric.filter(c=>{
   const name=cell(c.label).replace(/\s*\(.*?\)/g,'').trim();
   return name&&style.metric.includes(name);
 });
 const metric=matching.length===1?matching[0]:!matching.length&&numeric.length===1?numeric[0]:undefined;
 if(!metric)return [];
 if(!complete)return ['برای جمع کلِ '+cell(metric.label)+' تمام ردیف‌ها لازم است.'];
 const hasUnits=columns.some(c=>c.key==='unit');
 if(metric.key==='quantity'&&!hasUnits)return [];
 const units=hasUnits?new Set(rows.map(row=>cell(row.unit))):new Set<string>();
 if(hasUnits&&(units.size!==1||units.has('')))return ['واحد ردیف‌ها یکسان یا مشخص نیست؛ جمع کل قابل تأیید نیست.'];
 let sum=0;
 for(const row of rows) {
   const value=row[String(metric.key)];
   if(value==null||value==='')return ['برای بعضی ردیف‌ها '+cell(metric.label)+' ثبت نشده؛ جمع کل نامشخص است.'];
   if(typeof value!=='number'||!Number.isSafeInteger(value)||!Number.isSafeInteger(sum+value))return [];
   sum+=value;
 }
 return ['مجموع '+cell(metric.label)+' در این گزارش '+cell(sum)+(hasUnits?' '+[...units][0]:'')+' است.'];
}

const rowIdentifiers = ['productName','itemName','workDate','formType','moduleName','warehouseName','requestNo','name','title'];
function projectedTable(plan:ReportPresentation, columns:Cells[], rows:Cells[], complete:boolean, count:string) {
 const heading=(c:Cells)=>cell(c.label);
 if(plan.operation==='countRows')return [count];
 if(plan.operation==='summary'){
   const shown=rows.slice(0,3);
   const fields=columns.filter(c=>rowIdentifiers.includes(String(c.key))||c.type==='number'||['status','unit'].includes(String(c.key)));
   const selected=fields.length?fields:columns;
   return [count,...shown.map(row=>selected.map(column=>{
     const raw=cell(row[String(column.key)]);
     const label=raw && (column.key==='status'||column.key==='formType') ? reportLabel(raw) : raw;
     return raw ? cell(column.label)+' '+(typeof label==='string'?label:raw) : '';
   }).filter(Boolean).join(' · ')).filter(Boolean),
   ...(!complete||rows.length>shown.length?['فقط چند ردیف نمونه نمایش داده شده است.']:[])];
 }
 const metric=columns.find(c=>c.type==='number' && (c.key===plan.column || c.label===plan.column));
 if(!metric)return ['کدام ستون عددی را می‌گویید؟ '+columns.filter(c=>c.type==='number').map(heading).join('، ')];
 const key=String(metric.key);
 const label=heading(metric);
 if(!complete)return ['برای محاسبهٔ '+label+'، همهٔ ردیف‌های منطبق لازم است. بازه یا فیلتر گزارش را محدودتر کنید.'];
 const hasUnits=columns.some(c=>c.key==='unit');
 const units=new Set(rows.map(r=>cell(r.unit)));
 const quantity=key==='quantity'||key==='onHand';
 if(quantity&&!hasUnits || hasUnits&&(units.size!==1||units.has('')))return ['واحد ردیف‌ها یکسان یا مشخص نیست؛ نتیجهٔ '+label+' قابل تأیید نیست.'];
 const values=rows.map(row=>row[key]);
 if(!values.every((v):v is number=>typeof v==='number'&&Number.isFinite(v)))return ['برای بعضی ردیف‌ها '+label+' ثبت نشده است.'];
 const unit=quantity?[...units][0]:'';
 if(plan.operation==='sum'){
   if(!additiveKeys.has(key))return ['جمع‌زدن ستون «'+label+'» برای این گزارش تعریف نشده است.'];
   let total=0;
   for(const v of values){
     if(!Number.isSafeInteger(v)||!Number.isSafeInteger(total+v))return ['جمع دقیق «'+label+'» برای این مقادیر قابل تأیید نیست.'];
     total+=v;
   }
   const stages=new Set(rows.map(r=>r.formType).filter(Boolean));
   return ['مجموع '+label+' در ردیف‌های گزارش '+amount(total,unit)+' است.', ...(stages.size>1?['این عدد ثبت‌های چند نوع عملیات را شامل می‌شود.']:[])];
 }
 const maximum=plan.operation==='maximum';
 const best=values.reduce((a,b)=>maximum?Math.max(a,b):Math.min(a,b));
 const tied=rows.filter(r=>r[key]===best);
 const descriptor=(r:Cells)=>rowIdentifiers.filter(k=>columns.some(c=>c.key===k)).map(k=>cell(r[k])).filter(Boolean).join(' · ');
 return [(maximum?'بیشترین ':'کمترین ')+label+' در یک ردیف '+amount(best,unit)+' است.',
   ...tied.slice(0,3).map(descriptor).filter(Boolean), ...(tied.length>3?['این مقدار در '+cell(tied.length)+' ردیف ثبت شده است.']:[])];
}

function linesFor(result:Evidence,style:Style):string[] {
 const d=record(result.data);
 const limit=style.details?80:style.concise?3:8;
 const cause=(found:boolean)=>style.reasons&&!found?[noCause]:[];
 const tail=(length:number,more=false)=>length>limit||more?['بخشی از ردیف‌های گزارش نمایش داده شده است.']:[];
 if(Array.isArray(d.columns)&&Array.isArray(d.rows)){
  const columns=records(d.columns).filter(c=>typeof c.key==='string'&&typeof c.label==='string');
  const rows=records(d.rows);
  const clipped=Boolean(d.truncated||d.more);
  if(!rows.length){
   const zero=result.presentation?.operation==='countRows' && !clipped && (d.count===undefined || d.count===0);
   return [cell(d.title),zero?'۰ ردیف':missing];
  }
  const exact=typeof d.count==='number'&&Number.isSafeInteger(d.count)&&d.count>=rows.length?d.count:clipped?undefined:rows.length;
  const count=exact===undefined?'حداقل '+cell(rows.length)+' ردیف در دادهٔ خوانده‌شده':cell(exact)+' ردیف';
  if(result.presentation){
   const lines=projectedTable(result.presentation,columns,rows,!clipped&&exact===rows.length,count);
   return [cell(d.title),...lines];
  }
  const reasons=columns.filter(c=>/reason|cause|علت|دلیل/i.test(String(c.key)+' '+String(c.label)));
  const sums=reportSum(style,columns,rows,!clipped&&exact===rows.length);
  if(sums.length&&!style.details&&!style.reasons)return [cell(d.title),...sums];
  return [join([d.title,count]),...sums,...rows.slice(0,limit).map(row=>columns.filter(c=>cell(row[String(c.key)])).map(c=>cell(c.label)+' '+cell(row[String(c.key)])).join(' · ')),
   ...tail(rows.length,clipped||(exact!==undefined&&exact>rows.length)),...cause(rows.slice(0,limit).some(row=>reasons.some(c=>cell(row[String(c.key)]))))];
 }
 switch(result.tool){
  case 'warehouse_stock_summary': {
   const s=record(d.subject),rows=records(d.rows),totals=records(d.totals);
   if(!rows.length)return [join([s.name,s.code]),missing];
   return [join([s.name,s.code]),...(d.sizes?[(String(d.sizes).includes('،')?'سایزهای مشترک ':'سایز ')+cell(d.sizes)]:[]),...totals.map(r=>[stages[String(r.stage)]||'جمع',amount(r.quantity,r.unit)].join(' ')),
    ...rows.slice(0,limit).map(r=>join([r.warehouseName??r.warehouseCode,r.itemName,amount(r.quantity,r.unit)])),...tail(rows.length),...cause(false)];
  }
  case 'erp_search': {
   const matches=records(d.matches);
   if(!matches.length)return [missing];
   return ['موارد منطبق در سامانه',...matches.slice(0,limit).map(r=>join([r.name,r.code,r.variant])),...tail(matches.length)];
  }
  case 'finished_goods_stock_snapshot': {
   const dates=[...new Set(records(d.productionDates).map(r=>join([r.productCode,r.date])))];
   const dateInfo=record(d.dateCounts);
   const dateLines=d.dateAccess==='allowed'?[
    ...dates.map(date=>'تاریخ تولید '+date),
    'تاریخ تولید '+cell(dateInfo.known)+' ردیف مشخص، '+cell(dateInfo.missing)+' ردیف ثبت‌نشده و '+cell(dateInfo.ambiguous)+' ردیف مبهم است.',
   ]:d.dateAccess==='denied'?['تاریخ تولید در دسترسی این حساب قابل مشاهده نیست.']:[];
   if(Array.isArray(d.products))return [cell(d.familyName),...records(d.products).slice(0,limit).map(p=>join([p.productName,p.productCode,
    p.stockState==='not_listed'?'ردیف موجودی پیدا نشد':p.stockState==='no_positive_stock'?'ماندهٔ مثبت ثبت نشده':records(p.totals).map(t=>amount(t.quantity,t.unit)).join('، ')])),...tail(d.products.length),...dateLines,...cause(false)];
   if(d.stockState==='not_listed')return [cell(d.productName),missing];
   return [join([d.productName,d.productCode]),...(d.stockState==='no_positive_stock'?['ماندهٔ مثبت ثبت نشده است.']:
    records(d.totals).map(t=>'موجودی ثبت‌شده '+amount(t.quantity,t.unit))),...dateLines,...cause(false)];
  }
  case 'warehouse_stock_overview':
   return d.state==='not_listed'?[missing]:[join([d.itemName??d.itemCode,d.warehouseName??d.warehouseCode,amount(d.onHand,d.unit)]),...cause(false)];
  case 'my_open_tasks':
   return ['وظایف باز شما '+cell(d.total)+' مورد، عقب‌افتاده '+cell(d.overdue)+' مورد.',
    ...records(d.tasks).slice(0,limit).map(t=>join([t.title??t.taskId,t.dueDate])),...tail(records(d.tasks).length,Boolean(d.hasMore)),...cause(false)];
  case 'my_pending_purchase_approvals':
  case 'open_purchase_requests': {
   const rows=records(d.requests);
   const title=result.tool==='open_purchase_requests'?'درخواست خرید باز':'درخواست خرید منتظر تصمیم شما';
   return rows.length?[(d.hasMore?'حداقل ':'')+cell(rows.length)+' '+title,...rows.slice(0,limit).map(r=>join([r.requestNo,r.status])),...tail(rows.length,Boolean(d.hasMore)),...cause(false)]:['درخواست بازی در این فهرست ثبت نشده است.'];
  }
  case 'monthly_production_shortages': {
   const rows=records(d.plans);if(!rows.length)return [missing];
   const shown=rows.slice(0,limit);
   return [...shown.map(p=>[join([p.planCode??p.batchCode,p.productName]),'کسری قطعی '+cell(p.shortageItems)+' قلم',
    'نامشخص '+cell(p.uncertainItems)+' قلم',...records(p.reasons).map(r=>cell(r.label))].filter(Boolean).join(' · ')),
    ...tail(rows.length,Boolean(d.truncated)),...(/چقدر|چه مقدار|چه تعداد از هر|cheghadr/i.test(style.metric)?['عدد کسری در این خلاصه تعداد اقلام است؛ مقدار کسری هر قلم در این داده مشخص نیست.']:[]),...cause(shown.some(p=>records(p.reasons).some(r=>cell(r.label))))];
  }
  case 'injection_weekly_holds': {
   const rows=records(d.held);
   return [join([d.weekStart,d.weekEnd]),'پیشنهاد ثبت‌شده '+cell(d.scheduledRows)+' ردیف، در انتظار تکمیل '+cell(d.totalHeld)+' ردیف.',
    ...rows.slice(0,limit).map(r=>join([r.partName,r.orderCode,r.reason])),...tail(rows.length,Boolean(d.truncated)),...cause(rows.slice(0,limit).some(r=>cell(r.reason)))];
  }
  default:return [];
 }
}
export function assistantEvidenceText(evidence:Evidence[],question='') {
 const reports=evidence.filter(result=>result.tool!=='erp_search');
 const style=assistantAnswerStyle(question);
 const selected=reports.length?reports:evidence.slice(-1);
 const sections=selected.map(result=>result.summary ?? linesFor(result,style).filter(Boolean).join('\n')).filter(Boolean);
 const text=sections.join('\n\n');
 if(text.length<=8500)return text;
 // Make room for each source in a multi-report answer and avoid cutting a cell mid-number.
 const budget=Math.floor(8300/sections.length);
 return sections.map(section=>section.length<=budget?section:section.slice(0,budget).split('\n').slice(0,-1).join('\n')+'\nادامهٔ ردیف‌ها در منبع گزارش قابل مشاهده است.').join('\n\n');
}
