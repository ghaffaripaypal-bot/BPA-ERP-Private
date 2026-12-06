import { hasRolePermission, requireSessionUser, type AuthUser } from '../../db/auth';
import { getRuntimeD1 } from '../../db/runtime-schema';
import { pettyCashLedgerExportScope, tehranPaymentsExportScope } from '../lib/access-operations.mjs';
import { canAccessLeavePerson, readLeaveAccess, scopeLeaveAttendance } from '../lib/leave-access.mjs';
import { canReviewLeave, readLeaveReviewContext } from '../lib/leave-approval.mjs';
import { leaveEntitlementSummary } from '../lib/leave-entitlement.mjs';
import { personnelAccountLinksSql } from '../lib/personnel-account-links.mjs';
import { validSummaryDate } from '../lib/personnel-summary.mjs';
import { reportInstantIso } from '../lib/report-time.mjs';
import type { AssistantReport } from '../lib/erp-assistant-report';

const pageSize = 20;
const reportLimit = 500;
const datePeriod = /^1[34]\d{2}\/(0[1-9]|1[0-2])$/;
const identifier = /^[A-Za-z0-9_.:-]{1,120}$/;
const fingerprintPattern = /^[a-f0-9]{64}$/;

type DateWindow = { from: string; to: string; cursor?: string };
type LeaveQuery = { dataset: 'leave_balance'; personnelId: string }
  | ({ dataset: 'leave_window'; personnelId: string } & DateWindow);
export type SensitiveQuery =
  | ({ dataset: 'finance_ledger'; accountId: string; category?: string } & DateWindow)
  | ({ dataset: 'tehran_payments' } & DateWindow)
  | { dataset: 'payroll_period'; personnelId: string; period: string }
  | ({ dataset: 'attendance_window'; personnelId: string } & DateWindow)
  | LeaveQuery
  | ({ dataset: 'organization_chat'; conversationId: string } & DateWindow);

export type SensitiveSpec = {
  kind: 'sensitive-report';
  version: 1;
  accountId: string;
  selector: SensitiveQuery['dataset'];
  filters: SensitiveQuery;
  readAt: string;
  fingerprint: string;
};

type Purpose = 'view' | 'export' | 'print';
type Code = 'AUTH_REQUIRED' | 'ACCESS_DENIED' | 'INVALID_ARGUMENTS' | 'DATA_CHANGED' | 'REPORT_TOO_LARGE' | 'LEAVE_PERSONNEL_LINK_MISSING';
export class AssistantSensitiveReadError extends Error {
  constructor(readonly code: Code, readonly status: number, message:string=code) { super(message); }
}
const denied = () => new AssistantSensitiveReadError('ACCESS_DENIED', 403);
const invalid = () => new AssistantSensitiveReadError('INVALID_ARGUMENTS', 400);
const changed = () => new AssistantSensitiveReadError('DATA_CHANGED', 409);

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}
const isId = (value: unknown): value is string => typeof value === 'string' && identifier.test(value);
function only(row: Record<string, unknown>, keys: string[]) {
  return Object.keys(row).every(key => keys.includes(key));
}
function relativeDay(value: string) {
  const [year,month,day] = value.split('/').map(Number);
  return year * 372 + month * 31 + day;
}
function sqliteInstant(value: string) {
  return value.slice(0,19).replace('T',' ');
}
function readCursor(cursor: string | undefined) {
  if (!cursor) return null;
  const [day,created,id,...extra] = cursor.split('|');
  if (extra.length || !day || !isId(id) || created === undefined || created.length > 50 ||
    !(validSummaryDate(day) || reportInstantIso(day)) ||
    (created && !reportInstantIso(created))) return null;
  return [day,created,id] as const;
}

