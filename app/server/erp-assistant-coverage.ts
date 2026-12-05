import {assistantConceptQuestion} from './erp-assistant-intent';

// Coverage describes the request. Each actual report still goes
// through the selected reader with the current account and its checked arguments.
const topics = [
  { label:'موجودی', words:/موجودی|مانده.{0,12}انبار|\b(?:inventory|stock|mojo+di\w*)\b/i, read:/warehouse_stock|finished_goods_stock|inventory-items|reports\/inventory/ },
  { label:'درخواست کالا', words:/درخواست.{0,8}کالا|\b(?:darkhast\w*\s+(?:e\s+)?kala\w*|goods requests?)\b/i, read:/goods-requests/ },
  { label:'خرید', words:/درخواست.{0,8}خرید|خرید|\b(?:purchase\w*|kharid\w*)\b/i, read:/purchase|procurement/ },
  { label:'وظایف', words:/وظایف|وظیفه|\b(?:tasks?|vazife\w*)\b/i, read:/task/ },
  { label:'کسری برنامه', words:/کسری.{0,12}برنامه|برنامه.{0,12}کسری|\bshortages?\b/i, read:/monthly_production_shortages/ },
  { label:'توقف تزریق', words:/توقف.{0,12}تزریق|پیشنهاد.{0,12}تزریق/, read:/injection_weekly_holds/ },
  { label:'حقوق', words:/حقوق|فیش|\b(?:payroll|hogh(?:oo?|u|ou)?[qg]h?\w*|hoghoogh\w*|hoquq\w*)\b/i, read:/payroll/ },
  { label:'مرخصی', words:/مرخصی|\b(?:leave|morakhasi)\b/i, read:/leave/ },
  { label:'حضور و غیاب', words:/تردد|حضور و غیاب|\b(?:attendance|taradod|hozoor(?:o| va) ghiab)\b/i, read:/attendance/ },
  { label:'دفتر مالی', words:/مالی|گردش حساب|تنخواه|\b(?:ledger|finance|mali|tankhah)\b/i, read:/finance_ledger/ },
  {label:'کنترل کیفیت', words:/کنترل کیفیت|بازرسی|\b(?:qc|quality|kontrol(?:e)? keyfiat)\b/i, read:/qc-inspections|quality-releases/},
  {label:'عدم انطباق',words:/عدم انطباق|\bncr\b/i,read:/nonconformities/},
  {label:'تولید', words:/آمار تولید|گزارش تولید|برنامه.{0,3}تولید|دستور.{0,6}(?:کار|تولید)|(?:^| و )تولید(?: و | را| رو|$)|\b(?:tolid|towlid)\w*\b|\bproduction (?:orders?|plans?|reports?)\b/i, read:/production-orders|production-plans|workflow-records|module-records|reports\/production|monthly_production_shortages|injection_weekly_holds/},
  {label:'ارسال استریل', words:/استریل|\bsteril\w*\b/i, read:/sterile-dispatches/},
  {label:'کاردکس', words:/کاردکس|\b(?:cardex|kardex)\b/i, read:/tehran-monthly-cardex|inventory-movements/},
  {label:'گردش انبار', words:/گردش (?:انبار|کالا)|انتقال.{0,5}انبار|حواله/, read:/inventory-movements|warehouse-transfers/},
  {label:'چارت سازمانی', words:/چارت|نمودار سازمانی|\b(?:org chart|chart(?:e)? sazmani)\b/i, read:/org-chart/},
  {label:'پرداخت تهران', words:/پرداخت.{0,10}تهران|تهران.{0,10}پرداخت/, read:/tehran_payments/},
  {label:'پروژه', words:/پروژه|\bprojects?\b/i, read:/projects/},
  {label:'گزارش کار', words:/گزارش.{0,6}(?:کار روزانه|کار |روزانه)|\bdaily reports?\b/i, read:/daily-reports/},
  {label:'بسته‌بندی', words:/بسته بندی|\bpackaging\b/i, read:/packaging-batches/},
  {label:'ساختار محصول', words:/ساختار محصول|\bbom\b/i, read:/bom-lines|bom-revisions|material-needs/},
  {label:'رهگیری لات', words:/رهگیری.{0,8}(?:لات|بچ)|\blot traceability\b/i, read:/lot-traceability/},
  {label:'گفت‌وگوی سازمانی', words:/گفت ?و ?گوی? سازمانی|چت سازمانی|\b(?:organi[sz]ation(?:al)? chat|chat(?:e)? sazmani)\b/i, read:/organization_chat/},
  {label:'پشتیبان‌گیری', words:/بکاپ|پشتیبان ?گیری|\bbackups?\b/i, read:/backup-health/},
  {label:'کاربران سامانه', words:/کاربران (?:سامانه|سایت)|لیست کاربرا|\b(?:system users|admin users)\b/i, read:/admin-users/},
  {label:'نقش‌ها و دسترسی', words:/نقش ?های (?:سامانه|عملیاتی)|مجوزهای نقش|\b(?:admin roles|role permissions)\b/i, read:/admin-roles|settings\/roles/},
  {label:'اعلان‌ها', words:/اعلان|\bnotifications?\b/i, read:/notifications/},
  {label:'بستن ماه', words:/بستن ماه|\bmonthly closing\b/i, read:/monthly-closing/},
  {label:'تعاریف پایه', words:/تعاریف پایه|\bmaster definitions?\b/i, read:/settings\/master-definitions/},
  {label:'انحراف مصرف', words:/انحراف مصرف|\bconsumption variance\b/i, read:/reports\/consumption-variance/},
];

