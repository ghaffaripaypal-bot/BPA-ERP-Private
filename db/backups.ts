import {DAILY_FULL_BACKUP_LIMIT,fullBackupHealth,listSuccessfulDailyBackupReceipts} from '../app/lib/full-backup-health.mjs';
import * as fullBackupRuns from '../deployment/node-host/full-backup-runs.mjs';
export const fullBackupJobs = {...fullBackupRuns, DAILY_FULL_BACKUP_LIMIT, listSuccessfulDailyBackupReceipts};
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

type BackupHeader = Omit<BackupSnapshot, 'data'>;
function backupHeader(tables: string[], exportedBy: string): BackupHeader {
  return {system:"BPA ERP",format:"bpa-backup-v1",schemaVersion:57,exportedAt:new Date().toISOString(),exportedBy,tables};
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
  return {...backupHeader(tables,exportedBy),data};
}

export function backupRecordCount(snapshot: BackupSnapshot) {
  return Object.values(snapshot.data).reduce((sum, rows) => sum + rows.length, 0);
}

type BackupKind = "manual" | "daily";
type BackupReader = D1Database & { iterateBackupRows(table:string): Iterable<unknown> };
type HostBackupDatabase = D1Database & { withBackupReader?<T>(work:(db:BackupReader)=>Promise<T>):Promise<T> };
type BackupPutOptions = NonNullable<Parameters<R2Bucket["put"]>[2]>;
type HostStreamingStore = R2Bucket & {supportsStreamingUploads:true;put(key:string,body:ReadableStream<Uint8Array>,options:BackupPutOptions):Promise<unknown>};
function streamingStore(files:R2Bucket|undefined):files is HostStreamingStore {
  return Boolean((files as (R2Bucket & {supportsStreamingUploads?:boolean})|undefined)?.supportsStreamingUploads);
}
function* jsonParts(header:BackupHeader,rows:(table:string)=>Iterable<unknown>){
  yield JSON.stringify(header).slice(0,-1)+',"data":{';
  for(const [index,name] of header.tables.entries()){
    yield (index?',':'')+JSON.stringify(name)+':[';
    let first=true;
    for(const row of rows(name)){
      yield (first?'':',')+JSON.stringify(row);
      first=false;
    }
    yield ']';
  }
  yield '}}';
}
function backupBody(header:BackupHeader,rows:(table:string)=>Iterable<unknown>){
  const parts=jsonParts(header,rows),encoder=new TextEncoder();
  return new ReadableStream<Uint8Array>({
    pull(controller){
      let chunk='';
      while(chunk.length<32*1024){
        const next=parts.next();
        if(next.done){if(chunk)controller.enqueue(encoder.encode(chunk));controller.close();return;}
        chunk+=next.value;
      }
      controller.enqueue(encoder.encode(chunk));
    },
    cancel(){parts.return(undefined);}
  });
}
async function putBackup(files:R2Bucket|undefined,snapshot:BackupHeader,kind:BackupKind,recordCount:number,body:ReadableStream<Uint8Array>|string){
  if(!files)throw Error('BACKUP_R2_UNAVAILABLE');
  const day = snapshot.exportedAt.slice(0, 10);
  const suffix = kind === "daily" ? day : `${snapshot.exportedAt.replaceAll(":", "-").replace(".", "-")}-${crypto.randomUUID().slice(0, 8)}`;
  const key = `backups/${kind}/${suffix}.json`;
  const options:BackupPutOptions = {
    httpMetadata: { contentType: "application/json; charset=utf-8", contentDisposition: `attachment; filename="BPA-ERP-${kind}-${day}.json"` },
    customMetadata: {
      system: "BPA ERP",
      format: snapshot.format,
      kind,
      exportedAt: snapshot.exportedAt,
      schemaVersion: String(snapshot.schemaVersion),
      tableCount: String(snapshot.tables.length),
      recordCount: String(recordCount),
    },
  };
  if(typeof body==='string')await files.put(key,body,options);
  else if(streamingStore(files)){
    try{await files.put(key,body,options);}
    finally{if(!body.locked)await body.cancel();}
  }
  else throw Error('BACKUP_STREAM_STORE_UNAVAILABLE');
  return key;
}

export async function storeBackup(files:R2Bucket|undefined,snapshot:BackupSnapshot,kind:BackupKind){
  const {data,...header}=snapshot;
  const body=streamingStore(files)?backupBody(header,name=>data[name]):JSON.stringify(snapshot);
  return putBackup(files,header,kind,backupRecordCount(snapshot),body);
}

async function exportDailyJson(bindings:BackupBindings){
  const db=bindings.DB as HostBackupDatabase,files=bindings.BPA_FILES;
  if(db.withBackupReader&&streamingStore(files)){
    return db.withBackupReader(async reader=>{
      const tables=await listBackupTables(reader),header=backupHeader(tables,"سامانه خودکار");
      let recordCount=0;
      for(const name of tables){
        const row=await reader.prepare(`SELECT COUNT(*) AS n FROM ${quotedIdentifier(name)}`).first<{n:number}>();
        if(!row)throw Error('BACKUP_COUNT_FAILED');
        recordCount+=row.n;
      }
      const key=await putBackup(files,header,"daily",recordCount,backupBody(header,name=>reader.iterateBackupRows(name)));
      return {header,recordCount,key};
    });
  }
  const header=await createBackupSnapshot(db,"سامانه خودکار");
  return {header,recordCount:backupRecordCount(header),key:await storeBackup(files,header,"daily")};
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

export async function runDailyBackup(bindings: BackupBindings, failureHistoryId: string = `BKH-${crypto.randomUUID()}`) {
  try {
  const {header,recordCount,key}=await exportDailyJson(bindings);
  const retention = await retainLatestDailyBackups(bindings.BPA_FILES!, 7);
  await bindings.DB.prepare(`INSERT INTO maintenance_backup_history
    (id, action, file_name, schema_version, table_count, record_count, detail, created_by_user_id, created_by_name)
    VALUES (?, 'auto_export', ?, ?, ?, ?, ?, 'system', 'سامانه خودکار')`)
    .bind(`BKH-${crypto.randomUUID()}`, key, header.schemaVersion, header.tables.length, recordCount, `پشتیبان روزانهٔ سامانه؛ نگهداری ۷ نسخهٔ روزانه، جدا از پشتیبان‌های دستی؛ حذف‌شده: ${retention.deleted}`).run();
  return { key, ...retention };
  } catch(error) {
    // Never persist an exception string: it can contain private object paths.
    try {
      await bindings.DB.prepare(`INSERT OR IGNORE INTO maintenance_backup_history (id,action,detail,created_by_user_id,created_by_name)
        VALUES (?, 'auto_export_failed', 'تهیه، ذخیره یا تکمیل نگهداری پشتیبان خودکار کامل نشد؛ بررسی نتیجهٔ ذخیره لازم است.', 'system', 'سامانه خودکار')`).bind(failureHistoryId).run();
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