export function parseAssistantSensitiveQuery(value: unknown): SensitiveQuery | null {
  const row = record(value);
  if (!row) return null;
  const { dataset,accountId,personnelId,conversationId,period,from,to,cursor,category } = row;
  if (dataset === 'payroll_period') {
    return only(row,['dataset','personnelId','period']) && isId(personnelId)
      && typeof period === 'string' && datePeriod.test(period) ? {dataset,personnelId,period} : null;
  }
  if (dataset === 'leave_balance') {
    return only(row,['dataset','personnelId']) && isId(personnelId) ? {dataset,personnelId} : null;
  }
  if (typeof from !== 'string' || typeof to !== 'string' || from.length > 30 || to.length > 30 ||
    (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 230 || !readCursor(cursor)))) return null;
  const base = ['dataset','from','to','cursor'];
  const window = {from,to,...(cursor && {cursor})};
  if (dataset === 'organization_chat') {
    const start = reportInstantIso(from), end = reportInstantIso(to);
    if (!only(row,[...base,'conversationId']) || !isId(conversationId) || !start || !end || start > end ||
      Date.parse(end)-Date.parse(start) > 31*86400000) return null;
    return {dataset,conversationId,...window,from:start,to:end};
  }
  if (!validSummaryDate(from) || !validSummaryDate(to) || from > to || relativeDay(to)-relativeDay(from)>372) return null;
  if (dataset === 'finance_ledger') {
    if (!only(row,[...base,'accountId','category']) || !isId(accountId) ||
      (category !== undefined && (typeof category !== 'string' || category.length > 100))) return null;
    return {dataset,accountId,...window,...(category && {category})};
  }
  if (dataset === 'tehran_payments') return only(row,base) ? {dataset,...window} : null;
  if (dataset === 'attendance_window' || dataset === 'leave_window') {
    return only(row,[...base,'personnelId']) && isId(personnelId) ? {dataset,personnelId,...window} : null;
  }
  return null;
}

export function parseSensitiveSpec(value: unknown): SensitiveSpec | null {
  const row = record(value);
  if (!row || !only(row,['kind','version','accountId','selector','filters','readAt','fingerprint'])) return null;
  const filters = parseAssistantSensitiveQuery(row.filters);
  if (row.kind !== 'sensitive-report' || row.version !== 1 || !filters || row.selector !== filters.dataset ||
    !isId(row.accountId) || typeof row.readAt !== 'string' || row.readAt.length > 30 || !reportInstantIso(row.readAt) ||
    typeof row.fingerprint !== 'string' || !fingerprintPattern.test(row.fingerprint)) return null;
  return {kind:row.kind,version:row.version,accountId:row.accountId,selector:filters.dataset,filters,
    readAt:row.readAt,fingerprint:row.fingerprint};
}

type Scope = {
  title: string; canExport: boolean; canPrint: boolean; stamp: string; sourceHref?: string;
  personnelId?: string;
  leaveAccess?: Awaited<ReturnType<typeof readLeaveAccess>>;
  includeAllLeave?: boolean; managerLeave?: boolean; supervisorLeave?: boolean; skipSelfCreated?: boolean;
};
type Row = AssistantReport['rows'][number];
type OrderedRow = Row & { dayKey:string; timeKey:string; rowKey:string };
type Dataset = { rows: Row[]; ordered: OrderedRow[] };

function column(key: string,label: string,type: 'text'|'number'|'date'='text') {
  return {key,label,type};
}
const dateColumn = column('date','تاریخ','date');
const description = {
  finance_ledger: {
    label:'دفتر گردش حساب',href:'/?view=finance&finance=ledger',
    columns:[dateColumn,column('counterparty','طرف حساب'),column('description','شرح'),column('category','دسته‌بندی'),
      column('debit','دریافت (ریال)','number'),column('credit','پرداخت (ریال)','number')],
  },
  tehran_payments: {
    label:'پرداخت از تهران',href:'/?view=finance&finance=tehran',
    columns:[dateColumn,column('counterparty','طرف حساب'),column('description','شرح'),column('credit','پرداخت (ریال)','number')],
  },
  payroll_period: {
    label:'حقوق ماه',href:'/?view=payroll',
    columns:[column('period','دوره'),column('base','پایهٔ حقوق (ریال)','number'),column('gross','ناخالص (ریال)','number'),
      column('deductions','کسورات (ریال)','number'),column('net','خالص (ریال)','number')],
  },
  attendance_window: {
    label:'ریز حضور و غیاب',href:'/?view=payroll',
    columns:[dateColumn,column('firstIn','ورود'),column('lastOut','خروج'),column('worked','کارکرد (دقیقه)','number'),
      column('status','وضعیت'),column('hourlyLeaveMinutes','مرخصی ساعتی (دقیقه)','number')],
  },
  leave_window: {
    label:'پروندهٔ مرخصی',href:'/?view=leave',
    columns:[dateColumn,column('endDate','پایان','date'),column('type','نوع'),column('category','دسته'),
      column('minutes','مدت (دقیقه)','number'),column('status','وضعیت')],
  },
  leave_balance: {
    label:'ماندهٔ مرخصی',href:'/?view=leave',
    columns:[column('date','تاریخ مبنا','date'),column('availableMinutes','ماندهٔ قابل استفاده (دقیقه)','number'),
      column('dayMinutes','هر روز (دقیقه)','number'),column('status','وضعیت')],
  },
  organization_chat: {
    label:'گفت‌وگوی سازمانی',href:'/?view=chat',
    columns:[column('date','زمان ثبت'),column('sender','فرستنده'),column('body','متن پیام'),column('shortened','نمایش متن')],
  },
};

