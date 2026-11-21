import {canReadMonthlyPlan,canManageMonthlyPlan} from "../../lib/monthly-plan-policy.mjs";
import { productionPeriod, periodHasEnded, normalizeTextSql, latinDigits, sameProductionMonth, productionMonthForDate, jalaliMonths } from "../../lib/production-period.mjs";
import { buildMonthlyProductionReport as buildReport } from "../../lib/monthly-production-report.mjs";
import { monthlyCloseHasVariance } from "../../lib/monthly-close-variance.mjs";
import { getD1 } from "../../../db";
import { hasRolePermission, requireSessionUser } from "../../../db/auth";

function value(payload: Record<string, unknown>, key: string) { return String(payload[key] ?? "").trim(); }

function planMonthHasEnded(planMonth: string) { return periodHasEnded(productionPeriod(planMonth)); }

async function responseData(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>, month: string) {
  const [months, closings, history, actualDates] = await Promise.all([
    d1.prepare("SELECT DISTINCT plan_month as planMonth FROM production_plans ORDER BY created_at DESC").all<{ planMonth: string }>(),
    d1.prepare(`SELECT id, close_no as closeNo, plan_month as planMonth, status, snapshot_json as snapshotJson,
      notes, variance_notes as varianceNotes, closed_by_name as closedByName, closed_at as closedAt,
      reopened_by_name as reopenedByName, reopened_at as reopenedAt, reopen_reason as reopenReason, updated_at as updatedAt
      FROM monthly_closings ORDER BY updated_at DESC`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, closing_id as closingId, action, detail, created_by_name as createdByName,
      created_at as createdAt FROM monthly_closing_history ORDER BY created_at DESC`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT work_date AS date FROM production_source_records UNION SELECT packaging_date FROM packaging_batches
      UNION SELECT needed_date FROM cleanroom_material_requests UNION SELECT request_date FROM injection_material_requests`).all<{date:string}>(),
  ]);
  const monthKeys=new Map<string,string>();
  for(const label of [...months.results.map(r=>r.planMonth),...closings.results.map(r=>String(r.planMonth)),...actualDates.results.map(r=>productionMonthForDate(r.date))]){
    if(!label)continue;try{const p=productionPeriod(label);monthKeys.set(p.key,`${jalaliMonths[Number(p.key.slice(5))-1]} ${p.key.slice(0,4)}`);}catch{/* Invalid legacy labels remain visible in closing history. */}
  }
  const availableMonths=[...monthKeys.entries()].sort((a,b)=>b[0].localeCompare(a[0])).map(([,label])=>label);
  const selectedMonth = month || availableMonths[0] || "";
  const currentClosing = closings.results.find((row) => sameProductionMonth(String(row.planMonth), selectedMonth));
  let report: Awaited<ReturnType<typeof buildReport>> | null=null,reportError="";
  if (currentClosing?.status === "closed") {
    try { const saved=JSON.parse(String(currentClosing.snapshotJson));
      if(!Array.isArray(saved?.rows)||!Array.isArray(saved?.materials)||!saved.totals||!saved.blockers||!saved.warnings)throw Error('INVALID_SNAPSHOT');
      report=saved;
    } catch { reportError="تصویر گزارش این ماه بسته‌شده ناقص است؛ آمار جاری جایگزین آن نشده است. برای بازسازی گزارش، ماه باید با مجوز و ثبت علت بازگشایی شود."; }
  } else if(selectedMonth){
    report=await buildReport(d1,selectedMonth);
  }
  return { months: availableMonths, selectedMonth, report, reportError, closings: closings.results, history: history.results, permissions: { canClose: canManageMonthlyPlan(user) && await hasRolePermission(user, "monthly-closing", "approve") } };
}

