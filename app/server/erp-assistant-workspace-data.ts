import { listRoleAccess, hasRolePermission, type AuthUser } from '../../db/auth';
import {goodsSummaryRows,goodsSummaryRefsVisible} from '../lib/goods-requests.mjs';
import {goodsRequestStatusLabel} from '../lib/goods-request-status.mjs';
import { readBackupHealth } from '../../db/backups';
import { notificationList } from '../api/notifications/route';
import type { AssistantReport } from '../lib/erp-assistant-report';
import { dailyReportInboxAccess } from '../lib/daily-report-recipient.mjs';
import { ownerAccountId } from '../lib/factory-hr-approval.mjs';
import { loadMiladDashboardWork } from '../lib/milad-dashboard-work.mjs';
import { canReadMonthlyPlan } from '../lib/monthly-plan-policy.mjs';
import { buildMonthlyProductionReport, readClosedMonthlyReport } from '../lib/monthly-production-report.mjs';
import { readChart } from '../lib/org-chart-publication.mjs';
import { normalizeTextSql } from '../lib/production-period.mjs';
import { isFactoryManager, isSystemOwner } from '../lib/system-access.mjs';
import { listProjects, listTasks, readableTaskIds, taskContext } from '../lib/task-store.mjs';
import {parseTehranMonth} from '../lib/tehran-monthly-cardex.mjs';
import {readTehranMonthlyCardex} from '../lib/tehran-monthly-cardex-data.server.mjs';
import {massReferences} from '../lib/tehran-monthly-mass.server.mjs';

export const workspaceReportDefinitions = {
  tasks: { label: 'وظایف مجاز', view: 'tasks', scope: 'dashboard:tasks', output: false },
  projects: { label: 'پروژه‌های مجاز', view: 'tasks', scope: 'dashboard:tasks', output: false },
  'goods-requests': {label:'درخواست‌های کالای مجاز',view:'goods-requests',scope:'goods-requests',output:false},
  'daily-reports': { label: 'گزارش کار روزانه', view: 'daily-reports', scope: 'daily-reports', output: true },
  'org-chart': { label: 'چارت سازمانی منتشرشده', view: 'org-chart', scope: 'org-chart', output: false },
  'monthly-closing': { label: 'بستن ماه و گزارش تولید', view: 'monthly-closing', scope: 'monthly-closing', output: true },
  'tehran-monthly-cardex': {label:'خلاصهٔ کاردکس ماهانهٔ تهران',view:'reports',scope:'reports',output:false},
  notifications: { label: 'اعلان‌های من در نمای کلی', view: 'dashboard', scope: 'dashboard', output: false },
  'owner-dashboard': { label: 'کارتابل شخصی مدیر', view: 'dashboard', scope: 'dashboard', output: false },
  'backup-health': { label: 'وضعیت پشتیبان‌گیری', view: 'backup', scope: 'backup', output: false },
  'admin-users': { label: 'خلاصهٔ کاربران سامانه', view: 'admin', scope: 'admin:users', output: false },
  'admin-roles': { label: 'خلاصهٔ نقش‌ها و دسترسی', view: 'admin', scope: 'admin:roles', output: false },
} as const;

export type WorkspaceResource = keyof typeof workspaceReportDefinitions;
export type WorkspaceFilters = { scope?: 'mine' | 'accessible'; status?: string; mode?: 'mine' | 'inbox'; from?: string; to?: string;
  month?: string; unread?: boolean; includeArchived?: boolean; author?: string; days?: number; includeBody?: boolean };
export class WorkspaceReportError extends Error {
  constructor(readonly code: 'ACCESS_DENIED' | 'INVALID_ARGUMENTS' | 'SELECTION_AMBIGUOUS' | 'REPORT_UNAVAILABLE' | 'REPORT_TOO_LARGE' | 'SNAPSHOT_CHANGED', readonly status: number) {
    super(code);
  }
}
export type WorkspaceData = Pick<AssistantReport, 'columns' | 'rows'> & { refs: string[]; bodyTruncated?: boolean };