export async function sensitiveReportCapabilities(user: AuthUser) {
  const [finance,tehran,payroll,leave,payrollRecord,chat] = await Promise.all([
    hasRolePermission(user,'finance','view'),hasRolePermission(user,tehranPaymentsExportScope,'export'),
    hasRolePermission(user,'payroll','view'),hasRolePermission(user,'leave','view'),hasRolePermission(user,'payroll','record'),
    hasRolePermission(user,'chat','view'),
  ]);
  const datasets: SensitiveQuery['dataset'][] = [];
  if (finance) datasets.push('finance_ledger');
  if (tehran) datasets.push('tehran_payments');
  if (payroll) datasets.push('payroll_period','attendance_window');
  if (payroll || leave || payrollRecord) datasets.push('leave_window','leave_balance');
  if (chat) datasets.push('organization_chat');
  return datasets.map(dataset => ({dataset,label:description[dataset].label}));
}

async function currentUser(request: Request) {
  try { return await requireSessionUser(request); }
  catch (error) {
    if (error instanceof Error && error.message === 'AUTH_REQUIRED') throw new AssistantSensitiveReadError('AUTH_REQUIRED',401);
    throw error;
  }
}
async function outputAccess(user: AuthUser, scope: string) {
  const [canExport,canPrint] = await Promise.all([
    hasRolePermission(user,scope,'export'),hasRolePermission(user,scope,'print'),
  ]);
  return {canExport,canPrint};
}
async function authorizeLeave(db:D1Database,user:AuthUser,query:LeaveQuery,payroll:boolean,explainUnlinkedSelf:boolean):Promise<Scope> {
  if (!payroll && !await hasRolePermission(user,'leave','view') && !await hasRolePermission(user,'payroll','record')) throw denied();
  const access = await readLeaveAccess(db,user,'managed-leave');
  let personnelId = query.personnelId;
  if (personnelId==='self') {
    // Broad HR access can omit its subject, so resolve the signed-in account using
    // the same unique account-to-person links as the personnel profile.
    personnelId = access.personnelId || (access.all
      ? (await db.prepare(`SELECT id FROM (${personnelAccountLinksSql}) WHERE accountId=?`).bind(user.id).first<{id:string}>())?.id || ''
      : '');
    if (!personnelId) {
      // Existing but invalid links still fail closed, as do saved report rechecks.
      if (!explainUnlinkedSelf || await db.prepare('SELECT 1 FROM daily_report_penalty_links WHERE user_id=? LIMIT 1').bind(user.id).first()) throw denied();
      const notice = query.dataset==='leave_balance'
        ? 'حساب شما به پروندهٔ پرسنلی وصل نیست، پس ماندهٔ شخصی قابل محاسبه نیست'
        : 'حساب شما به پروندهٔ پرسنلی وصل نیست، پس سوابق مرخصی شخصی قابل نمایش نیست';
      throw new AssistantSensitiveReadError('LEAVE_PERSONNEL_LINK_MISSING',404,notice);
    }
  }
  const person = await db.prepare('SELECT full_name AS name FROM personnel WHERE id=?')
    .bind(personnelId).first<{name:string}>();
  if (!person) throw denied();
  const includeAllLeave = canAccessLeavePerson(access,personnelId);
  const output = await outputAccess(user,'leave');
  if (query.dataset==='leave_balance') {
    if (!includeAllLeave) throw denied();
    return {title:person.name,personnelId,stamp:JSON.stringify([personnelId,person.name]),...output};
  }
  const review = await readLeaveReviewContext(db,user);
  const managerLeave = canReviewLeave(review,user.id,{personnelId,status:'pending_manager'});
  const supervisorLeave = canReviewLeave(review,user.id,{personnelId,status:'pending_supervisor'});
  const skipSelfCreated = !review.subjectIds.size;
  if (!includeAllLeave && !managerLeave && !supervisorLeave) throw denied();
  return {title:person.name,personnelId,stamp:JSON.stringify([person.name,includeAllLeave,managerLeave,supervisorLeave,skipSelfCreated,
    ...(query.personnelId==='self'?[personnelId]:[])]),
    includeAllLeave,managerLeave,supervisorLeave,skipSelfCreated,...output};
}

