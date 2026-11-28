import { GET as readWeeklyInjectionPlans } from '../api/injection-weekly-plans/route';
import { injectionPlanDate } from '../lib/injection-plan-input.mjs';
import { planningScopeFromUrl } from '../lib/planning-workspace.mjs';
import { latinDigits } from '../lib/production-period.mjs';
import { productionPlanShortageResponse, type MonthlyShortageSelection, type MonthlyShortageSummary } from './production-plan-shortage-response';

const weeklyTool = 'injection_weekly_holds';
const monthlyTool = 'monthly_production_shortages';
const holdLimit = 20;
const internalOrigin = 'https://erp-tools.invalid';

const errors = {
  TOOL_NOT_ALLOWED: 'این ابزار در نمونهٔ خواندنی ERP تعریف نشده است.',
  INVALID_ARGUMENTS: 'ورودی ابزار با تاریخ، ماه یا کد معتبر سازگار نیست.',
  AUTH_REQUIRED: 'نشست فعال سامانه لازم است.',
  ACCESS_DENIED: 'مجوز فعلی مشاهدهٔ این اطلاعات کافی نیست.',
  DATA_CHANGED: 'اطلاعات مبنا تغییر کرد. خواندن را دوباره انجام دهید.',
  ERP_UNAVAILABLE: 'دریافت اطلاعات از سامانه انجام نشد.',
};

function failure(code: keyof typeof errors) {
  return { ok: false as const, error: { code, message: errors[code] } };
}

function readFailed(status: number) {
  switch (status) {
    case 400: return failure('INVALID_ARGUMENTS');
    case 401: return failure('AUTH_REQUIRED');
    case 403: return failure('ACCESS_DENIED');
    case 409: return failure('DATA_CHANGED');
    default: return failure('ERP_UNAVAILABLE');
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function monthKey(value: unknown) {
  if (typeof value !== 'string' || value.length > 24) return '';
  const text = latinDigits(value).trim();
  if (!/^(?:(?:1[2-5]\d{2}|1600)[/-](?:0?[1-9]|1[0-2])|[^\s/\d]+ +(?:1[2-5]\d{2}|1600))$/.test(text)) return '';
  return planningScopeFromUrl(new URLSearchParams({ planningMonth: text }).toString()).month;
}

function weeklyArgs(args: Record<string, unknown>) {
  if (Object.keys(args).some(key => key !== 'weekDate' && key !== 'month')) return null;
  if (!Object.hasOwn(args, 'weekDate') || typeof args.weekDate !== 'string' || args.weekDate.length > 16) return null;
  const date = latinDigits(args.weekDate).trim();
  if (!/^\d{4}([/-])\d{2}\1\d{2}$/.test(date)) return null;
  const weekDate = injectionPlanDate(date);
  const month = monthKey(args.month);
  return weekDate && (!Object.hasOwn(args, 'month') || month) ? { weekDate, month } : null;
}

function monthlyArgs(args: Record<string, unknown>): MonthlyShortageSelection | null {
  if (Object.keys(args).length !== 1) return null;
  if (Object.hasOwn(args, 'planCode') && typeof args.planCode === 'string' && args.planCode.length <= 64) {
    const planCode = latinDigits(args.planCode).trim().toUpperCase();
    return /^[A-Z0-9][A-Z0-9_-]*$/.test(planCode) ? { planCode } : null;
  }
  const month = Object.hasOwn(args, 'month') ? monthKey(args.month) : '';
  return month ? { month } : null;
}

// Mirror the ERP session parser and let the normal handler re-resolve its grants.
// A model tool call supplies arguments only; the server supplies the real request.
function readRequest(sessionRequest: Request, path: string, query?: URLSearchParams) {
  const cookie = (sessionRequest.headers.get('cookie') ?? '').split(';')
    .map(part => part.trim()).find(part => part.startsWith('bpa_session='));
  const url = new URL(path, internalOrigin);
  if (query) url.search = query.toString();
  return new Request(url, { headers: cookie ? { cookie } : {}, signal: sessionRequest.signal });
}

function success<T>(tool: typeof weeklyTool | typeof monthlyTool, label: string, link: URLSearchParams, data: T) {
  return { ok: true as const, tool, source: { label, href: '/?' + link.toString(), readAt: new Date().toISOString() }, data };
}

type WeeklyHold = {
  orderCode: string;
  partName: string;
  quantity: number | null;
  reasonCode: string;
  reason: string;
};

type WeeklyRead = { weekStart: string; weekEnd: string; rows: unknown[]; held: WeeklyHold[] };

async function readWeeklyTool(request: Request, scope: { weekDate: string; month: string }) {
  const query = new URLSearchParams({ suggestion: scope.weekDate });
  const link = new URLSearchParams({ view: 'material-needs', planning: 'suggestion' });
  if (scope.month) {
    query.set('planningMonth', scope.month);
    link.set('planningMonth', scope.month);
  }
  const response = await readWeeklyInjectionPlans(readRequest(request, '/api/injection-weekly-plans', query));
  if (!response.ok) return readFailed(response.status);
  const { weekStart, weekEnd, rows, held } = await response.json() as WeeklyRead;
  return success(weeklyTool, 'پیشنهاد هفتگی تزریق', link, {
    weekStart, weekEnd, scheduledRows: rows.length, totalHeld: held.length, truncated: held.length > holdLimit,
    held: held.slice(0, holdLimit).map(({ orderCode, partName, quantity, reasonCode, reason }) => ({
      orderCode: orderCode.slice(0, 64), partName: partName.slice(0, 160), quantity, reasonCode, reason,
    })),
  });
}

async function readMonthlyTool(request: Request, selection: MonthlyShortageSelection) {
  const response = await productionPlanShortageResponse(readRequest(request, '/api/production-plan-shortages'), selection);
  if (!response.ok) return readFailed(response.status);
  const { summary } = await response.json() as { summary: MonthlyShortageSummary };
  const link = new URLSearchParams({ view: 'plan' });
  if (selection.month) link.set('planningMonth', selection.month);
  return success(monthlyTool, 'کسری قطعات برنامهٔ تولید', link, summary);
}

/** Server entry point for the local pilot. Route handlers run in-process. */
export async function runErpReadTool(sessionRequest: Request, call: unknown) {
  if (!object(call) || Object.keys(call).length !== 2 || !Object.hasOwn(call, 'args') || !Object.hasOwn(call, 'name')) {
    return failure('INVALID_ARGUMENTS');
  }
  if (call.name !== weeklyTool && call.name !== monthlyTool) return failure('TOOL_NOT_ALLOWED');
  if (!object(call.args)) return failure('INVALID_ARGUMENTS');
  try {
    if (call.name === weeklyTool) {
      const scope = weeklyArgs(call.args);
      return scope ? await readWeeklyTool(sessionRequest, scope) : failure('INVALID_ARGUMENTS');
    }
    const selection = monthlyArgs(call.args);
    return selection ? await readMonthlyTool(sessionRequest, selection) : failure('INVALID_ARGUMENTS');
  } catch {
    return failure('ERP_UNAVAILABLE');
  }
}
