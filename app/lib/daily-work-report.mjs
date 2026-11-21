import {dailyReportPolicy} from './daily-report-policy.mjs';
import {factoryWorkday,calendarStart} from './factory-work-calendar.mjs';
export {factoryWorkday,calendarStart};
export const DAILY_REPORT_RECIPIENT = 'usr-milad-zamani';
export const DAILY_REPORT_COPY_RECIPIENT = 'usr-abdoli';
// Owner decision 2026-11-09. Account/personnel links verified in that day's
// restored source: Karimi PER-HR-007 and Mansouri PER-HR-011. Names/roles do not grant access.
export const dailyReportCopyAuthorScope = "user_id IN ('usr-karimi','usr-efa5be24-6')";
// The submission's private notification doubles as its durable copy receipt.
export const dailyReportCopyReceipt = `${dailyReportCopyAuthorScope} AND recipient_user_id='${DAILY_REPORT_RECIPIENT}' AND EXISTS(SELECT 1 FROM user_notifications n
  WHERE n.user_id=? AND n.target_view='daily-reports'
  AND n.dedupe_key='daily-report:'||daily_work_reports.id||':'||n.user_id)`;
export function tehranDay(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function validReportDate(value) {
  const date=String(value||'');
  return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T00:00:00Z'))&&new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date;
}
export function reportDeadline(date) {
  if(!validReportDate(date))throw Error('تاریخ گزارش معتبر نیست.');
  return dailyReportPolicy.deadline(date);
}
export function displayReportDate(date) {
  if(!validReportDate(date))return date;
  return new Intl.DateTimeFormat('fa-IR',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tehran'}).format(new Date(date+'T12:00:00Z'));
}
export function parseReportDate(value) {
  const text=String(value||'').trim().replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if(validReportDate(text))return text;
  if(!/^1[2-6]\d{2}\/\d{2}\/\d{2}$/.test(text))return '';
  const year=Number(text.slice(0,4)),format=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'});
  for(let stamp=Date.UTC(year+621,0,1),i=0;i<460;i++,stamp+=86400000){
    const date=new Date(stamp),parts=Object.fromEntries(format.formatToParts(date).map(p=>[p.type,p.value]));
    if(`${parts.year}/${parts.month}/${parts.day}`===text)return date.toISOString().slice(0,10);
  }
  return '';
}
export function reportDutyStatus(duty,report,now=new Date(),options={}) {
  if(options.onApprovedLeave)return 'on-leave';
  if(!duty?.isRequired)return 'not-required';
  if(report?.status==='submitted')return report.submittedAt> duty.deadlineAt?'late':'on-time';
  return now.toISOString()>duty.deadlineAt?'missing':'due';
}
export const reportDutyLabels={'not-required':'روز مشمول الزام تعیین نشده',due:dailyReportPolicy.dueLabel,missing:'ثبت‌نشده پس از مهلت','on-leave':'مرخصی تمام‌روز تأییدشده',late:'ارسال با تأخیر','on-time':'ارسال در مهلت'};
export function normalizeDailyReport(payload) {
  const title=String(payload.title||'').trim(),body=String(payload.body||'').trim();
  if(title.length>180||body.length>12000)throw Error('عنوان حداکثر ۱۸۰ و شرح حداکثر ۱۲۰۰۰ نویسه باشد.');
  if(payload.action==='submit'&&!body)throw Error('شرح گزارش را بنویسید.');
  const input=payload.attachments??[];
  if(!Array.isArray(input)||input.length>10)throw Error('حداکثر ۱۰ پیوست مجاز است.');
  const attachments=input.map(file=>{
    if(!file||typeof file!=='object')throw Error('پیوست معتبر نیست.');
    const {name,type,data,size}=file;
    if(typeof name!=='string'||!name||name.length>180||typeof data!=='string'||!data.startsWith('r2:attachments/daily-report/')||data.length>500||typeof type!=='string'||type.length>120||!Number.isInteger(size)||size<=0||size>50*1024*1024)throw Error('پیوست معتبر نیست.');
    return {name,type,data,size};
  });
  if(new Set(attachments.map(f=>f.data)).size!==attachments.length)throw Error('فایل تکراری را حذف کنید.');
  return {title,body,attachments};
}

export function effectiveReportDuty(userId,date,explicit){
 if(userId===DAILY_REPORT_RECIPIENT)return {isRequired:0,deadlineAt:reportDeadline(date)};
 const calendar=factoryWorkday(date);
 if(date>=calendarStart&&calendar.known&&!calendar.working)return {isRequired:0,deadlineAt:reportDeadline(date)};
 if(explicit)return explicit;
 return {isRequired:Number(date>=calendarStart&&calendar.working),deadlineAt:reportDeadline(date)};
}
export function dailyReminderMessage(name,date,test=false){return `${test?'پیامک آزمایشی — ':''}${name}، گزارش کار امروز (${displayReportDate(date)}) هنوز ثبت نشده است. لطفاً تا ساعت ${dailyReportPolicy.displayCutoff} در سامانه ارسال کنید.
erp.evotecmed.com
پرشین ارسا`}

export {dailyReportPolicy};
