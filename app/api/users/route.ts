import { getD1 } from "../../../db";

const users = [
  ["usr-milad-zamani", "milad.zamani", "میلاد زمانی", "مدیر تولید"],
  ["usr-yazdan", "yazdan", "آقای یزدان", "سرپرست تولید"],
  ["usr-arefnia", "arefnia", "آقای عارف‌نیا", "سرپرست تزریق"],
  ["usr-abdoli", "abdoli", "خانم عبدلی", "سرپرست QC"],
  ["usr-karimi", "karimi", "خانم کریمی", "مسئول QC"],
  ["usr-ghavamzadeh", "ghavamzadeh", "خانم قوام‌زاده", "سرپرست انبارها"],
  ["usr-vahedi", "vahedi", "خانم واحدی", "مسئول انبار کلین‌روم"],
  ["usr-danesh", "danesh", "خانم دانش", "مسئول واحد بسته‌بندی"],
  ["usr-azizi", "azizi", "خانم عزیزی", "کمک‌سرپرست تولید"],
] as const;

async function ensureUsers() {
  const d1 = getD1();
  await d1.prepare(`CREATE TABLE IF NOT EXISTS factory_users (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    role_title TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await d1.batch(users.map((user) => d1.prepare(`INSERT OR IGNORE INTO factory_users
    (id, username, display_name, role_title, is_active) VALUES (?, ?, ?, ?, 1)`).bind(...user)));
  return d1;
}

export async function GET() {
  try {
    const d1 = await ensureUsers();
    const result = await d1.prepare(`SELECT id, username, display_name as displayName,
      role_title as roleTitle, is_active as isActive
      FROM factory_users WHERE is_active = 1 ORDER BY rowid`).all();
    return Response.json({ users: result.results });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "خطا در دریافت کاربران" }, { status: 500 });
  }
}
