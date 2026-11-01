import {chartNumber} from './report-chart.mjs';
import {inReportRange,reportDate} from './management-report-filters.mjs';
const number=value=>Number.isFinite(Number(value))?Number(value):0;
export function cleanroomProductionLot(row){
 try{const value=JSON.parse(row.operationDetails||'{}')?.lotNumber;return typeof value==='string'?value:'';}catch{return '';}
}
export function cleanroomProductionQuantity(row){const accepted=chartNumber(row.acceptedCount),repaired=chartNumber(row.repairedCount);return accepted===null||repaired===null?null:accepted+repaired;}
// Counts match the production declaration contract: healthy + repaired = total.
// These are declared production quantities, not QC release or warehouse receipts.
export function cleanroomProductionReport(input,{from='',to='',product=''}={}){
 const records=input.filter(row=>row.formType==='production'&&row.result!=='cancelled'&&inReportRange(row.workDate,from,to)&&(!product||row.productName===product))
  .slice().sort((a,b)=>reportDate(b.workDate).localeCompare(reportDate(a.workDate))||String(b.createdAt||'').localeCompare(String(a.createdAt||''))||String(b.id).localeCompare(String(a.id)));
 const grouped=new Map(),days=new Set();
 for(const row of records){
  const name=row.productName||'نامشخص',date=reportDate(row.workDate);
  const group=grouped.get(name)||{productName:name,quantity:0,days:new Set()};
  const quantity=cleanroomProductionQuantity(row);
  group.quantity=group.quantity===null||quantity===null?null:group.quantity+quantity;
  if(date){group.days.add(date);days.add(date);}
  grouped.set(name,group);
 }
 const groups=[...grouped.values()].map(({days,...group})=>({...group,packagingDays:days.size})).sort((a,b)=>a.productName.localeCompare(b.productName,'fa'));
 return {records,groups,quantity:groups.some(row=>row.quantity===null)?null:groups.reduce((sum,row)=>sum+row.quantity,0),packagingDays:days.size};
}
export function cleanroomReportSheets(report,{from='',to='',product=''}={}){
 return [
  {name:'جمع تولید هر محصول',rows:[['محصول','تعداد تولید','تعداد روزهای بسته‌بندی'],...report.groups.map(r=>[r.productName,r.quantity??'نامشخص',r.packagingDays])]},
  {name:'ریز ثبت‌های تولید',rows:[['تاریخ تولید','محصول','تعداد تولید','شماره لات','دستور تولید','شناسه ثبت','تعداد ویرایش','توضیحات'],...report.records.map(r=>[reportDate(r.workDate),r.productName||'نامشخص',cleanroomProductionQuantity(r)??'نامشخص',cleanroomProductionLot(r),r.workOrderCode||'',r.id,number(r.revision),r.notes||''])]},
  {name:'دامنه گزارش',rows:[['عنوان','مقدار'],['گزارش','محصولات تولیدشده کلین‌روم'],['شروع بازه',from||'همه'],['پایان بازه',to||'همه'],['محصول',product||'همه محصولات'],['مبنای تاریخ','تاریخ تولید ثبت‌شده؛ نه تاریخ برنامه یا ورود انبار'],['مبنای تعداد','تعداد اعلام تولید؛ ثبت‌های ابطال‌شده کنار گذاشته شده‌اند.'],['روزهای بسته‌بندی','تاریخ‌های متفاوت ثبت تولید؛ چند ثبت یک محصول در یک روز، یک روز است. روز کلی بازه نیز بدون تکرار بین محصولات محاسبه می‌شود.'],['وضعیت QC','آمار اعلام تولید است؛ به معنی تأیید QC یا موجودی قابل‌فروش نیست.']]},
 ];
}