export async function GET(request: Request) {
  try { const user = await requireSessionUser(request); if (!canReadMonthlyPlan(user)) return Response.json({error:"دسترسی گزارش برنامه ماهانه فعال نیست."},{status:403}); if (!await hasRolePermission(user, "monthly-closing", "view")) return Response.json({ error: "دسترسی گزارش ماهانه فعال نیست." }, { status: 403 }); const url = new URL(request.url); const d1 = getD1(); return Response.json(await responseData(d1, user, url.searchParams.get("month") || "")); }
  catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403}); return Response.json({ error: error instanceof Error && error.message === "AUTH_REQUIRED" ? "ابتدا وارد سامانه شوید." : "دریافت گزارش بستن ماه انجام نشد." }, { status: error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500 }); }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request); if (!canManageMonthlyPlan(user)) return Response.json({error:"دسترسی گزارش برنامه ماهانه فعال نیست."},{status:403}); if (!await hasRolePermission(user, "monthly-closing", "approve")) return Response.json({ error: "مجوز بستن یا بازگشایی ماه برای نقش شما فعال نیست." }, { status: 403 });
    const payload = await request.json() as Record<string, unknown>; const action = value(payload, "action"); const planMonth = value(payload, "planMonth"); const d1 = getD1();
    if (!planMonth) return Response.json({ error: "ماه برنامه مشخص نشده است." }, { status: 400 });
    const existing = await d1.prepare(`SELECT id, status FROM monthly_closings WHERE ${normalizeTextSql('plan_month')} = ?`).bind(latinDigits(planMonth).trim()).first<{ id: string; status: string }>();
    if (action === "close") {
      if (existing?.status === "closed") return Response.json({ error: "این ماه قبلاً بسته شده است." }, { status: 400 });
      if (!planMonthHasEnded(planMonth)) return Response.json({ error: "بستن ماه پیش از پایان آخرین روز همان ماه شمسی مجاز نیست." }, { status: 400 });
      const revision = await d1.prepare("SELECT revision FROM operation_revision WHERE id=1").first<{ revision: number }>();
      const report = await buildReport(d1, planMonth); if (!report.rows.length) return Response.json({ error: "برای این ماه برنامه یا آمار تولید ثبت نشده است." }, { status: 400 });
      if (!report.readyToClose) return Response.json({ error: `ماه قابل بستن نیست: ${report.blockers.pendingReceipt} بچ دریافت‌نشده، ${report.blockers.openCleanroom} درخواست کلین‌روم، ${report.blockers.openInjection} درخواست تزریق، ${report.blockers.pendingOutput} خروجی اعلام‌نشده و ${report.blockers.unresolvedSources} مصرف با منبع نامشخص باز است.` }, { status: 400 });
      const hasVariance = report.rows.some((row) => monthlyCloseHasVariance(row));
      const varianceNotes = value(payload, "varianceNotes"); if (hasVariance && !varianceNotes) return Response.json({ error: "برای اختلاف برنامه، تولید، بسته‌بندی یا محصول نهایی توضیح مغایرت ثبت کنید." }, { status: 400 });
      const id = existing?.id || `MCL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; const closeNo = `MC-${String(Date.now()).slice(-9)}-${crypto.randomUUID().slice(0,4)}`;
      const statements: D1PreparedStatement[] = existing ? [
        d1.prepare(`UPDATE monthly_closings SET close_no = ?, status = 'closed', snapshot_json = ?, notes = ?, variance_notes = ?,
          closed_by_user_id = ?, closed_by_name = ?, closed_at = CURRENT_TIMESTAMP, reopened_by_name = '', reopened_at = '', reopen_reason = '', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .bind(closeNo, JSON.stringify(report), value(payload, "notes"), varianceNotes, user.id, user.displayName, id),
      ] : [d1.prepare(`INSERT INTO monthly_closings (id, close_no, plan_month, status, snapshot_json, notes,
        variance_notes, closed_by_user_id, closed_by_name) VALUES (?, ?, ?, 'closed', ?, ?, ?, ?, ?)`)
        .bind(id, closeNo, planMonth, JSON.stringify(report), value(payload, "notes"), varianceNotes, user.id, user.displayName)];
      statements.unshift(d1.prepare(`SELECT CASE WHEN (SELECT revision FROM operation_revision WHERE id=1)=? AND NOT EXISTS(SELECT 1 FROM monthly_closings WHERE ${normalizeTextSql('plan_month')}=? AND status='closed') THEN 1 ELSE json('MONTH_CLOSE_CONFLICT') END`).bind(revision?.revision,latinDigits(planMonth).trim()));
      statements.push(
        d1.prepare(`INSERT INTO monthly_closing_history (id, closing_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'closed', ?, ?, ?)`).bind(`MCH-${crypto.randomUUID().slice(0, 10)}`, id, `ماه ${planMonth} بسته شد.${varianceNotes ? ` · مغایرت: ${varianceNotes}` : ""}`, user.id, user.displayName),
      ); await d1.batch(statements);
    } else if (action === "reopen") {
      if (!existing || existing.status !== "closed") return Response.json({ error: "ماه بسته‌شده برای بازگشایی پیدا نشد." }, { status: 400 }); const reason = value(payload, "reason"); if (!reason) return Response.json({ error: "علت بازگشایی الزامی است." }, { status: 400 });
      await d1.batch([
        d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM monthly_closings WHERE id=? AND status='closed') THEN 1 ELSE json('MONTH_CLOSE_CONFLICT') END`).bind(existing.id),
        d1.prepare(`UPDATE monthly_closings SET status = 'reopened', reopened_by_name = ?, reopened_at = CURRENT_TIMESTAMP,
          reopen_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(user.displayName, reason, existing.id),
        d1.prepare(`INSERT INTO monthly_closing_history (id, closing_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'reopened', ?, ?, ?)`).bind(`MCH-${crypto.randomUUID().slice(0, 10)}`, existing.id, reason, user.id, user.displayName),
      ]);
    } else return Response.json({ error: "عملیات بستن ماه شناخته نشد." }, { status: 400 });
    return Response.json(await responseData(d1, user, planMonth), { status: 201 });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 }); if (error instanceof Error && /MONTH_CLOSE_CONFLICT|malformed JSON|UNIQUE constraint failed: monthly_closings/.test(error.message)) return Response.json({error:"اطلاعات ماه هم‌زمان تغییر کرد؛ گزارش را تازه‌سازی و دوباره بررسی کنید."},{status:409}); const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED"; return Response.json({ error: unauthorized ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "عملیات بستن ماه انجام نشد." }, { status: unauthorized ? 401 : 500 }); }
}