type Column = AssistantReport['columns'][number];
const textColumn = (key: string, label: string): Column => ({ key, label, type: 'text' });
const numberColumn = (key: string, label: string): Column => ({ key, label, type: 'number' });
const dateColumn = (key: string, label: string): Column => ({ key, label, type: 'date' });
const displayText = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 180) : '';
const quantity = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const denied = () => new WorkspaceReportError('ACCESS_DENIED', 403);
const unavailable = () => new WorkspaceReportError('REPORT_UNAVAILABLE', 409);
const taskLabels: Record<string, string> = { todo: 'انجام‌نشده', doing: 'در حال انجام', waiting: 'منتظر', done: 'انجام‌شده' };

async function taskCtx(db: D1Database, user: AuthUser) {
  return taskContext(db, user, { oversight: isSystemOwner(user) || isFactoryManager(user) });
}

function dailyScope(user: AuthUser, mode: WorkspaceFilters['mode']) {
  if (mode !== 'inbox') return { where: 'user_id=?', args: [user.id] };
  const access = dailyReportInboxAccess(user);
  if (!access.allowed) throw denied();
  return { where: access.where, args: access.args };
}

function normalizedAuthor(value: string) {
  return value.normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c\u200d]+/g,' ').trim();
}

async function selectedDailyAuthor(db: D1Database, scope: ReturnType<typeof dailyScope>, filters: WorkspaceFilters) {
  if (!filters.author) return null;
  const author = normalizedAuthor(filters.author);
  if (!author) throw new WorkspaceReportError('INVALID_ARGUMENTS', 400);
  const names = ['author_name','(SELECT display_name FROM factory_users WHERE id=daily_work_reports.user_id)'].map(column =>
    `instr(' ' || trim(replace(replace(replace(replace(replace(replace(${column},'ي','ی'),'ى','ی'),'ك','ک'),char(8204),' '),char(8205),' '),'  ',' ')) || ' ', ' ' || ? || ' ')>0`);
  const match = await db.prepare(`SELECT DISTINCT user_id AS id FROM daily_work_reports WHERE ${scope.where}
    AND report_date>=? AND report_date<=? AND (${names.join(' OR ')} OR user_id=?) ORDER BY id LIMIT 2`)
    .bind(...scope.args, filters.from, filters.to, author, author, filters.author).all<{id:string}>();
  if (match.results.length > 1) throw new WorkspaceReportError('SELECTION_AMBIGUOUS',409);
  return match.results[0]?.id ?? '';
}

async function monthlyReport(db: D1Database, month: string) {
  const exactMonth = normalizeTextSql("plan_month");
  const selection = await db.prepare(`SELECT status,snapshot_json AS snapshotJson FROM monthly_closings
    WHERE ${exactMonth}=? ORDER BY updated_at DESC LIMIT 2`).bind(month).all<{status:string;snapshotJson:string}>();
  if (selection.results.length > 1) throw unavailable();
  const stored = selection.results[0];
  if (stored?.status === 'closed') {
    try { return { status: 'بسته‌شده', report: readClosedMonthlyReport(stored.snapshotJson) }; }
    catch { throw unavailable(); }
  }
  return { status: stored?.status === 'reopened' ? 'بازگشایی‌شده' : 'باز', report: await buildMonthlyProductionReport(db, month) };
}

export async function workspaceViewAllowed(user: AuthUser, resource: WorkspaceResource, filters: WorkspaceFilters = {}) {
  if (resource === 'owner-dashboard') return user.id === ownerAccountId;
  if (resource === 'goods-requests') return true; // Every signed-in employee has their own goods inbox.
  if (resource === 'notifications') return true; // Notification rows each enforce the current target and recipient.
  if (resource === 'monthly-closing' && !canReadMonthlyPlan(user)) return false;
  if (resource === 'daily-reports' && filters.mode === 'inbox' && !dailyReportInboxAccess(user).allowed) return false;
  return hasRolePermission(user, workspaceReportDefinitions[resource].scope, 'view');
}

