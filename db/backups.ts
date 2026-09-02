export type BackupBindings = { DB: D1Database; BPA_FILES?: R2Bucket };

// Emergency D1 read hotfix: retain the cron and backup implementation, but do
// not allow the scheduled full-table export to consume the daily read budget.
export const AUTOMATIC_D1_BACKUP_ENABLED = false;

export type BackupSnapshot = {
  system: "BPA ERP";
  format: "bpa-backup-v1";
  schemaVersion: number;
  exportedAt: string;
  exportedBy: string;
  tables: string[];
  data: Record<string, unknown[]>;
};

const protectedTables = new Set([
  "factory_users",
  "app_sessions",
  "role_permissions",
  "api_tokens",
  "api_access_tokens",
  "pin_reset_tokens",
  "maintenance_reset_tokens",
  "maintenance_backup_history",
  "audit_events",
]);

function quotedIdentifier(value: string) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)) throw new Error(`BACKUP_TABLE_INVALID:${value}`);
  return `"${value}"`;
}

export async function listBackupTables(d1: D1Database) {
  const rows = await d1.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'd1_%' ORDER BY name").all<{ name: string }>();
  return rows.results.map((row) => row.name).filter((name) => !name.startsWith("_cf_") && !protectedTables.has(name));
}

export async function createBackupSnapshot(d1: D1Database, exportedBy: string): Promise<BackupSnapshot> {
  const tables = await listBackupTables(d1);
  const data: Record<string, unknown[]> = {};
  try {
    // Keep each D1 response below Worker/D1 payload limits while retaining a low subrequest count.
    const batchSize = 10;
    for (let offset = 0; offset < tables.length; offset += batchSize) {
      const tableChunk = tables.slice(offset, offset + batchSize);
      const results = await d1.batch(tableChunk.map((table) => d1.prepare(`SELECT * FROM ${quotedIdentifier(table)}`)));
      tableChunk.forEach((table, index) => { data[table] = results[index]?.results || []; });
    }
  } catch (error) {
    console.error("BACKUP_TABLE_BATCH_FAILED", error);
    throw new Error("BACKUP_TABLE_BATCH_FAILED");
  }
  return { system: "BPA ERP", format: "bpa-backup-v1", schemaVersion: 38, exportedAt: new Date().toISOString(), exportedBy, tables, data };
}

export function backupRecordCount(snapshot: BackupSnapshot) {
  return Object.values(snapshot.data).reduce((sum, rows) => sum + rows.length, 0);
}

export async function storeBackup(files: R2Bucket | undefined, snapshot: BackupSnapshot, kind: "manual" | "daily") {
  if (!files) throw new Error("BACKUP_R2_UNAVAILABLE");
  const day = snapshot.exportedAt.slice(0, 10);
  const suffix = kind === "daily" ? day : snapshot.exportedAt.replaceAll(":", "-").replace(".", "-");
  const key = `backups/${kind}/${suffix}.json`;
  await files.put(key, JSON.stringify(snapshot), {
    httpMetadata: { contentType: "application/json; charset=utf-8", contentDisposition: `attachment; filename="BPA-ERP-${kind}-${day}.json"` },
    customMetadata: {
      system: "BPA ERP",
      format: snapshot.format,
      kind,
      exportedAt: snapshot.exportedAt,
      schemaVersion: String(snapshot.schemaVersion),
      tableCount: String(snapshot.tables.length),
      recordCount: String(backupRecordCount(snapshot)),
    },
  });
  return key;
}

async function listAll(files: R2Bucket, prefix: string) {
  const objects: R2Object[] = [];
  let cursor: string | undefined;
  do {
    const page = await files.list({ prefix, cursor, include: ["customMetadata"] });
    objects.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return objects;
}

export async function listStoredBackups(files: R2Bucket) {
  const objects = [
    ...(await listAll(files, "backups/daily/")),
    ...(await listAll(files, "backups/manual/")),
  ];
  return objects.sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime());
}

export async function retainLatestBackups(files: R2Bucket, keep = 7) {
  const objects = await listStoredBackups(files);
  const expired = objects.slice(Math.max(1, keep));
  if (expired.length) await files.delete(expired.map((object) => object.key));
  return { kept: Math.min(objects.length, Math.max(1, keep)), deleted: expired.length };
}

export async function retainLatestDailyBackups(files: R2Bucket, keep = 7) {
  return retainLatestBackups(files, keep);
}

async function ensureBackupHistory(d1: D1Database) {
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS maintenance_backup_history (
      id TEXT PRIMARY KEY NOT NULL, action TEXT NOT NULL, file_name TEXT NOT NULL DEFAULT '',
      schema_version INTEGER NOT NULL DEFAULT 0, table_count INTEGER NOT NULL DEFAULT 0,
      record_count INTEGER NOT NULL DEFAULT 0, detail TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_maintenance_backup_history_created ON maintenance_backup_history(created_at)"),
  ]);
}

export async function runDailyBackup(bindings: BackupBindings) {
  if (!AUTOMATIC_D1_BACKUP_ENABLED) {
    console.warn("DAILY_BACKUP_TEMPORARILY_DISABLED");
    return { skipped: true as const, reason: "emergency-d1-read-hotfix" };
  }
  await ensureBackupHistory(bindings.DB);
  const snapshot = await createBackupSnapshot(bindings.DB, "سامانه خودکار");
  const key = await storeBackup(bindings.BPA_FILES, snapshot, "daily");
  const retention = await retainLatestBackups(bindings.BPA_FILES!, 7);
  await bindings.DB.prepare(`INSERT INTO maintenance_backup_history
    (id, action, file_name, schema_version, table_count, record_count, detail, created_by_user_id, created_by_name)
    VALUES (?, 'auto_export', ?, ?, ?, ?, ?, 'system', 'سامانه خودکار')`)
    .bind(`BKH-${crypto.randomUUID()}`, key, snapshot.schemaVersion, snapshot.tables.length, backupRecordCount(snapshot), `پشتیبان روزانه R2؛ نگهداری مجموعاً ۷ نسخه دستی و خودکار؛ حذف‌شده: ${retention.deleted}`).run();
  return { key, ...retention };
}
