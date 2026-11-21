/* eslint-disable @typescript-eslint/no-explicit-any -- declarations for untyped .mjs domain modules; rows and payloads are dynamic ERP records */
export const DAILY_REPORT_RECIPIENT:string;
export const DAILY_REPORT_COPY_RECIPIENT:string;
export const dailyReportCopyAuthorScope:string;
export const dailyReportCopyReceipt:string;
export type DailyAttachment={name:string;type:string;data:string;size:number};
export function tehranDay(now?:Date):string;
export function validReportDate(value:unknown):boolean;
export function reportDeadline(date:string):string;
export function displayReportDate(date:string):string;
export function parseReportDate(value:unknown):string;
export function reportDutyStatus(duty:{isRequired:number;deadlineAt:string}|null|undefined,report:{status:string;submittedAt:string}|null|undefined,now?:Date,options?:{onApprovedLeave?:boolean}):string;
export const reportDutyLabels:Record<string,string>;
export function normalizeDailyReport(payload:Record<string,unknown>):{title:string;body:string;attachments:DailyAttachment[]};

export function factoryWorkday(date:string):{known:boolean;working:boolean;reason:string};
export const calendarStart:string;
export function effectiveReportDuty(userId:string,date:string,explicit:any):{isRequired:number;deadlineAt:string};
export function dailyReminderMessage(name:string,date:string,test?:boolean):string;
export {dailyReportPolicy} from './daily-report-policy.mjs';