async function authorize(db: D1Database,user: AuthUser,query: SensitiveQuery,explainUnlinkedSelf=false): Promise<Scope> {
  if (query.dataset === 'organization_chat') {
    if (!await hasRolePermission(user,'chat','view')) throw denied();
    const member = await db.prepare(`SELECT c.title,cm.role FROM conversation_members cm
      JOIN conversations c ON c.id=cm.conversation_id
      WHERE cm.conversation_id=? AND cm.user_id=? LIMIT 1`)
      .bind(query.conversationId,user.id).first<{title:string;role:string}>();
    if (!member) throw denied();
    return {title:member.title,stamp:JSON.stringify(member),canExport:false,canPrint:false};
  }
  if (query.dataset === 'tehran_payments') {
    if (!await hasRolePermission(user,tehranPaymentsExportScope,'export')) throw denied();
    const sourceHref = await hasRolePermission(user,'finance','view') ? description.tehran_payments.href : '/?view=tehran-payments';
    return {title:'پرداخت از تهران',stamp:tehranPaymentsExportScope + '|' + sourceHref,sourceHref,canExport:true,canPrint:false};
  }
  if (query.dataset === 'finance_ledger') {
    if (!await hasRolePermission(user,'finance','view')) throw denied();
    const account = await db.prepare('SELECT name,account_type AS type,created_by_user_id AS creator FROM finance_accounts WHERE id=?')
      .bind(query.accountId).first<{name:string;type:string;creator:string}>();
    const ordinary = await outputAccess(user,'finance');
    if (!account || (account.type==='petty_cash' && !ordinary.canExport && account.creator!==user.id)) throw denied();
    const scoped = account.type==='petty_cash' && account.creator===user.id
      && await hasRolePermission(user,pettyCashLedgerExportScope,'export');
    return {title:account.name,stamp:JSON.stringify(account),canExport:ordinary.canExport||scoped,canPrint:ordinary.canPrint};
  }

  const payroll = await hasRolePermission(user,'payroll','view');
  if (query.dataset==='leave_window' || query.dataset==='leave_balance') return authorizeLeave(db,user,query,payroll,explainUnlinkedSelf);
  if (!payroll) throw denied();
  const person = await db.prepare('SELECT full_name AS name FROM personnel WHERE id=?')
    .bind(query.personnelId).first<{name:string}>();
  if (!person) throw denied();
  const output = await outputAccess(user,'payroll');
  if (query.dataset === 'payroll_period') return {title:person.name,stamp:person.name,...output};
  const leaveAccess=await readLeaveAccess(db,user);
  return {title:person.name,stamp:JSON.stringify([person.name,canAccessLeavePerson(leaveAccess,query.personnelId)]),leaveAccess,...output};
}

