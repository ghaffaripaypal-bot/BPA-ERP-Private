import {fullBackupHealth} from '../app/lib/full-backup-health.mjs';
import * as fullBackupJobs from '../deployment/node-host/full-backup-runs.mjs';
export {fullBackupJobs};
export type BackupBindings = { DB: D1Database; BPA_FILES?: R2Bucket };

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
  "full_backup_runs",
  "full_backup_destinations",
  "operation_revision",
  "production_calendar_months",
  "factory_users",
  "app_sessions",
  "role_permissions",
  "access_operation_grants",
  "user_permission_overrides",
  "access_subject_versions",
  "access_migration_markers",
  "api_tokens",
  "api_access_tokens",
  "pin_reset_tokens",
  "maintenance_reset_tokens",
  "maintenance_backup_history",
  "audit_events",
  "__drizzle_migrations",
  "drizzle_migrations",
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
    // A snapshot must describe one database state, not several independently committed reads.
    const results = await d1.batch(tables.map(table => d1.prepare(`SELECT * FROM ${quotedIdentifier(table)}`)));
    tables.forEach((table, index) => { data[table] = results[index]?.results || []; });
  } catch (error) {
    console.error("BACKUP_TABLE_BATCH_FAILED", error);
    throw new Error("BACKUP_TABLE_BATCH_FAILED");
  }
  return { system: "BPA ERP", format: "bpa-backup-v1", schemaVersion: 57, exportedAt: new Date().toISOString(), exportedBy, tables, data };
}

export function backupRecordCount(snapshot: BackupSnapshot) {
  return Object.values(snapshot.data).reduce((sum, rows) => sum + rows.length, 0);
}

export async function storeBackup(files: R2Bucket | undefined, snapshot: BackupSnapshot, kind: "manual" | "daily") {
  if (!files) throw new Error("BACKUP_R2_UNAVAILABLE");
  const day = snapshot.exportedAt.slice(0, 10);
  const suffix = kind === "daily" ? day : `${snapshot.exportedAt.replaceAll(":", "-").replace(".", "-")}-${crypto.randomUUID().slice(0, 8)}`;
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

async function listBackupPrefix(files: R2Bucket, prefix: string) {
  const objects = await listAll(files, prefix);
  return objects.sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime());
}

export async function listStoredBackups(files: R2Bucket) {
  const objects = [
    ...(await listBackupPrefix(files, "backups/daily/")),
    ...(await listBackupPrefix(files, "backups/manual/")),
  ];
  return objects.sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime());
}

async function retainBackupPrefix(files: R2Bucket, prefix: string, keep = 7) {
  const objects = await listBackupPrefix(files, prefix);
  const expired = objects.slice(Math.max(1, keep));
  if (expired.length) await files.delete(expired.map((object) => object.key));
  return { kept: Math.min(objects.length, Math.max(1, keep)), deleted: expired.length };
}

export async function retainLatestDailyBackups(files: R2Bucket, keep = 7) {
  return retainBackupPrefix(files, "backups/daily/", keep);
}

export async function retainLatestManualBackups(files: R2Bucket, keep = 7) {
  return retainBackupPrefix(files, "backups/manual/", keep);
}

