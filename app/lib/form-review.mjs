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
  const check=(target,validate)=>{try{return validate();}catch(error){add(typeof target==='function'?target():target,error.message);return null;}};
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
  check(()=>{
    // Locate an invalid row with the same validator; aggregate errors keep the
    // existing section anchor. Never replace the original validation message.
    for(let index=0;index<visits.length;index++){
      try{validateQcVisits([visits[index]],Number.MAX_SAFE_INTEGER,0);}catch{return `qc-visit-${index}`;}
    }
    return 'qc-visits';
  },()=>validateQcVisits(visits,receivedCount??0,rejectedCount??0));
  if(template){
    const checked=check(()=>{
      for(let index=0;index<visits.length;index++)for(const item of template.items){
        const rows=results.filter(row=>row.visitNo===index&&row.templateItemId===item.id).map(row=>({...row,visitNo:0}));
        try{validateQcResults([item],rows,1);}catch{return `qc-result-${index}-${item.id}`;}
      }
      return 'qc-results';
    },()=>validateQcResults(template.items,results,visits.length));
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

/** @param {string[]|null} readyRoutes */
export function productionExitSourceGuidance(readyRoutes) {
  if (readyRoutes?.length === 0) return 'برای این محصول هیچ مسیر عملیاتی مصوب تولید خروجی آماده پیدا نشد. تعریف مسیر محصول را بررسی کنید.';
  const operation=readyRoutes?.length ? `مرحلهٔ «${readyRoutes.join('» یا «')}»` : 'مرحلهٔ بسته‌بندی همین محصول';
  return `خروجی عملیاتی دارای مانده برای این دستور پیدا نشد. در ثبت عملیاتی ماژول، ${operation} را بررسی و پیش‌نمایش موجودی را اجرا کنید. ثبت آماری منبع تحویل ایجاد نمی‌کند.`;
}

/** @param {{order:any,bom:any,total:number,shift:string,destination:any,stapler:boolean,sourceLoading:boolean,sourceError:string,sources:any[],sourceId:string}} input */
export function productionExitReview({order,bom,total,shift,destination,stapler,sourceLoading,sourceError,sources,sourceId}) {
  const issues=[];
  if(!order||order.status!=='released')issues.push({target:'exit-order',message:'یک دستور تولید ابلاغ‌شده را انتخاب کنید.'});
  if(!bom)issues.push({target:'exit-order',message:'نسخه BOM مربوط به دستور تولید در دسترس نیست؛ ابلاغ را بررسی کنید.'});
  if(!shift)issues.push({target:'exit-shift',message:'شیفت فعال را انتخاب کنید.'});
  if(!destination)issues.push({target:'exit-order',message:'مقصد مجاز تحویل آماده نیست؛ دریافت اطلاعات انبار را بررسی کنید.'});
  if(!Number.isSafeInteger(total)||total<=0)issues.push({target:'exit-count',message:'تعداد خروج محصول باید عدد صحیح مثبت باشد.'});
  if(stapler){
    const source=sources.find(row=>row.id===sourceId);
    if(sourceLoading)issues.push({target:'exit-source',message:'منتظر دریافت خروجی‌های بسته‌بندی بمانید.'});
    else if(sourceError)issues.push({target:'exit-source',message:sourceError});
    else if(!source)issues.push({target:'exit-source',message:'خروجی بسته‌بندی دارای مانده را انتخاب کنید.'});
    else if(total>source.remainingQty)issues.push({target:'exit-count',message:'تعداد خروج بیشتر از مانده منبع بسته‌بندی انتخاب‌شده است.'});
  }
  return issues;
}
