import { env } from "cloudflare:workers";
import { getD1 } from "../../../../db";
import { writeAudit } from "../../../../db/audit";
import { hasRolePermission, requireSessionUser } from "../../../../db/auth";
import { backupRecordCount, createBackupSnapshot, listBackupTables, listStoredBackups, retainLatestBackups, storeBackup, type BackupSnapshot } from "../../../../db/backups";

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS maintenance_reset_tokens (
      id TEXT PRIMARY KEY NOT NULL, token_hash TEXT NOT NULL UNIQUE, requested_by_user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL, used_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS maintenance_backup_history (
      id TEXT PRIMARY KEY NOT NULL, action TEXT NOT NULL, file_name TEXT NOT NULL DEFAULT '',
      schema_version INTEGER NOT NULL DEFAULT 0, table_count INTEGER NOT NULL DEFAULT 0,
      record_count INTEGER NOT NULL DEFAULT 0, detail TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_maintenance_backup_history_created ON maintenance_backup_history(created_at)"),
  ]);
  return d1;
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function history(d1: D1Database) {
  const result = await d1.prepare(`SELECT id, action, file_name as fileName, schema_version as schemaVersion,
    table_count as tableCount, record_count as recordCount, detail, created_by_name as createdByName,
    created_at as createdAt FROM maintenance_backup_history ORDER BY created_at DESC LIMIT 30`).all();
  return result.results;
}

type BackupHistoryRow = {
  id: string;
  action: string;
  fileName: string;
  schemaVersion: number;
  tableCount: number;
  recordCount: number;
  detail: string;
  createdByName: string;
  createdAt: string;
};

