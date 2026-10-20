import {inReportRange,reportDate} from './management-report-filters.mjs';
const number=value=>Number.isFinite(Number(value))?Number(value):0;
export function cleanroomProductionLot(row){
 try{const value=JSON.parse(row.operationDetails||'{}')?.lotNumber;return typeof value==='string'?value:'';}catch{return '';}
}
// Counts match the production declaration contract: healthy + repaired = total.
// These are declared production quantities, not QC release or warehouse receipts.
export function cleanroomProductionReport(input,{from='',to='',product=''}={}){
 const records=input.filter(row=>row.formType==='production'&&row.result!=='cancelled'&&inReportRange(row.workDate,from,to)&&(!product||row.productName===product))
  .slice().sort((a,b)=>reportDate(b.workDate).localeCompare(reportDate(a.workDate))||String(b.createdAt||'').localeCompare(String(a.createdAt||''))||String(b.id).localeCompare(String(a.id)));
 const grouped=new Map();
 for(const row of records){
  const name=row.productName||'نامشخص',date=reportDate(row.workDate);
  const group=grouped.get(name)||{productName:name,quantity:0,healthy:0,repaired:0,records:0,firstDate:date,lastDate:date};
  group.healthy+=number(row.acceptedCount);group.repaired+=number(row.repairedCount);
  group.quantity+=number(row.acceptedCount)+number(row.repairedCount);group.records++;
  if(date<group.firstDate)group.firstDate=date;if(date>group.lastDate)group.lastDate=date;
  grouped.set(name,group);
 }
 const groups=[...grouped.values()].sort((a,b)=>a.productName.localeCompare(b.productName,'fa'));
 return {records,groups,quantity:groups.reduce((sum,row)=>sum+row.quantity,0),repaired:groups.reduce((sum,row)=>sum+row.repaired,0)};
}
export function cleanroomReportSheets(report,{from='',to='',product=''}={}){
 return [
  {name:'جمع تولید هر محصول',rows:[['محصول','تعداد ثبت','تعداد تولید','سالم','اصلاح‌شده','اولین تولید','آخرین تولید'],...report.groups.map(r=>[r.productName,r.records,r.quantity,r.healthy,r.repaired,r.firstDate,r.lastDate])]},
  {name:'ریز ثبت‌های تولید',rows:[['تاریخ تولید','محصول','تعداد تولید','سالم','اصلاح‌شده','شماره لات','دستور تولید','شناسه ثبت','تعداد ویرایش','توضیحات'],...report.records.map(r=>[reportDate(r.workDate),r.productName||'نامشخص',number(r.acceptedCount)+number(r.repairedCount),number(r.acceptedCount),number(r.repairedCount),cleanroomProductionLot(r),r.workOrderCode||'',r.id,number(r.revision),r.notes||''])]},
  {name:'دامنه گزارش',rows:[['عنوان','مقدار'],['گزارش','محصولات تولیدشده کلین‌روم'],['از تاریخ',from||'همه'],['تا تاریخ',to||'همه'],['محصول',product||'همه محصولات'],['مبنای تاریخ','تاریخ تولید ثبت‌شده؛ نه تاریخ برنامه یا ورود انبار'],['مبنای تعداد','سالم + اصلاح‌شده؛ ثبت‌های ابطال‌شده کنار گذاشته شده‌اند.'],['وضعیت QC','آمار اعلام تولید است؛ به معنی تأیید QC یا موجودی قابل‌فروش نیست.']]},
 ];
}