function keyset(query: DateWindow, day: string, time: string, id: string) {
  const values = readCursor(query.cursor);
  return values ? {sql:` AND (${day},${time},${id}) < (?,?,?)`,values} : {sql:'',values:[]};
}
function selectRows(rows: OrderedRow[]): Dataset {
  return {ordered:rows,rows:rows.map(({dayKey:_day,timeKey:_time,rowKey:_id,...row})=>row)};
}
async function readRows(db: D1Database,user: AuthUser,query: SensitiveQuery,scope: Scope): Promise<Dataset> {
  const cap=scope.canExport||scope.canPrint?reportLimit+1:pageSize+1;
  if (query.dataset === 'organization_chat') {
    const cursor=readCursor(query.cursor);
    const before=cursor?'AND (m.created_at < ? OR (m.created_at = ? AND m.rowid < (SELECT rowid FROM conversation_messages WHERE id=? AND conversation_id=?)))':'';
    const result=await db.prepare(`SELECT m.created_at AS dayKey,'' AS timeKey,m.id AS rowKey,
        m.created_at AS date,m.sender_name AS sender,substr(m.body,1,2000) AS body,
        CASE WHEN length(m.body)>2000 THEN 'بخشی از پیام' ELSE '' END AS shortened
      FROM conversation_messages m JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=?
      WHERE m.conversation_id=? AND m.deleted_at='' AND TRIM(m.body)<>'' AND m.created_at BETWEEN ? AND ?
      ${before} ORDER BY m.created_at DESC,m.rowid DESC LIMIT ?`)
      .bind(user.id,query.conversationId,sqliteInstant(query.from),sqliteInstant(query.to),
        ...(cursor?[cursor[0],cursor[0],cursor[2],query.conversationId]:[]),cap).all<OrderedRow>();
    return selectRows(result.results.map(row=>({...row,date:reportInstantIso(row.date)})));
  }
  if (query.dataset === 'finance_ledger' || query.dataset === 'tehran_payments') {
    const cursor=keyset(query,'t.transaction_date','t.created_at','t.id');
    const isTehran=query.dataset==='tehran_payments';
    const result=await db.prepare(`SELECT t.transaction_date AS dayKey,t.created_at AS timeKey,t.id AS rowKey,
        t.transaction_date AS date,t.counterparty,t.description,t.credit${isTehran?'':',t.category,t.debit'}
      FROM finance_transactions t WHERE t.entry_source=?
        ${isTehran?'':"AND t.account_id=? AND (?='' OR t.category=?)"}
        AND t.is_official_invoice IN (0,1) AND t.transaction_date BETWEEN ? AND ?
        AND NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=t.id)
        ${cursor.sql} ORDER BY t.transaction_date DESC,t.created_at DESC,t.id DESC LIMIT ?`)
      .bind(isTehran?'tehran':'account',...(isTehran?[]:[query.accountId,query.category||'',query.category||'']),
        query.from,query.to,...cursor.values,cap).all<OrderedRow>();
    return selectRows(result.results);
  }
  if (query.dataset === 'payroll_period') {
    const result=await db.prepare(`SELECT period_label AS dayKey,'' AS timeKey,id AS rowKey,
      period_label AS period,base_salary AS base,gross_pay AS gross,total_deductions AS deductions,net_pay AS net
      FROM payroll_entries WHERE period_label=? AND personnel_id=? LIMIT 1`)
      .bind(query.period,query.personnelId).all<OrderedRow>();
    return selectRows(result.results);
  }
  if (query.dataset === 'attendance_window') {
    const cursor=keyset(query,'work_date',"''",'id');
    const result=await db.prepare(`SELECT work_date AS dayKey,'' AS timeKey,id AS rowKey,work_date AS date,
      personnel_id AS personnelId,first_in AS firstIn,last_out AS lastOut,worked_minutes AS worked,
      status,hourly_leave_minutes AS hourlyLeaveMinutes FROM attendance_records
      WHERE personnel_id=? AND work_date BETWEEN ? AND ?${cursor.sql} ORDER BY work_date DESC,id DESC LIMIT ?`)
      .bind(query.personnelId,query.from,query.to,...cursor.values,cap)
      .all<OrderedRow & {personnelId:string}>();
    const visible=scopeLeaveAttendance(result.results,scope.leaveAccess);
    return selectRows(visible.map(({personnelId:_person,...row}:OrderedRow & {personnelId:string})=>row));
  }
  if (!scope.personnelId) throw denied();
  if (query.dataset==='leave_balance') {
    const balance=await leaveEntitlementSummary(db,scope.personnelId);
    return selectRows([{dayKey:balance.effectiveFrom ?? '',timeKey:'',rowKey:scope.personnelId,date:balance.effectiveFrom,
      availableMinutes:balance.availableMinutes,dayMinutes:balance.dayMinutes,status:balance.known?'مبنای مانده ثبت شده':'مبنای مانده نامشخص است'}]);
  }
  const cursor=keyset(query,'l.leave_date','l.created_at','l.id');
  const result=await db.prepare(`SELECT l.leave_date AS dayKey,l.created_at AS timeKey,l.id AS rowKey,
    l.leave_date AS date,COALESCE(NULLIF(l.leave_end_date,''),l.leave_date) AS endDate,
    l.leave_type AS type,l.leave_category AS category,l.minutes,l.status FROM personnel_leaves l
    WHERE l.personnel_id=? AND l.leave_date<=?
      AND (l.leave_date>=? OR EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(l.covered_dates) THEN l.covered_dates ELSE '[]' END) d WHERE d.value BETWEEN ? AND ?))
      AND (?=1 OR (?=1 AND l.status='pending_manager') OR (?=1 AND l.status='pending_supervisor' AND (?=0 OR l.created_by_user_id<>?)))
      ${cursor.sql} ORDER BY l.leave_date DESC,l.created_at DESC,l.id DESC LIMIT ?`)
    .bind(scope.personnelId,query.to,query.from,query.from,query.to,Number(scope.includeAllLeave),
      Number(scope.managerLeave),Number(scope.supervisorLeave),Number(scope.skipSelfCreated),user.id,...cursor.values,cap)
    .all<OrderedRow>();
  return selectRows(result.results);
}