export async function retainLatestBackups(files: R2Bucket, keep = 7, kind: "daily" | "manual") {
  return kind === "daily" ? retainLatestDailyBackups(files, keep) : retainLatestManualBackups(files, keep);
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
  await ensureBackupHistory(bindings.DB);
  try {
  const snapshot = await createBackupSnapshot(bindings.DB, "سامانه خودکار");
  const key = await storeBackup(bindings.BPA_FILES, snapshot, "daily");
  const retention = await retainLatestDailyBackups(bindings.BPA_FILES!, 7);
  await bindings.DB.prepare(`INSERT INTO maintenance_backup_history
    (id, action, file_name, schema_version, table_count, record_count, detail, created_by_user_id, created_by_name)
    VALUES (?, 'auto_export', ?, ?, ?, ?, ?, 'system', 'سامانه خودکار')`)
    .bind(`BKH-${crypto.randomUUID()}`, key, snapshot.schemaVersion, snapshot.tables.length, backupRecordCount(snapshot), `پشتیبان روزانهٔ سامانه؛ نگهداری ۷ نسخهٔ روزانه، جدا از پشتیبان‌های دستی؛ حذف‌شده: ${retention.deleted}`).run();
  return { key, ...retention };
  } catch(error) {
    // Never persist an exception string: it can contain private object paths.
    try {
      await bindings.DB.prepare(`INSERT INTO maintenance_backup_history (id,action,detail,created_by_user_id,created_by_name)
        VALUES (?, 'auto_export_failed', 'تهیه، ذخیره یا تکمیل نگهداری پشتیبان خودکار کامل نشد؛ بررسی نتیجهٔ ذخیره لازم است.', 'system', 'سامانه خودکار')`).bind(`BKH-${crypto.randomUUID()}`).run();
      await monitorBackup(bindings.DB);
    } catch {console.error('BACKUP_FAILURE_REPORT_FAILED');}
    throw error;
  }
}

export async function readBackupHealth(d1:D1Database,now=new Date()) {
  const present=await d1.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='table' AND name IN ('full_backup_runs','full_backup_destinations')").first<{n:number}>();
  if(present?.n!==2)return fullBackupHealth([],now);
  // Independent of archive, file store, legacy JSON and Google Drive availability.
  const rows=await d1.prepare(`SELECT r.id,r.status,r.started_at AS startedAt,r.finished_at AS finishedAt,
    r.replica_required AS replicaRequired,r.bytes,r.table_count AS tableCount,r.record_count AS recordCount,r.object_count AS objectCount,
    CASE WHEN p.status='verified' THEN 1 ELSE 0 END AS primaryVerified,
    CASE WHEN g.status='verified' THEN 1 ELSE 0 END AS driveVerified,g.status AS driveStatus,r.error_code AS errorCode
    FROM full_backup_runs r LEFT JOIN full_backup_destinations p ON p.run_id=r.id AND p.destination='primary'
    LEFT JOIN full_backup_destinations g ON g.run_id=r.id AND g.destination='drive'
    WHERE r.id IN (SELECT id FROM full_backup_runs ORDER BY started_at DESC,id DESC LIMIT 1)
      OR r.id IN (SELECT id FROM full_backup_runs WHERE status='succeeded' ORDER BY finished_at DESC LIMIT 1)
      OR r.id IN (SELECT id FROM full_backup_runs WHERE status='failed' ORDER BY finished_at DESC LIMIT 1)`)
    .all<{id:string;status:string;startedAt:string;finishedAt:string;replicaRequired:number;bytes:number;tableCount:number;recordCount:number;objectCount:number;primaryVerified:number;driveVerified:number;driveStatus:string;errorCode:string}>();
  return fullBackupHealth(rows.results,now);
}

export async function monitorBackup(d1:D1Database,now=new Date()) {
  const health=await readBackupHealth(d1,now);
  if(!['failed','overdue'].includes(health.status))return health;
  if(health.status==='failed'){await fullBackupJobs.notifyFullBackupFailure(d1,health.lastFailedRunId);return health;}
  await d1.prepare(`INSERT OR IGNORE INTO user_notifications (id,dedupe_key,user_id,title,detail,target_view)
    SELECT ?,?,'usr-milad-zamani','نیاز به بررسی پشتیبان خودکار',?,'backup'
    WHERE EXISTS (SELECT 1 FROM factory_users WHERE id='usr-milad-zamani' AND is_active=1)`)
    .bind(`NOTIF-${crypto.randomUUID()}`,`full-backup-overdue:${health.expectedAt||health.latestRunId}`,health.message).run();
  return health;
}