async function storedBackupHistory(d1: D1Database, files?: R2Bucket) {
  if (!files) {
    return ((await history(d1)) as BackupHistoryRow[])
      .filter((row) => row.action === "export" || row.action === "auto_export")
      .slice(0, 7);
  }
  await retainLatestBackups(files, 7);
  const objects = (await listStoredBackups(files)).slice(0, 7);
  const saved = await d1.prepare(`SELECT id, action, file_name as fileName, schema_version as schemaVersion,
    table_count as tableCount, record_count as recordCount, detail, created_by_name as createdByName,
    created_at as createdAt FROM maintenance_backup_history
    WHERE action IN ('export', 'auto_export') ORDER BY created_at DESC LIMIT 100`).all<BackupHistoryRow>();
  const savedByFile = new Map<string, BackupHistoryRow>();
  for (const row of saved.results) if (!savedByFile.has(row.fileName)) savedByFile.set(row.fileName, row);

  return Promise.all(objects.map(async (object): Promise<BackupHistoryRow> => {
    const matched = savedByFile.get(object.key);
    const metadata = object.customMetadata || {};
    let schemaVersion = matched?.schemaVersion ?? Number(metadata.schemaVersion || 0);
    let tableCount = matched?.tableCount ?? Number(metadata.tableCount || 0);
    let recordCount = matched?.recordCount ?? Number(metadata.recordCount || 0);
    if (!matched && !metadata.tableCount) {
      try {
        const stored = await files.get(object.key);
        if (stored) {
          const snapshot = JSON.parse(await stored.text()) as BackupSnapshot;
          if (snapshot.system === "BPA ERP" && snapshot.format === "bpa-backup-v1") {
            schemaVersion = snapshot.schemaVersion;
            tableCount = snapshot.tables.length;
            recordCount = backupRecordCount(snapshot);
          }
        }
      } catch (error) {
        console.error("BACKUP_METADATA_READ_FAILED", object.key, error);
      }
    }
    const daily = object.key.startsWith("backups/daily/");
    return {
      id: matched?.id || `R2-${object.key}`,
      action: daily ? "auto_export" : "export",
      fileName: object.key,
      schemaVersion,
      tableCount,
      recordCount,
      detail: matched?.detail || (daily ? "نسخه خودکار موجود در فضای خصوصی R2" : "نسخه دستی موجود در فضای خصوصی R2"),
      createdByName: matched?.createdByName || (daily ? "سامانه خودکار" : "مدیر سامانه"),
      createdAt: matched?.createdAt || metadata.exportedAt || object.uploaded.toISOString(),
    };
  }));
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "backup", "view")) return Response.json({ error: "دسترسی پشتیبان‌گیری برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = await ensureSchema();
    const url = new URL(request.url); const action = url.searchParams.get("action");
    if (!action) {
      const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
      return Response.json({ history: await storedBackupHistory(d1, files) });
    }
    if (action === "stored") {
      const key = String(url.searchParams.get("key") || "");
      if (!/^backups\/(daily|manual)\/[a-zA-Z0-9._:-]+\.json$/.test(key)) return Response.json({ error: "مسیر نسخه پشتیبان معتبر نیست." }, { status: 400 });
      const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
      if (!files) return Response.json({ error: "فضای پشتیبان در دسترس نیست." }, { status: 503 });
      const object = await files.get(key); if (!object) return Response.json({ error: "نسخه انتخاب‌شده در فضای پشتیبان پیدا نشد." }, { status: 404 });
      const backup = JSON.parse(await object.text()) as { system?: string; format?: string };
      if (backup.system !== "BPA ERP" || backup.format !== "bpa-backup-v1") return Response.json({ error: "نسخه ذخیره‌شده معتبر نیست." }, { status: 400 });
      const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
      await d1.prepare(`INSERT INTO maintenance_reset_tokens (id, token_hash, requested_by_user_id, expires_at)
        VALUES (?, ?, ?, datetime('now', '+30 minutes'))`).bind(`RST-${crypto.randomUUID()}`, await digest(token), user.id).run();
      return Response.json({ backup, fileName: key, resetToken: token, history: await storedBackupHistory(d1, files) });
    }
    if (action !== "export") return Response.json({ error: "عملیات معتبر نیست." }, { status: 400 });
    if (!await hasRolePermission(user, "backup", "record")) return Response.json({ error: "اجازه ساخت نسخه پشتیبان برای نقش شما فعال نیست." }, { status: 403 });
    const backup = await createBackupSnapshot(d1, user.displayName);
    const recordCount = backupRecordCount(backup);
    const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
    const fileName = `BPA-ERP-backup-${backup.exportedAt.slice(0, 10)}.json`;
    let storedKey = "";
    const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
    try {
      storedKey = await storeBackup(files, backup, "manual");
      if (files) await retainLatestBackups(files, 7);
    }
    catch (storageError) { console.error("MANUAL_BACKUP_R2_FAILED", storageError); }
    await d1.batch([
      d1.prepare(`INSERT INTO maintenance_reset_tokens (id, token_hash, requested_by_user_id, expires_at)
        VALUES (?, ?, ?, datetime('now', '+30 minutes'))`).bind(`RST-${crypto.randomUUID()}`, await digest(token), user.id),
      d1.prepare(`INSERT INTO maintenance_backup_history
        (id, action, file_name, schema_version, table_count, record_count, detail, created_by_user_id, created_by_name)
        VALUES (?, 'export', ?, ?, ?, ?, 'پشتیبان کامل داده و تعاریف؛ بدون حساب‌ها و رمزها', ?, ?)`)
        .bind(`BKH-${crypto.randomUUID()}`, storedKey || fileName, backup.schemaVersion, backup.tables.length, recordCount, user.id, user.displayName),
    ]);
    await writeAudit(user, { area: "system", action: "backup_export", entityType: "backup", summary: `پشتیبان شامل ${recordCount} رکورد دریافت شد` });
    return Response.json({ backup, fileName, resetToken: token, history: await storedBackupHistory(d1, files) });
  } catch (error) {
    console.error("MANUAL_BACKUP_FAILED", error);
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "تهیه پشتیبان انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "backup", "approve")) return Response.json({ error: "اجازه بازیابی نسخه پشتیبان برای نقش شما فعال نیست." }, { status: 403 });
    const payload = await request.json() as Record<string, unknown>;
    if (String(payload.action || "") !== "restore") return Response.json({ error: "عملیات معتبر نیست." }, { status: 400 });
    if (String(payload.confirmation || "").trim() !== "بازیابی BPA") return Response.json({ error: "عبارت تأیید دقیق وارد نشده است." }, { status: 400 });
    const backup = payload.backup as { system?: string; format?: string; schemaVersion?: number; data?: Record<string, unknown[]> } | undefined;
    if (!backup || backup.system !== "BPA ERP" || backup.format !== "bpa-backup-v1" || !backup.data) return Response.json({ error: "فایل، پشتیبان معتبر BPA ERP نیست." }, { status: 400 });
    const d1 = await ensureSchema();
    const token = String(payload.resetToken || "");
    const stored = await d1.prepare(`SELECT id FROM maintenance_reset_tokens WHERE token_hash = ? AND requested_by_user_id = ?
      AND used_at = '' AND expires_at > CURRENT_TIMESTAMP LIMIT 1`).bind(await digest(token), user.id).first<{ id: string }>();
    if (!stored) return Response.json({ error: "ابتدا از وضعیت فعلی پشتیبان بگیرید؛ مجوز بازیابی ۳۰ دقیقه اعتبار دارد." }, { status: 400 });
    const allowed = new Set(await listBackupTables(d1));
    const entries = Object.entries(backup.data).filter(([table, rows]) => allowed.has(table) && Array.isArray(rows));
    const totalRows = entries.reduce((sum, [, rows]) => sum + rows.length, 0);
    if (totalRows > 15000) return Response.json({ error: "فایل بیش از سقف ۱۵۰۰۰ رکورد این نسخه است." }, { status: 400 });
    const prepared: Array<{ table: string; rows: Record<string, unknown>[]; columns: string[] }> = [];
    for (const [table, rawRows] of entries) {
      const info = await d1.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
      const allowedColumns = new Set(info.results.map((row) => row.name));
      const rows = rawRows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object" && !Array.isArray(row));
      const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row)))).filter((column) => allowedColumns.has(column));
      prepared.push({ table, rows, columns });
    }
    for (const { table, rows, columns } of prepared) {
      await d1.prepare(`DELETE FROM ${table}`).run();
      if (!rows.length || !columns.length) continue;
      for (let offset = 0; offset < rows.length; offset += 40) {
        await d1.batch(rows.slice(offset, offset + 40).map((row) => d1.prepare(
          `INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`
        ).bind(...columns.map((column) => row[column] ?? null))));
      }
    }
    await d1.batch([
      d1.prepare("UPDATE maintenance_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?").bind(stored.id),
      d1.prepare(`INSERT INTO maintenance_backup_history
        (id, action, file_name, schema_version, table_count, record_count, detail, created_by_user_id, created_by_name)
        VALUES (?, 'restore', ?, ?, ?, ?, 'بازیابی فایل پشتیبان پس از دریافت نسخه ایمنی فعلی', ?, ?)`)
        .bind(`BKH-${crypto.randomUUID()}`, String(payload.fileName || "backup.json").slice(0, 180), Number(backup.schemaVersion || 0), prepared.length, totalRows, user.id, user.displayName),
    ]);
    await writeAudit(user, { area: "system", action: "backup_restore", entityType: "backup", summary: `${totalRows} رکورد از فایل پشتیبان بازیابی شد` });
    return Response.json({
      restored: true,
      tableCount: prepared.length,
      recordCount: totalRows,
      history: await storedBackupHistory(d1, (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES),
    });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "بازیابی فایل انجام نشد؛ داده فعلی را تغییر ندهید و فایل را بررسی کنید." }, { status });
  }
}
