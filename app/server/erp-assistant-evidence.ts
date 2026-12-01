// The model selects authorized readers. Only values returned by those readers can
// appear in a factual answer. Never promote free model prose or a user's query to evidence.
type Cells = Record<string,unknown>;
type Evidence = { tool:string; data:unknown };
const record=(v:unknown):Cells=>v && typeof v==='object' && !Array.isArray(v)?v as Cells:{};
const records=(v:unknown):Cells[]=>Array.isArray(v)?v.map(record):[];
const number=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:6});
const cell=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?number.format(v):typeof v==='string'?v.slice(0,320):'';
const join=(cells:unknown[])=>cells.map(cell).filter(Boolean).join(' · ');
const amount=(q:unknown,u:unknown)=>typeof q==='number'&&Number.isFinite(q)?[cell(q),cell(u)].filter(Boolean).join(' '):'مقدار نامشخص';
const missing='ردیف منطبقی در اطلاعات قابل مشاهدهٔ شما پیدا نشد.';
const stages:Record<string,string>={finished:'محصول نهایی',bulk:'فله',preproduction:'پیش‌تولید',raw:'خام',unclassified:'مرحلهٔ تفکیک‌نشده'};

function linesFor(result:Evidence):string[] {
 const d=record(result.data);
 if(Array.isArray(d.columns)&&Array.isArray(d.rows)){
  const columns=records(d.columns).filter(c=>typeof c.key==='string'&&typeof c.label==='string');
  if(!d.rows.length)return [missing];
  return [cell(d.title),...records(d.rows).slice(0,6).map(row=>columns.filter(c=>cell(row[String(c.key)])).map(c=>cell(c.label)+' '+cell(row[String(c.key)])).join(' · ')),
   ...(d.rows.length>6||d.truncated||d.more?['بخشی از ردیف‌های گزارش نمایش داده شده است.']:[])];
 }
 switch(result.tool){
  case 'warehouse_stock_summary': {
   const s=record(d.subject),rows=records(d.rows),totals=records(d.totals);
   if(!rows.length)return [join([s.name,s.code]),missing];
   return [join([s.name,s.code]),...(d.sizes?[(String(d.sizes).includes('،')?'سایزهای مشترک ':'سایز ')+cell(d.sizes)]:[]),...totals.map(r=>[stages[String(r.stage)]||'جمع',amount(r.quantity,r.unit)].join(' ')),
    ...rows.slice(0,6).map(r=>join([r.warehouseName??r.warehouseCode,r.itemName,amount(r.quantity,r.unit)])),
    ...(rows.length>6?['جزئیات بیشتر در گزارش انبار موجود است.']:[])];
  }
  case 'erp_search': {
   const matches=records(d.matches);
   if(!matches.length)return [missing];
   return ['موارد منطبق در سامانه',...matches.slice(0,5).map(r=>join([r.name,r.code,r.variant]))];
  }
  case 'finished_goods_stock_snapshot': {
   if(Array.isArray(d.products))return [cell(d.familyName),...records(d.products).slice(0,10).map(p=>join([p.productName,p.productCode,
    p.stockState==='not_listed'?'ردیف موجودی پیدا نشد':p.stockState==='no_positive_stock'?'ماندهٔ مثبت ثبت نشده':amount(p.total,p.unit)]))];
   if(d.stockState==='not_listed')return [cell(d.productName),missing];
   return [join([d.productName,d.productCode]),...(d.stockState==='no_positive_stock'?['ماندهٔ مثبت ثبت نشده است.']:
    records(d.totals).map(t=>amount(t.quantity,t.unit)))];
  }
  case 'warehouse_stock_overview':
   return d.state==='not_listed'?[missing]:[join([d.itemName??d.itemCode,d.warehouseName??d.warehouseCode,amount(d.onHand,d.unit)])];
  case 'my_open_tasks':
   return ['وظایف باز شما '+cell(d.total)+' مورد، عقب‌افتاده '+cell(d.overdue)+' مورد.',
    ...records(d.tasks).slice(0,5).map(t=>join([t.title??t.taskId,t.dueDate]))];
  case 'my_pending_purchase_approvals':
  case 'open_purchase_requests': {
   const rows=records(d.requests);
   return rows.length?rows.slice(0,8).map(r=>join([r.requestNo,r.status])):['درخواست بازی در این فهرست ثبت نشده است.'];
  }
  case 'monthly_production_shortages': {
   const rows=records(d.plans);if(!rows.length)return [missing];
   return rows.slice(0,8).map(p=>[join([p.planCode??p.batchCode,p.productName]),'کسری قطعی '+cell(p.shortageItems)+' قلم',
    'نامشخص '+cell(p.uncertainItems)+' قلم',...records(p.reasons).slice(0,2).map(r=>cell(r.label))].join(' · '));
  }
  case 'injection_weekly_holds':
   return [join([d.weekStart,d.weekEnd]),'پیشنهاد ثبت‌شده '+cell(d.scheduledRows)+' ردیف، در انتظار تکمیل '+cell(d.totalHeld)+' ردیف.',
    ...records(d.held).slice(0,6).map(r=>join([r.partName,r.orderCode,r.reason]))];
  default:return [];
 }
}
export function assistantEvidenceText(evidence:Evidence[]) {
 const reports=evidence.filter(result=>result.tool!=='erp_search');
 const selected=reports.length?reports:evidence.slice(-1);
 return [...new Set(selected.flatMap(linesFor).filter(Boolean))].join('\n').slice(0,8500);
}