export async function readWorkspaceData(db: D1Database, user: AuthUser, resource: WorkspaceResource, filters: WorkspaceFilters, limit: number): Promise<WorkspaceData> {
  if(resource==='goods-requests'){
    const rows:{id:string;itemName:string;unit:string;quantity:number;delivered:number;createdAt:string;approvalStatus:string;purchaseStatus:string|null}[]=
      await goodsSummaryRows(db,user,filters.scope==='mine',limit);
    return {columns:[textColumn('item','کالا'),numberColumn('quantity','درخواست‌شده'),numberColumn('delivered','تحویل‌شده'),
      numberColumn('remaining','ماندهٔ تحویل'),textColumn('unit','واحد'),textColumn('status','وضعیت'),dateColumn('date','تاریخ ثبت')],
      rows:rows.map(row=>({item:displayText(row.itemName),quantity:row.quantity,delivered:row.delivered,
        remaining:Number((row.quantity-row.delivered).toFixed(3)),unit:displayText(row.unit),
        status:goodsRequestStatusLabel(row),date:row.createdAt})),refs:rows.map(row=>row.id)};
  }
  if (resource === 'tasks') {
    const rows: {id:string;title:string;projectTitle:string;status:string;dueDate:string}[] = await listTasks(db, await taskCtx(db, user), {
      scope: filters.scope === 'accessible' ? 'all' : 'mine', status: filters.status, limit,
    });
    return { columns: [textColumn('title','وظیفه'),textColumn('project','پروژه'),textColumn('status','وضعیت'),dateColumn('due','موعد')],
      rows: rows.map(row => ({ title: displayText(row.title), project: displayText(row.projectTitle),
        status: taskLabels[row.status] ?? displayText(row.status), due: displayText(row.dueDate) || null })),
      refs: rows.map(row => String(row.id)) };
  }
  if (resource === 'projects') {
    const rows: {id:string;title:string;status:string;totalTasks:number;doneTasks:number}[] = await listProjects(db, await taskCtx(db, user), { includeArchived: filters.includeArchived, limit });
    return { columns: [textColumn('title','پروژه'),textColumn('status','وضعیت'),numberColumn('total','تعداد وظیفه'),numberColumn('done','انجام‌شده')],
      rows: rows.map(row => ({ title: displayText(row.title), status: row.status === 'active' ? 'فعال' : 'بایگانی',
        total: quantity(row.totalTasks), done: quantity(row.doneTasks) })),
      refs: rows.map(row => String(row.id)) };
  }
  if (resource === 'daily-reports') {
    const scope = dailyScope(user, filters.mode);
    const author = await selectedDailyAuthor(db, scope, filters);
    const includeBody = filters.includeBody === true;
    const maximumBody = 3000;
    const { results } = await db.prepare(`SELECT id,title,author_name AS author,report_date AS date,status
      ${includeBody ? ',substr(body,1,?) AS body' : ''}
      FROM daily_work_reports WHERE ${scope.where} AND report_date>=? AND report_date<=? AND (? IS NULL OR user_id=?)
      ORDER BY report_date DESC,submitted_at DESC,id DESC LIMIT ?`)
      .bind(...(includeBody ? [maximumBody + 1] : []), ...scope.args, filters.from, filters.to, author, author, limit)
      .all<{id:string;title:string;author:string;date:string;status:string;body?:string}>();
    return { columns: [dateColumn('date','تاریخ'),textColumn('author','نویسنده'),textColumn('title','عنوان'),textColumn('status','وضعیت'),
      ...(includeBody ? [textColumn('body','شرح گزارش')] : [])],
      rows: results.map(row => ({ date: row.date, author: displayText(row.author), title: displayText(row.title),
        status: row.status === 'submitted' ? 'ارسال‌شده' : 'پیش‌نویس',
        ...(includeBody && { body: row.body?.slice(0, maximumBody) ?? '' }) })),
      refs: results.map(row => row.id), bodyTruncated: results.some(row => (row.body?.length ?? 0) > maximumBody) };
  }
  if (resource === 'org-chart') {
    const published = await readChart(db, false);
    const slots: { id:number;parentId:number;title:string;holders:string[];vacancy:string|null }[] = published?.positions ?? [];
    const titles = new Map(slots.map(slot => [slot.id, displayText(slot.title)]));
    return { columns: [textColumn('title','سمت'),textColumn('holder','متصدی'),textColumn('parent','سمت بالادست')],
      rows: slots.slice(0, limit).map(slot => ({ title: titles.get(slot.id) ?? '',
        holder: displayText(slot.holders.join('، ')) || null, parent: titles.get(slot.parentId) ?? null })),
      refs: [] };
  }
  if (resource === 'monthly-closing') {
    const { status, report } = await monthlyReport(db, filters.month ?? '');
    return { columns: [textColumn('product','محصول'),textColumn('status','وضعیت ماه'),numberColumn('target','هدف'),
      numberColumn('production','تولید'),numberColumn('packed','بسته‌بندی'),numberColumn('received','محصول نهایی دریافتی')],
      rows: report.rows.slice(0, limit).map((row: Record<string, unknown>) => ({ product: displayText(row.productName), status,
        target: quantity(row.target), production: quantity(row.production), packed: quantity(row.packed),
        received: quantity(row.finalReceived) })),
      refs: [] };
  }
  if (resource === 'tehran-monthly-cardex') {
    // Same signed reports scope and calculation as the native report. Send only aggregate cells.
    const month = parseTehranMonth(new URLSearchParams({month:filters.month ?? ''}));
    const {totals, sourceStatus, definitions} = await readTehranMonthlyCardex(db,month,massReferences);
    const columns = [textColumn('material','ماده'),numberColumn('production','وزن فرمولی تولید (کیلوگرم)'),
      numberColumn('dailyWasteKnown','ضایعات روزانهٔ معلوم (کیلوگرم)'),numberColumn('monthlyWaste','ضایعات نهایی ماه (کیلوگرم)'),
      numberColumn('consumptionKnown','زیرجمع حسابداری معلوم (کیلوگرم)'),numberColumn('consumptionFinal','مصرف حسابداری نهایی (کیلوگرم)'),
      textColumn('monthlyQc','وضعیت QC ماهانه'),textColumn('limits','مبنای محاسبه')];
    return {columns, rows:['PC','ABS'].map(material => ({
      material, production:quantity(totals.production[material]?.totalKg),
      dailyWasteKnown:quantity(totals.dailyWasteSubtotal[material]?.knownKg),monthlyWaste:quantity(totals.wasteTotal[material]?.totalKg),
      consumptionKnown:quantity(totals.accountingConsumption[material]?.knownKg),
      consumptionFinal:quantity(totals.accountingConsumption[material]?.totalKg),
      monthlyQc:sourceStatus.monthlyQC,limits:definitions.scrap,
    })),refs:[]};
  }
  if (resource === 'notifications') {
    const rows = (await notificationList(db, user)).filter(row => !filters.unread || !row.isRead).slice(0, limit);
    return { columns: [textColumn('title','عنوان اعلان'),dateColumn('date','زمان'),textColumn('status','وضعیت')],
      rows: rows.map(row => ({ title: displayText(row.title), date: displayText(row.createdAt), status: row.isRead ? 'خوانده‌شده' : 'خوانده‌نشده' })),
      refs: rows.map(row => String(row.id)) };
  }
  if (resource === 'owner-dashboard') {
    const permissions = new Set<string>();
    const work = await loadMiladDashboardWork(db,user,async (scope:string,action:'view'|'record'|'approve'='view') => {
      const allowed = await hasRolePermission(user,scope,action);
      if (allowed) permissions.add(action+'|'+scope);
      return allowed;
    });
    return { columns: [textColumn('label','بخش'),numberColumn('value','تعداد')],
      rows: [{ label:'وظایف باز',value:work.tasks.count },{ label:'وظایف عقب‌افتاده',value:work.tasks.overdue },
        { label:'پروژه‌های فعال',value:work.projects?.count ?? null },{ label:'منشن‌های خوانده‌نشده',value:work.mentions.count },
        { label:'منتظر تصمیم من',value:work.decisions.count }],
      refs: [...permissions].sort() };
  }
  if (resource === 'backup-health') {
    const health = await readBackupHealth(db);
    return { columns: [textColumn('status','وضعیت'),dateColumn('lastSuccess','آخرین پشتیبان تأییدشده'),
      dateColumn('lastFailure','آخرین ناموفق'),numberColumn('size','اندازهٔ آخرین تأییدشده به بایت')],
      rows: [{ status: ({ healthy:'سالم',failed:'ناموفق',overdue:'دیرکرد',pending:'در حال انجام',unknown:'نامشخص' })[health.status] ?? 'نامشخص',
        lastSuccess: health.lastSuccess || null, lastFailure: health.lastFailure || null, size: health.lastSuccessSize }],
      refs: [] };
  }
  if (resource === 'admin-roles') {
    const access = await listRoleAccess(user);
    return { columns: [textColumn('role','نقش'),numberColumn('views','بخش‌های قابل مشاهده')],
      rows: access.roles.slice(0, limit).map(role => ({ role: displayText(role),
        views: access.permissions.filter(row => row.roleTitle === role && row.canView === 1).length })),
      refs: [] };
  }
  const { results } = await db.prepare(`SELECT IFNULL(role_title,'') AS role, COUNT(*) AS total, SUM(is_active=1) AS active
    FROM factory_users GROUP BY IFNULL(role_title,'') ORDER BY role LIMIT ?`).bind(limit)
    .all<{role:string;total:number;active:number}>();
  return { columns: [textColumn('role','نقش'),numberColumn('active','حساب فعال'),numberColumn('total','کل حساب‌ها')],
    rows: results.map(row => ({ role: displayText(row.role), active: row.active, total: row.total })), refs: [] };
}

