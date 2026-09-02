import { getD1 } from "../../../db";
import { getRuntimeD1, runtimeSchemaErrorMessage } from "../../../db/runtime-schema";
import { requireSessionUser } from "../../../db/auth";

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS user_notifications (
      id TEXT PRIMARY KEY NOT NULL, dedupe_key TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
      title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', target_view TEXT NOT NULL DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0, read_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created ON user_notifications(user_id, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS quality_releases (
      id TEXT PRIMARY KEY NOT NULL, release_no TEXT NOT NULL UNIQUE, source_type TEXT NOT NULL, source_record_id TEXT NOT NULL,
      target_warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'عدد', quantity REAL NOT NULL,
      lot_number TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending_qc', qc_by_user_id TEXT NOT NULL DEFAULT '',
      qc_by_name TEXT NOT NULL DEFAULT '', qc_comment TEXT NOT NULL DEFAULT '', qc_at TEXT NOT NULL DEFAULT '',
      received_by_user_id TEXT NOT NULL DEFAULT '', received_by_name TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
  ]);
  return d1;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const d1 = getRuntimeD1();
    const notifications = await d1.prepare(`SELECT id, title, detail, target_view as targetView, is_read as isRead,
      read_at as readAt, created_at as createdAt FROM user_notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`).bind(user.id).all();
    return Response.json({ notifications: notifications.results });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: runtimeSchemaErrorMessage(error, "دریافت اعلان‌ها انجام نشد.") }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const d1 = await ensureSchema();
    if (payload.action === "read-all") await d1.prepare("UPDATE user_notifications SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND is_read = 0").bind(user.id).run();
    else if (payload.action === "read" && String(payload.id ?? "")) await d1.prepare("UPDATE user_notifications SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?").bind(String(payload.id), user.id).run();
    else return Response.json({ error: "عملیات اعلان شناخته نشد." }, { status: 400 });
    const notifications = await d1.prepare(`SELECT id, title, detail, target_view as targetView, is_read as isRead,
      read_at as readAt, created_at as createdAt FROM user_notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`).bind(user.id).all();
    return Response.json({ notifications: notifications.results });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "ثبت وضعیت اعلان انجام نشد." }, { status: 500 });
  }
}