function permits(scope: Scope,purpose: Purpose) {
  return purpose==='view' || (purpose==='export' && scope.canExport) || (purpose==='print' && scope.canPrint);
}
async function load(request: Request,query: SensitiveQuery,purpose: Purpose,owner?: string) {
  const db=getRuntimeD1();
  const user=await currentUser(request);
  if (owner && user.id!==owner) throw denied();
  const before=await authorize(db,user,query,!owner);
  if (!permits(before,purpose)) throw denied();
  const data=await readRows(db,user,query,before);
  const fresh=await currentUser(request);
  if (fresh.id!==user.id) throw denied();
  const after=await authorize(db,fresh,query);
  if (!permits(after,purpose)) throw denied();
  if (before.stamp!==after.stamp) throw changed();
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([user.id,query,after.stamp,data.ordered,data.rows])));
  const fingerprint=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  const info=description[query.dataset];
  return {user,data,scope:after,info,fingerprint};
}

export async function readAssistantSensitiveDataset(request: Request,value: SensitiveQuery) {
  const query=parseAssistantSensitiveQuery(value);
  if (!query) throw invalid();
  const {user,data,scope,info,fingerprint}=await load(request,query,'view');
  const readAt=new Date().toISOString();
  const spec:SensitiveSpec={kind:'sensitive-report',version:1,accountId:user.id,selector:query.dataset,filters:query,readAt,fingerprint};
  const title=!scope.title||scope.title===info.label?info.label:info.label+' · '+scope.title;
  const preview: AssistantReport={title,readAt,sourceLabel:info.label,columns:info.columns,rows:data.rows.slice(0,pageSize)};
  const last=data.ordered[pageSize-1];
  const nextCursor=last&&data.rows.length>pageSize?[last.dayKey,last.timeKey,last.rowKey].join('|'):null;
  const complete=data.rows.length<=reportLimit;
  return {preview,spec,source:{label:info.label,href:scope.sourceHref ?? info.href,readAt},
    canExport:complete&&scope.canExport,canPrint:complete&&scope.canPrint,nextCursor};
}

export async function recheckSensitiveSpec(request: Request,value: SensitiveSpec,purpose: Purpose='view') {
  const spec=parseSensitiveSpec(value);
  if (!spec) return false;
  try {
    const {fingerprint}=await load(request,spec.filters,purpose,spec.accountId);
    return fingerprint===spec.fingerprint;
  } catch { return false; }
}

export async function loadAssistantSensitiveReport(request: Request,value: SensitiveSpec,format: 'xlsx'|'pdf'): Promise<AssistantReport> {
  const spec=parseSensitiveSpec(value);
  if (!spec || (format!=='xlsx'&&format!=='pdf')) throw invalid();
  const {data,scope,info,fingerprint}=await load(request,spec.filters,format==='xlsx'?'export':'print',spec.accountId);
  if (fingerprint!==spec.fingerprint) throw changed();
  if (data.rows.length>reportLimit) throw new AssistantSensitiveReadError('REPORT_TOO_LARGE',422);
  const title=!scope.title||scope.title===info.label?info.label:info.label+' · '+scope.title;
  return {title,readAt:spec.readAt,sourceLabel:info.label,columns:info.columns,rows:data.rows.slice().reverse()};
}
