// Coverage is a completion hint, never permission to read. Every call still goes
// through the selected reader with the current account and its checked arguments.
const topics = [
  { label:'موجودی', words:/موجودی|مانده.{0,12}انبار|\b(?:inventory|stock|mojo+di\w*)\b/i, read:/warehouse_stock|finished_goods_stock|inventory-items|reports\/inventory/ },
  { label:'درخواست کالا', words:/درخواست.{0,8}کالا|\b(?:darkhast\w*\s+(?:e\s+)?kala\w*|goods requests?)\b/i, read:/goods-requests/ },
  { label:'خرید', words:/درخواست.{0,8}خرید|خرید|\bpurchase\w*/i, read:/purchase|procurement/ },
  { label:'وظایف', words:/وظایف|وظیفه|\b(?:tasks?|vazife\w*)\b/i, read:/task/ },
  { label:'کسری برنامه', words:/کسری.{0,12}برنامه|برنامه.{0,12}کسری|\bshortages?\b/i, read:/monthly_production_shortages/ },
  { label:'توقف تزریق', words:/توقف.{0,12}تزریق|پیشنهاد.{0,12}تزریق/, read:/injection_weekly_holds/ },
  { label:'حقوق', words:/حقوق|فیش|\b(?:payroll|hoghoogh\w*)\b/i, read:/payroll/ },
  { label:'مرخصی', words:/مرخصی|\b(?:leave|morakhasi)\b/i, read:/leave/ },
  { label:'حضور و غیاب', words:/تردد|حضور و غیاب|\battendance\b/i, read:/attendance/ },
  { label:'دفتر مالی', words:/مالی|گردش حساب|تنخواه|\b(?:ledger|finance)\b/i, read:/finance_ledger|tehran_payments/ },
  {label:'کنترل کیفیت', words:/کنترل کیفیت|بازرسی|عدم انطباق|\b(?:qc|quality|ncr)\b/i, read:/qc-inspections|quality-releases|nonconformities/},
  {label:'تولید', words:/آمار تولید|گزارش تولید|برنامه.{0,3}تولید|دستور.{0,6}(?:کار|تولید)|(?:^| و )تولید(?: و | را| رو|$)|\bproduction (?:orders?|plans?|reports?)\b/i, read:/production-orders|production-plans|workflow-records|module-records|reports\/production|monthly_production_shortages|injection_weekly_holds/},
  {label:'ارسال استریل', words:/استریل|\bsteril\w*\b/i, read:/sterile-dispatches/},
  {label:'کاردکس', words:/کاردکس|\bcardex\b/i, read:/tehran-monthly-cardex|inventory-movements/},
  {label:'گردش انبار', words:/گردش (?:انبار|کالا)|انتقال.{0,5}انبار|حواله/, read:/inventory-movements|warehouse-transfers/},
  {label:'چارت سازمانی', words:/چارت|نمودار سازمانی|\borg chart\b/i, read:/org-chart/},
  {label:'پرداخت تهران', words:/پرداخت.{0,10}تهران|تهران.{0,10}پرداخت/, read:/tehran_payments/},
  {label:'پروژه', words:/پروژه|\bprojects?\b/i, read:/projects/},
  {label:'گزارش کار', words:/گزارش.{0,6}(?:کار روزانه|کار |روزانه)|\bdaily reports?\b/i, read:/daily-reports/},
  {label:'بسته‌بندی', words:/بسته بندی|\bpackaging\b/i, read:/packaging-batches/},
  {label:'ساختار محصول', words:/ساختار محصول|\bbom\b/i, read:/bom-lines|bom-revisions|material-needs/},
  {label:'رهگیری لات', words:/رهگیری.{0,8}(?:لات|بچ)|\blot traceability\b/i, read:/lot-traceability/},
];
export function reportCoverage(question:string) {
  const clean=question.normalize('NFKC').replaceAll('\u200c',' ').replace(/ي/g,'ی').replace(/ك/g,'ک');
  const expected=topics.filter(topic=>topic.words.test(clean));
  const read=new Set<string>();
  const subject=clean.replace(/(?:اکسل|xlsx|excel)\s*(?:و|and|va|o)\s*(?:پی دی اف|pdf)|(?:پی دی اف|pdf)\s*(?:و|and|va|o)\s*(?:اکسل|xlsx|excel)|حضور و غیاب/gi,' ');
  const compound=/(?:\s(?:و|همچنین|همراه|and|va|o)\s|[,،؛;]|مقایسه|تفاوت|هر دو|هر سه|compare|versus|\bboth\b)/i.test(subject);
  const selections=new Set<string>();
  let latestSuccessful=false;
  return {
    next(){latestSuccessful=false;},
    include(tool:string,args:unknown){
      if(tool==='erp_search')return;
      const selection=args && typeof args==='object' ? args as Record<string,unknown> : {};
      const resource=selection.dataset??selection.resource;
      read.add(typeof resource==='string'?tool+'/'+resource:tool);
      selections.add(JSON.stringify([tool,selection]));
      latestSuccessful=true;
    },
    missing(){
      return expected.filter(topic=>![...read].some(key=>topic.read.test(key))).map(topic=>topic.label);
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