type Reader = {name:string;parameters:unknown};

function reportKey(tool:string,args:unknown) {
  const selection=args && typeof args==='object' ? args as Record<string,unknown> : {};
  const resource=selection.dataset??selection.resource;
  return typeof resource==='string'?tool+'/'+resource:tool;
}

// These reports have no dedicated scoped reader yet, even for the owner.
const unsupportedReports = [
  {label:'اضافه‌کاری',words:/اضافه ?کار|\b(?:overtime|ezafe ?kar\w*)\b/i},
  {label:'مأموریت',words:/م[اأ]موریت|\b(?:business trip|ma+m[ou]+riat)\b/i},
  {label:'سرویس و تعمیرات تجهیزات',words:/(?:سرویس|تعمیرات) (?:و تعمیرات )?(?:تجهیزات|ماشین آلات)|\bequipment maintenance\b/i},
  {label:'پروندهٔ کامل منابع انسانی',words:/پرونده.{0,8}(?:منابع انسانی|پرسنل)|\bpersonnel file\b/i},
  {label:'محتوای فایل پشتیبان',words:/(?:محتوا|دانلود).{0,14}(?:بکاپ|پشتیبان)|\bbackup contents\b/i},
];

// Report menus are built from the same authenticated capabilities as the actual
// readers. Discovery kinds are not permissions to read their underlying reports.
function availableReportKeys(readers:Reader[]) {
  const keys:string[]=[];
  for(const {name,parameters} of readers){
    if(name==='erp_search')continue;
    keys.push(name);
    const fields=(parameters as {properties?:Record<string,{enum?:string[]}>})?.properties;
    for(const field of ['resource','dataset']){
      for(const value of fields?.[field]?.enum??[])keys.push(name+'/'+value);
    }
  }
  return keys;
}

export function stillDeniedReportTopics(labels:string[],readers:Reader[]) {
  const keys=availableReportKeys(readers);
  return topics.filter(topic=>labels.includes(topic.label)&&!keys.some(key=>topic.read.test(key))).map(topic=>topic.label);
}

function requestedTopics(clean:string) {
  // A department can qualify the requested records, e.g. «وظایف واحد مالی».
  // Keep the department itself when it is the subject or explicitly coordinated.
  const unqualified=clean.replace(/(?:واحد|بخش|تیم|گروه|دپارتمان)\s+(?:مالی|خرید|کنترل کیفیت|تولید|انبار|حقوق|بسته بندی)/g,
    (match:string,index:number)=>/(?:^|\s)(?:و|همچنین|همراه)\s+(?:(?:گزارش|اطلاعات|آمار)\s+)?$/.test(clean.slice(0,index))?match:' ');
  const stockRequest=topics[0].words.test(clean);
  const subject=stockRequest ? unqualified.replace(/انبار\s+(?:بسته بندی|کنترل کیفیت|تولید|استریل)(?=$|\s|[؟?!،,])/g,'انبار') : unqualified;
  const primary=topics.filter(topic=>topic.words.test(subject));
  return primary.length?primary:topics.filter(topic=>topic.words.test(clean));
}

