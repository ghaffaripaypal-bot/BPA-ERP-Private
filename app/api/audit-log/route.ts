import { canMonitorModuleCancellations } from '../../lib/module-cancellation-state.mjs';
import {reportWireRows} from '../../lib/report-time.mjs';
import {canReadMonthlyPlan} from "../../lib/monthly-plan-policy.mjs";
import { ensureAuditSchema } from "../../../db/audit";
import { hasRolePermission, requireSessionUser } from "../../../db/auth";
import {auditInstantSql,auditPageQuery} from '../../lib/management-report-filters.mjs';

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "reports", "view")) return Response.json({ error: "دسترسی گزارش ممیزی برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = await ensureAuditSchema();
    const url = new URL(request.url);
    let query;
    try {query=auditPageQuery(url.searchParams);}catch(error){return Response.json({error:error instanceof Error?error.message:'فیلتر معتبر نیست.'},{status:400});}
    const scope=[
      canReadMonthlyPlan(user)?'':"entity_type NOT IN ('production_plan','production_plan_batch','monthly_closing')",
      canMonitorModuleCancellations(user)?'':"NOT(area='production' AND entity_type='module' AND action='cancel_record')",
    ].filter(Boolean).join(' AND ');
    // Filtering precedes pagination. Large before/after snapshots stay in the
    // operational audit store; this read-only list only needs its summary.
    const rows=await d1.prepare(`SELECT id,area,action,entity_type AS entityType,entity_id AS entityId,summary,
      created_by_name AS createdByName,created_at AS createdAt FROM audit_events ${query.where}${scope?`${query.where?' AND':' WHERE'} ${scope}`:''}
      ORDER BY ${auditInstantSql()} DESC,id DESC LIMIT ?`).bind(...query.args,query.size+1).all<{id:string;createdAt:string}>();
    const events=rows.results.slice(0,query.size),last=events.at(-1);
    // Options obey the same confidential-entity exclusion as every page/export.
    const options=!url.searchParams.has('cursor')?await d1.prepare(`SELECT DISTINCT area,created_by_name AS user FROM audit_events ${scope?'WHERE '+scope:''} ORDER BY area,created_by_name`).bind().all<{area:string;user:string}>():null;
    return Response.json({events:url.searchParams.get('report')==='1'?reportWireRows(events,['createdAt']):events,options:options?{areas:[...new Set(options.results.map(row=>row.area))],users:[...new Set(options.results.map(row=>row.user))]}:undefined,nextCursor:rows.results.length>query.size&&last?JSON.stringify([last.createdAt,last.id]):null},{headers:{'Cache-Control':'private, no-store'}});
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت تاریخچه ممیزی انجام نشد." }, { status });
  }
}
