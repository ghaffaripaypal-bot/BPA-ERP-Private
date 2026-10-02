import {qcCount} from './qc-entry.mjs';
import {validateQcVisits} from './qc-visits.mjs';
import {validateQcStops} from './qc-stops.mjs';
import {validateQcResults,validateQcScrap} from './qc-workspace.mjs';

// Guidance uses the existing QC rules. Native required fields and server checks
// remain authoritative; this list neither approves a template nor grants access.
/**
 * @param {{section:string,identity:string,template:any,templateMessage?:string,reportStatus?:string,operator:string,supplier:string,suppliers?:string[],received:string|number,sampleTotal:string,healthy:string,rejected:string,visits?:any[],results?:any[],stops?:any[],scrap?:any[],scrapFields?:any[],parts?:any[]}} input
 */
export function qcFormReview({section,identity,template,templateMessage,reportStatus,operator,supplier,suppliers=[],received,sampleTotal,healthy,rejected,visits=[],results=[],stops=[],scrap=[],scrapFields=[],parts=[]}) {
  const issues=[];
  const add=(target,message)=>issues.push({target,message});
  const check=(target,validate)=>{try{return validate();}catch(error){add(target,error.message);return null;}};
  if(!identity){add('qc-identity','قطعه، محصول یا عملیات مورد بازرسی را انتخاب کنید.');return issues;}
  if(!template)add('qc-identity',templateMessage||'قالب رسمیِ تأییدشده برای این انتخاب موجود نیست.');
  if(section==='in_process'&&reportStatus!=='draft')add('qc-identity','یک پیش‌نویس بازِ فرم محصول را انتخاب یا ایجاد کنید.');
  if(section!=='imported'&&!operator)add('qc-identity','پرسنل تولید را انتخاب کنید.');
  if(section==='imported'&&(!supplier||!suppliers.includes(supplier)))add('qc-identity','تأمین‌کننده را از فهرست مجاز همین انتخاب مشخص کنید.');
  const receivedCount=qcCount(received),sampleCount=qcCount(sampleTotal),acceptedCount=qcCount(healthy),rejectedCount=qcCount(rejected);
  const sum=visits.reduce((total,row)=>total+Number(row.sampleSize||0),0);
  if(receivedCount==null||receivedCount<1)add('qc-received','تعداد کل تولید / ورودی باید عدد صحیح مثبت باشد.');
  if(sampleCount==null||sampleCount<1||sampleCount!==sum)add('qc-sample','تعداد کل نمونه باید مثبت و برابر جمع نمونه‌های نوبت‌ها باشد.');
  if(acceptedCount==null||rejectedCount==null||acceptedCount+rejectedCount!==sum)add('qc-balance','سالم و مردود را مستقل وارد کنید؛ جمع آن‌ها باید برابر تعداد نمونه باشد.');
  check('qc-visits',()=>validateQcVisits(visits,receivedCount??0,rejectedCount??0));
  if(template){
    const checked=check('qc-results',()=>validateQcResults(template.items,results,visits.length));
    if(checked?.some(row=>row.status==='fail')&&!(rejectedCount>0))add('qc-balance','با وجود معیار ردشده، تعداد نمونه مردود باید بیشتر از صفر باشد.');
  }
  if(section==='injection')check('qc-stops',()=>validateQcStops(stops));
  if(section==='in_process')check('qc-scrap',()=>validateQcScrap(scrapFields,scrap,parts));
  return issues;
}

export const COMMITTED_REFRESH_WARNING='فرم ثبت شد، اما سوابق تازه نشد. دوباره ثبت نکنید؛ برای دیدن سابقه، صفحه را تازه‌سازی کنید.';
// Call only after a successful server receipt. A failed read must not turn a
// committed write into a misleading "save failed" message.
export async function refreshCommittedRecord(refresh) {
  try{await refresh();return '';}catch{return COMMITTED_REFRESH_WARNING;}
}