function normalizeQuestion(question:string) {
  return question.normalize('NFKC').replaceAll('\u200c',' ').replace(/ي/g,'ی').replace(/ك/g,'ک');
}

// Only public section labels may cross a hidden history boundary.
export function priorReportTopics(question:string) {
  return requestedTopics(normalizeQuestion(question)).map(topic=>topic.label);
}

export function reportCoverage(question:string,readers:Reader[]) {
  const clean=normalizeQuestion(question);
  const expected=requestedTopics(clean);
  const keys=availableReportKeys(readers);
  const conceptual=assistantConceptQuestion(clean);
  const identityOnly=/^(?:نام|کد|شناسه|شماره)\s+.+?\s+(?:(?:را|رو)\s+)?(?:پیدا کن|بگو|چیه|چیست|نشان بده)[؟?!.]*$/u.test(clean.trim());
  const unsupported=conceptual?[]:unsupportedReports.filter(report=>report.words.test(clean)).map(report=>report.label);
  const denied=conceptual?[]:expected.filter(topic=>!keys.some(key=>topic.read.test(key)));
  const permitted=expected.filter(topic=>!denied.includes(topic));
  const read=new Set<string>();
  const subject=clean.replace(/(?:اکسل|xlsx|excel)\s*(?:و|and|va|o)\s*(?:پی دی اف|pdf)|(?:پی دی اف|pdf)\s*(?:و|and|va|o)\s*(?:اکسل|xlsx|excel)|حضور و غیاب/gi,' ');
  // A trailing instruction about the output format adds no second report.
  const content = subject.replace(/\sو\s+(?:فقط\s+)?(?:یک|یه|۱|1)\s+(?:عدد|رقم)(?:\s+فارسی)?(?:\s+(?:بگو|بده|بنویس|باشه))?[.؟!\s]*$/u,'');
  const compound=/(?:\s(?:و|همچنین|همراه|and|va|o)\s|[,،؛;]|مقایسه|تفاوت|هر دو|هر سه|compare|versus|\bboth\b)/i.test(content);
  const selections=new Set<string>();
  let latestSuccessful=false;
  return {
    denied:denied.map(topic=>topic.label),
    unsupported,
    requiresReport:!conceptual && !identityOnly && expected.length>0,
    accepts(tool:string,args:unknown){
      return conceptual || !expected.length || permitted.some(topic=>topic.read.test(reportKey(tool,args)));
    },
    onlyUnavailable:permitted.length===0&&(denied.length+unsupported.length)>0&&(!compound||denied.length+unsupported.length>1),
    next(){latestSuccessful=false;},
    include(tool:string,args:unknown){
      if(tool==='erp_search')return;
      const selection=args && typeof args==='object' ? args as Record<string,unknown> : {};
      read.add(reportKey(tool,args));
      selections.add(JSON.stringify([tool,selection]));
      latestSuccessful=true;
    },
    missing(){
      if(identityOnly)return [];
      return permitted.filter(topic=>![...read].some(key=>topic.read.test(key))).map(topic=>topic.label);
    },
    needsScopeNote(){
      return compound&&expected.length<2&&selections.size<2;
    },
    complete(plannerFinished:boolean|undefined){
      if(plannerFinished===false||!latestSuccessful||!read.size||this.missing().length)return false;
      // Compound or implicit subjects still need the planner to finish its work.
      // An unannotated legacy model can fast-finish an unambiguous single-topic report.
      if(this.needsScopeNote())return false;
      if(compound||expected.length!==1)return plannerFinished===true;
      return true;
    },
    compound,
  };
}
