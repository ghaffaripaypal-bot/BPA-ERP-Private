import { ensureAuditSchema } from "../../../db/audit";
import { hasRolePermission, requireSessionUser } from "../../../db/auth";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "reports", "view")) return Response.json({ error: "دسترسی گزارش ممیزی برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = await ensureAuditSchema();
    const url = new URL(request.url);
    const area = String(url.searchParams.get("area") || "").trim();
    const rows = area
      ? await d1.prepare(`SELECT id, area, action, entity_type as entityType, entity_id as entityId, summary,
          before_data as beforeData, after_data as afterData, created_by_name as createdByName, created_at as createdAt
          FROM audit_events WHERE area = ? ORDER BY created_at DESC LIMIT 500`).bind(area).all()
      : await d1.prepare(`SELECT id, area, action, entity_type as entityType, entity_id as entityId, summary,
          before_data as beforeData, after_data as afterData, created_by_name as createdByName, created_at as createdAt
          FROM audit_events ORDER BY created_at DESC LIMIT 500`).all();
    return Response.json({ events: rows.results });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت تاریخچه ممیزی انجام نشد." }, { status });
  }
}