export async function workspaceRowsStillVisible(db: D1Database, user: AuthUser, resource: WorkspaceResource,
  filters: WorkspaceFilters, refs: string[]) {
  if (!refs.length) return true;
  if(resource==='goods-requests')return goodsSummaryRefsVisible(db,user,filters.scope==='mine',refs);
  if (resource === 'tasks') return (await readableTaskIds(db, await taskCtx(db,user), refs)).length === refs.length;
  if (resource === 'projects') {
    const context = await taskCtx(db, user);
    return context.oversight || refs.every(id => context.projects.has(id));
  }
  if (resource === 'notifications') {
    const visible = new Set((await notificationList(db, user)).map(row => String(row.id)));
    return refs.every(id => visible.has(id));
  }
  if (resource === 'owner-dashboard') {
    const checks = await Promise.all(refs.map(ref => {
      const [action, scope] = ref.split('|');
      return scope && (action === 'view' || action === 'record' || action === 'approve')
        ? hasRolePermission(user,scope,action) : Promise.resolve(false);
    }));
    return checks.every(Boolean);
  }
  if (resource === 'daily-reports') {
    const scope = dailyScope(user, filters.mode);
    const count = await db.prepare(`SELECT COUNT(*) AS n FROM daily_work_reports WHERE ${scope.where}
      AND id IN (SELECT value FROM json_each(?))`).bind(...scope.args, JSON.stringify(refs)).first<{n:number}>();
    return count?.n === refs.length;
  }
  return false;
}
