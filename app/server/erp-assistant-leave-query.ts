import { jalaliMonthDays, jalaliMonths, latinDigits } from '../lib/production-period.mjs';
import { assistantSearchTool, AssistantGlobalReadError, readAssistantGlobalTool } from './erp-assistant-global-read';
import { parseAssistantSensitiveQuery, type SensitiveQuery } from './erp-assistant-sensitive-read';

type Selection = {state:'read';args:SensitiveQuery} | {state:'ambiguous'|'missing'|'denied'};
type LeaveIntent = {subject:string;dataset:'leave_balance'} |
  {subject:string;dataset:'leave_window';from:string;to:string};

const monthKey=/^1[34]\d{2}\/(?:0[1-9]|1[0-2])$/;
const dayKey=/^1[34]\d{2}\/\d{2}\/\d{2}$/;
const self=/^(?:من|خودم|ام|م|هام)$/;
const closing=/\s+(?:(?:را|رو)\s+)?(?:چقدر(?: است| هست|ه)?|چند ساعت(?: است| هست|ه)?|چند روز(?: است| هست|ه)?|نشان بده|نشون بده|نمایش بده|بگو|بده|چقدر مانده|چقدر مونده)$/;

function monthWindow(text:string) {
  const [name,year,...rest]=text.split(' ');
  const month=jalaliMonths.indexOf(name);
  const period=month>=0 && year && !rest.length
    ? year+'/'+String(month+1).padStart(2,'0') : text;
  if (!monthKey.test(period)) return null;
  const days=jalaliMonthDays(period);
  return days ? {from:period+'/01',to:period+'/'+days} : null;
}

function leaveIntent(question:string):LeaveIntent|null {
  const text=latinDigits(question.normalize('NFKC')).replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[\u064B-\u065F]/g,'').replace(/[\u200c\u200d]/g,' ')
    .replace(/^لطف[اآ]\s+/,'').replace(/[؟?!.]+$/,'').replace(/\s+/g,' ').trim();
  const balance=/^(?:مانده(?: ی)?|باقی ?مانده(?: ی)?) مرخصی(.*)$/.exec(text);
  if (balance) {
    const subject=balance[1].replace(closing,'').trim();
    return {dataset:'leave_balance',subject};
  }
  const history=/^(?:(?:سوابق|سابقه|فهرست|لیست|درخواست های) )?مرخصی(?= |م |$)(?: (?:های|ها)(?= ))?(.*)$/.exec(text);
  if (!history) return null;
  const content=history[1].replace(closing,'').trim();
  const range=/^(?:(.*?) )?از +(1[34]\d{2}\/\d{2}\/\d{2}) +تا +(1[34]\d{2}\/\d{2}\/\d{2})$/.exec(content);
  if (range) return {dataset:'leave_window',subject:range[1]??'',from:range[2],to:range[3]};
  const inPeriod=/^(?:(.*?) )?(?:در|برای|طی) +(.+)$/.exec(content);
  if (!inPeriod) return null;
  const wanted=inPeriod[2];
  const window=dayKey.test(wanted)?{from:wanted,to:wanted}:monthWindow(wanted);
  return window && {dataset:'leave_window',subject:inPeriod[1]??'',...window};
}

export async function resolveAssistantLeaveQuery(request:Request,question:string):Promise<Selection|null> {
  const intent=leaveIntent(question);
  if (!intent) return null;
  const {subject:raw,...filters}=intent;
  const subject=raw.replace(/^(?:برای )?(?:کد(?: پرسنلی)?|شماره پرسنلی) /,'');
  if (!subject) return {state:'ambiguous'};
  // Leave the normal scoped planner in charge of report refinements and
  // multi-person questions. Never treat such words as a person's name.
  if (!/^[\p{L}\p{N}_.: -]{1,120}$/u.test(subject) || subject.split(' ').length>5 ||
    /(?:^| )(?:در|تا|از|سال|ماه|امروز|دیروز|اکسل|اضافه|مانده|استعلاجی|استحقاقی|فقط|تمام|و)(?: |$)/.test(subject)) return null;
  let personnelId='self';
  if (!self.test(subject)) {
    try {
      const {output:{data}}=await readAssistantGlobalTool(request,assistantSearchTool,{query:subject,kinds:['leave-people']});
      if (!('matches' in data)) return null;
      const exact=data.matches.filter(match=>match.kind==='leave-people' && match.match!=='related');
      if (exact.length!==1 || data.more) return {state:data.matches.length?'ambiguous':'missing'};
      personnelId=exact[0].id;
    } catch (error) {
      if (!(error instanceof AssistantGlobalReadError)) throw error;
      if(error.code==='ACCESS_DENIED') return {state:'denied'};
      if(error.code==='INVALID_ARGUMENTS') return null;
      throw error;
    }
  }
  const args=parseAssistantSensitiveQuery({...filters,personnelId});
  return args ? {state:'read',args} : null;
}
