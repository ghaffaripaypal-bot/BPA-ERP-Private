import {reportDate} from './management-report-filters.mjs';
import {reportDayBounds} from './report-day-bounds.mjs';
import {reportInstantIso} from './report-time.mjs';
export const workbenchStatusLabels={pending:'منتظر تأیید',under_review:'در حال بررسی',approved:'آماده اقدام',purchasing:'در حال خرید',awaiting_confirmation:'منتظر تأیید · پیگیری خرید',purchased:'منتظر ورود انبار',requested:'منتظر اقدام',partially_delivered:'تحویل جزئی',released:'ابلاغ‌شده',pending_approval:'منتظر تأیید',announced:'نیازمند تأیید اجرا',in_progress:'در حال اجرا',pending_supervisor:'منتظر بررسی',rework_assigned:'منتظر اصلاح',dispatched:'ارسال‌شده',qc_approved:'QC تأییدشده',pending_qc:'منتظر QC'};
export function workbenchDisplayDate(value) {
  const raw=String(value||'').trim().replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if(!raw)return '—';
  let date=raw.slice(0,10).replaceAll('-','/');
  if(/^\d{4}\/\d{2}\/\d{2}$/.test(date)&&Number(date.slice(0,4))>=1700){
    const iso=raw.replaceAll('/','-').replace(' ','T');
    const timestamp=new Date(iso.length===10?iso+'T00:00:00Z':/[Zz]|[+-]\d{2}:\d{2}$/.test(iso)?iso:iso+'Z');
    if(Number.isFinite(timestamp.getTime())){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tehran'}).formatToParts(timestamp).map(part=>[part.type,part.value]));date=`${parts.year}/${parts.month}/${parts.day}`;}
  }
  return date.replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}
export function workbenchShortcuts(user,allowed) {
  const role=String(user.roleTitle||'');
  const manager=user.id==='usr-milad-zamani';
  const qc=/QC|کنترل کیفیت/.test(role);
  const production=/سرپرست تولید|سرپرست مونتاژ|کمک.?سرپرست تولید/.test(role);
  const warehouse=/انبار/.test(role);
  const finance=/مالی|حسابدار|پرسنل/.test(role);
  const candidates=manager?[['purchase','درخواست‌های خرید'],['reports','گزارش‌های مدیریت'],['progress','پیشرفت تولید'],['monthly-closing','بستن دوره']]
    :qc?[['qc-inspections','QC حین تولید','in_process'],['qc-inspections','قطعات تزریقی','injection'],['qc-inspections','قطعات وارداتی','imported'],['qc-inspections','محصول نهایی','final']]
    :production?[['module','ثبت آمار ماژول'],['work-orders','برنامهٔ اجرایی'],['cleanroom-requests','درخواست قطعات'],['forms','اعلام خروج محصول','production']]
    :warehouse?[['cleanroom-requests','تحویل قطعات'],['transfer','ارسال و دریافت حواله'],['warehouse','موجودی انبار','stock'],['purchase','خریدهای منتظر تحویل']]
    :finance?[['finance','گردش و مانده','ledger'],['finance','دریافت و پرداخت','transaction'],['payroll','کارپوشهٔ پرسنل'],['finance','گزارش مالی','expenses']]
    :[['purchase','پیگیری خرید'],['injection-plan','برنامهٔ تزریق','schedule'],['forms','فرم‌های روزانه','production'],['payroll','کارپوشهٔ پرسنل']];
  const fallbacks=[['module','ثبت آمار ماژول'],['qc-inspections','کنترل کیفیت','in_process'],['warehouse','موجودی انبار','stock'],['finance','گردش و مانده','ledger'],['chat','گفت‌وگوی سازمانی'],['profile','پروفایل من']];
  const seen=new Set();
  return [...candidates,...fallbacks].filter(([view,,section=''])=>{const key=view+':'+section;if(!allowed.has(view)||seen.has(key))return false;seen.add(key);return true;}).slice(0,4).map(([view,label,section=''])=>({view,label,section}));
}
export function workbenchTarget(task) {
  const view=task.targetView,record=String(task.id||task.targetRecordId||'');
  const params=new URLSearchParams({view});
  if(view==='purchase')params.set('request',record);
  else if(view==='cleanroom-requests')params.set('cleanroom',record);
  else if(view==='transfer')params.set(task.targetRecordType==='quality-release'?'release':'transfer',record);
  else {
    params.set('task',record);
    if(task.section)params.set(view==='injection-plan'?'injection':'section',task.section);
  }
  return `/?${params}`;
}

// A planned production date is not a deadline. Only explicit deadlines and
// already configured SLA values may make work overdue.
export function workbenchTaskTiming(task,now=Date.now()){
 const created=reportInstantIso(task.created_at||task.createdAt);
 const createdMs=created?Date.parse(created):null;
 const rawSla=task.sla_hours??task.slaHours;
 const slaHours=rawSla!==null&&rawSla!==undefined&&rawSla!==''&&Number.isFinite(Number(rawSla))&&Number(rawSla)>0?Number(rawSla):null;
 let deadlineAt=null,date='';
 const due=task.due_at||(task.groupId==='ncr-rework'?task.dueDate:'');
 if(due){
  const instant=reportInstantIso(due);
  if(instant){deadlineAt=instant;date=reportDate(instant);}
  else {try{date=reportDate(due);deadlineAt=reportDayBounds(date).end.replace(' ','T')+'Z';}catch{date='';}}
 }else if(slaHours!==null&&createdMs!==null){deadlineAt=new Date(createdMs+slaHours*3600000).toISOString();date=reportDate(deadlineAt);}
 const stamp=Number(now),deadlineMs=deadlineAt?Date.parse(deadlineAt):null;
 return {createdAt:created,deadlineAt,date,slaHours,
  ageHours:createdMs!==null&&Number.isFinite(stamp)?Math.max(0,(stamp-createdMs)/3600000):null,
  overdueHours:deadlineMs!==null&&Number.isFinite(stamp)?Math.max(0,(stamp-deadlineMs)/3600000):null};
}

// Both the focus cards and the All list consume this one total order.
export function workbenchOrderedTasks(groups,allowedViews,today,now){
 let reference=now;
 if(!Number.isFinite(reference)){try{reference=Date.parse(reportDayBounds(today).start.replace(' ','T')+'Z');}catch{reference=Date.now();}}
 const rows=groups.filter(group=>allowedViews.has(group.view)).flatMap(group=>group.tasks.filter(task=>allowedViews.has(task.targetView)).map(source=>{
  const task={...source,groupId:group.id},details=workbenchTaskTiming(task,reference);
  const deadline=details.deadlineAt?Date.parse(details.deadlineAt):null;
  const rank=deadline===null?2:deadline<=reference?0:1;
  const planned=source.dueDate?reportDate(source.dueDate):'';
  const timing=deadline!==null?(rank===0?'مهلت گذشته':details.date===today?'مهلت امروز':'مهلت اقدام'):planned?(group.id==='production-execute'?'تاریخ برنامه':'تاریخ مرتبط'):'';
  return {task,timing,rank,...details,date:details.date||planned};
 }));
 return rows.sort((a,b)=>a.rank-b.rank||
  (Date.parse(a.deadlineAt||'')||Infinity)-(Date.parse(b.deadlineAt||'')||Infinity)||
  (Date.parse(a.createdAt||'')||Infinity)-(Date.parse(b.createdAt||'')||Infinity)||
  String(a.task.createdAt||'').localeCompare(String(b.task.createdAt||''))||
  String(a.task.id).localeCompare(String(b.task.id))||String(a.task.groupId).localeCompare(String(b.task.groupId)));
}
export function workbenchFocus(groups,allowedViews,today,now){
 const authorized=groups.filter(group=>allowedViews.has(group.view));
 return {total:authorized.reduce((sum,g)=>sum+Math.max(0,Number(g.total)||0),0),actions:workbenchOrderedTasks(groups,allowedViews,today,now).slice(0,3)};
}

export function workbenchSelectedGroup(groups,selectedId){
 return Array.isArray(groups)&&groups.some(group=>group.id===selectedId&&Number(group.total)>0)?selectedId:'';
}
