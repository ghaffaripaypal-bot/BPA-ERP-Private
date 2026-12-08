import {isSystemOwner} from '../../../lib/system-access.mjs';
import {ownerAccountId} from '../../../lib/factory-hr-approval.mjs';
import {DAILY_FULL_BACKUP_LIMIT,listFullBackupArtifacts,findFullBackupDownload,listVerifiedLiaraDailyArchives} from '../../../lib/backup-artifact-catalog.mjs';
import {canManageMonthlyPlan} from "../../../lib/monthly-plan-policy.mjs";
import {ensureMaintenanceResetTokenSchema} from "../../../lib/maintenance-reset-snapshot.mjs";
import {tehranDay} from "../../../lib/daily-work-report.mjs";
import {reportInstantIso} from "../../../lib/report-time.mjs";
import { env } from "cloudflare:workers";
import { getD1 } from "../../../../db";
import { writeAudit } from "../../../../db/audit";
import { hasRolePermission, requireSessionUser } from "../../../../db/auth";
import { backupRecordCount, createBackupSnapshot, listBackupTables, retainLatestBackups, storeBackup, readBackupHealth } from "../../../../db/backups";
import { BackupValidationError, prepareBackupRestore } from "../../../lib/backup-restore-plan.mjs";

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS maintenance_reset_tokens (
      id TEXT PRIMARY KEY NOT NULL, token_hash TEXT NOT NULL UNIQUE, requested_by_user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL, used_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      snapshot_json TEXT NOT NULL DEFAULT ''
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
  await ensureMaintenanceResetTokenSchema(d1);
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
  metadataUnknown?: boolean;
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

async function storedBackupHistory(d1: D1Database, _files?: R2Bucket) {
  // The durable index is authoritative for listing; a store outage must not hide history.
  const rows=((await history(d1)) as BackupHistoryRow[]).filter(row=>row.action==='export'||row.action==='auto_export');
  return rows.map(row=>({...row,bytes:null,artifactKind:'legacy-local-json'}));
}

type FullBackupRow = {
  id: string;
  fileName: string;
  kind: string;
  createdAt: string;
  bytes: number;
  downloadAvailable: boolean;
};
type BackupReader = {
  read: (key: string) => Promise<Uint8Array>;
  size?: (key: string) => Promise<number | null>;
};

function backupReader() {
  return (env as unknown as {BPA_BACKUP_READER?: BackupReader}).BPA_BACKUP_READER;
}

async function liaraRecoveryBackups(rows: FullBackupRow[], canDownload: boolean, now = new Date()) {
  const nowIso = now.toISOString();
  const today = tehranDay(now);
  const thirdDay = new Date(today + 'T00:00:00Z');
  thirdDay.setUTCDate(thirdDay.getUTCDate() - 2);
  const firstDay = thirdDay.toISOString().slice(0, 10);
  const sorted = rows.flatMap(row => {
    const key = /^full\/production\/(daily|predeploy|manual)-[a-zA-Z0-9._-]+\.bpaenc$/.exec(row.fileName);
    if (!key || row.kind !== (key[1] === 'predeploy' ? 'predeployment' : key[1])) return [];
    const iso = reportInstantIso(row.createdAt);
    if (!iso) return [];
    if (row.kind === 'daily') return iso <= nowIso ? [{...row, createdAt: iso}] : [];
    const day = tehranDay(new Date(iso));
    return day >= firstDay && day <= today ? [{...row, createdAt: iso}] : [];
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const seenFiles = new Set<string>();
  const candidates = sorted.filter(({fileName}) => {
    if (seenFiles.has(fileName)) return false;
    seenFiles.add(fileName);
    return true;
  });

  const size = backupReader()?.size;
  const sizes = new Map<string, number | null>();
  if (size && candidates.length) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(candidates.map(async row => {
        try { sizes.set(row.fileName, await size(row.fileName)); }
        catch { /* Leave unverified; other candidates can still be shown. */ }
      })),
      new Promise<void>(resolve => { timer = setTimeout(resolve, 1400); }),
    ]);
    clearTimeout(timer);
  }
  let dailyCount = 0;
  let storageUnavailable = false;
  const fullHistory = candidates.flatMap(row => {
    const daily = row.kind === 'daily';
    const storedBytes = sizes.get(row.fileName);
    if (storedBytes === null || (daily && dailyCount === DAILY_FULL_BACKUP_LIMIT)) return [];
    const available = typeof storedBytes === 'number' && storedBytes === row.bytes && row.downloadAvailable;
    if (!available) storageUnavailable = true;
    if (daily && !available) return [];
    if (daily) dailyCount++;
    return [{...row, downloadAvailable: available && canDownload}];
  });
  return {fullHistory, storageUnavailable};
}

async function releaseBackupReceipts() {
  const source = (env as unknown as {
    BPA_BACKUP_RECEIPTS?: {list: () => Promise<Array<FullBackupRow & {sha256?: string}>>};
  }).BPA_BACKUP_RECEIPTS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const receipts = await Promise.race([
      Promise.resolve().then(() => source?.list() || []),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('BACKUP_RECEIPTS_TIMEOUT')), 8000);
      }),
    ]);
    return {receipts, catalogError: ''};
  } catch {
    return {receipts: [], catalogError: 'دریافت سوابق انتشار انجام نشد؛ دوباره تلاش کنید.'};
  } finally {
    clearTimeout(timer);
  }
}

type ManualArchiveStatus={id:string;state:'running'|'failed'|'verified';code?:string;artifactId?:string};
type ManualArchiveBinding={start(id:string,user:{id:string;displayName:string}):Promise<ManualArchiveStatus>;status(id?:string):Promise<ManualArchiveStatus|null>};
function manualArchive(){return (env as unknown as {BPA_MANUAL_ARCHIVE?:ManualArchiveBinding}).BPA_MANUAL_ARCHIVE;}
async function manualArchiveAllowed(user:Awaited<ReturnType<typeof requireSessionUser>>){
  return user.id===ownerAccountId&&isSystemOwner(user)&&await hasRolePermission(user,'backup','view')&&await hasRolePermission(user,'backup','record');
}
type ManualDriveBinding={copy:(item:{key:string;bytes:number;sha256:string})=>Promise<{verified:boolean;bytes:number;sha256:string}>};
function manualDrive(){return (env as unknown as {BPA_BACKUP_DRIVE?:ManualDriveBinding}).BPA_BACKUP_DRIVE;}
async function findDownloadableBackup(id:string){
  const indexed=await findFullBackupDownload(getD1(),id);if(indexed)return indexed;
  // Receipt IDs encode each semantic-version dot as an underscore.
  if(!/^RELEASE-(0|[1-9]\d*)_(0|[1-9]\d*)_(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:_(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:_[0-9a-zA-Z-]+)*)?$/.test(id))return null;
  const receipts=(env as unknown as {BPA_BACKUP_RECEIPTS?:{list:()=>Promise<Array<{id:string;fileName:string;bytes:number;sha256?:string}>>}}).BPA_BACKUP_RECEIPTS;
  const row=(await receipts?.list()||[]).find(r=>r.id===id);
  return row&&/^[a-f0-9]{64}$/.test(row.sha256||'')?{key:row.fileName,bytes:row.bytes,sha256:row.sha256!}:null;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "backup", "view")) return Response.json({ error: "دسترسی مشاهده پشتیبان فعال نیست." }, { status: 403 });
    const query = new URL(request.url).searchParams;
    if (query.has("action")) return Response.json({ error: "ساخت یا آماده‌سازی پشتیبان باید با عملیات POST انجام شود." }, { status: 405, headers: { Allow: "POST" } });
    if(query.has('manual-status')){
      if(!await manualArchiveAllowed(user))return Response.json({error:'دسترسی تهیهٔ پشتیبان کامل دستی فعال نیست.'},{status:403});
      const binding=manualArchive();
      if(!binding)return Response.json({error:'سرویس بکاپ دستی روی میزبان آماده نیست.'},{status:503});
      return Response.json({job:await binding.status()},{headers:{'Cache-Control':'no-store'}});
    }
    const downloadId=query.get('download');
    if(downloadId){
      if(!canManageMonthlyPlan(user))return Response.json({error:'دریافت پشتیبان کامل فقط برای مدیر مجاز است.'},{status:403});
      const item=await findDownloadableBackup(downloadId);if(!item)return Response.json({error:'نسخهٔ قابل دانلود پیدا نشد.'},{status:404});
      const reader=backupReader();
      if(!reader)return Response.json({error:'فضای دانلود پشتیبان در دسترس نیست؛ فهرست محفوظ است.'},{status:503});
      try{const bytes=await reader.read(item.key);const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes as BufferSource)),b=>b.toString(16).padStart(2,'0')).join('');if(bytes.byteLength!==item.bytes||hash!==item.sha256)throw Error('BACKUP_DOWNLOAD_VERIFY');return new Response(bytes as BodyInit,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="${item.key.split('/').pop()}"`,'Cache-Control':'no-store'}});}catch{return Response.json({error:'دانلود پشتیبان کامل نشد؛ نسخه یا فضای ذخیره را بررسی کنید.'},{status:503});}
    }
    const recentOnly = query.get('catalog') === 'liara-recent';
    const d1 = getD1();
    const [listing, health, indexed, dailyArchives, {receipts, catalogError}] = await Promise.all([
      recentOnly ? null : storedBackupHistory(d1).then(history => ({history, historyError: ''}), () => ({history: [], historyError: 'دریافت فهرست خروجی‌های JSON انجام نشد؛ دوباره تلاش کنید.'})),
      readBackupHealth(d1), listFullBackupArtifacts(d1), recentOnly ? listVerifiedLiaraDailyArchives(d1) : [], releaseBackupReceipts(),
    ]);
    const archiveMetadata = recentOnly ? [...dailyArchives, ...indexed.filter((row: FullBackupRow) => row.kind !== 'daily')] : indexed;
    const indexedFiles = new Set(archiveMetadata.map((row: FullBackupRow) => row.fileName));
    const catalog = [...archiveMetadata, ...receipts.filter(row => !indexedFiles.has(row.fileName)).map(receipt => {
      const row = {...receipt};
      delete row.sha256;
      return row;
    })];
    if (recentOnly) {
      const {fullHistory, storageUnavailable} = await liaraRecoveryBackups(catalog, canManageMonthlyPlan(user));
      return Response.json({
        health,
        fullHistory,
        canRequestManual:await manualArchiveAllowed(user),
        manualServiceReady:!!manualArchive(),
        catalogError: [catalogError, storageUnavailable ? 'دسترسی به بعضی فایل‌های پشتیبان تأیید نشد؛ دوباره تلاش کنید.' : ''].filter(Boolean).join(' '),
      }, {headers: {'Cache-Control': 'no-store'}});
    }
    return Response.json({ ...listing,health,fullHistory:catalog,catalogError,manualDriveConfigured:!!manualDrive(),historyArtifactKind:'legacy-local-json',healthArtifactKind:'full-encrypted-backup',
      artifactNotice:'سلامت بالا مربوط به پشتیبان کامل رمزگذاری‌شده است؛ فهرست زیر خروجی‌های محلی JSON است و تأیید بکاپ کامل نیست.' });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED";
    return Response.json({ error: unauthorized ? "ابتدا وارد سامانه شوید." : "دریافت فهرست پشتیبان انجام نشد." }, { status: unauthorized ? 401 : 500 });
  }
}

async function handleBackupTransfer(request: Request, action: string, requestedKey: string) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "backup", "view")) return Response.json({ error: "دسترسی پشتیبان‌گیری برای نقش شما فعال نیست." }, { status: 403 });
    if(["stored","export"].includes(action) && !canManageMonthlyPlan(user)) return Response.json({error:"دسترسی به پشتیبان کامل برنامه ماهانه مجاز نیست."},{status:403});
    const d1 = await ensureSchema();
    if (!action) {
      const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
      return Response.json({ history: await storedBackupHistory(d1, files) });
    }
    if (action === "stored") {
      const key = requestedKey;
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
      if (files) await retainLatestBackups(files, 7, "manual");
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
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    console.error("MANUAL_BACKUP_FAILED", error);
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "تهیه پشتیبان انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    if(payload.action==='manual-full'){
      if(!await manualArchiveAllowed(user))return Response.json({error:'دسترسی تهیهٔ پشتیبان کامل دستی فعال نیست.'},{status:403});
      const binding=manualArchive();
      if(!binding)return Response.json({error:'سرویس بکاپ دستی روی میزبان آماده نیست.'},{status:503});
      const id=String(payload.requestId||'');
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return Response.json({error:'شناسهٔ درخواست بکاپ معتبر نیست.'},{status:400});
      try{
        const job=await binding.start(id,{id:user.id,displayName:user.displayName});
        return Response.json({job},{status:job.state==='running'?202:200,headers:{'Cache-Control':'no-store'}});
      }catch{return Response.json({error:'وضعیت درخواست بکاپ مشخص نشد؛ وضعیت آخرین درخواست را بررسی کنید.'},{status:503});}
    }
    if(payload.action==='copy-drive'){
      if(!canManageMonthlyPlan(user)||!await hasRolePermission(user,'backup','view')||!await hasRolePermission(user,'backup','record'))return Response.json({error:'کپی پشتیبان کامل فقط برای مدیر دارای مجوز پشتیبان‌گیری مجاز است.'},{status:403});
      const item=await findDownloadableBackup(String(payload.id||''));if(!item)return Response.json({error:'نسخهٔ تأییدشدهٔ انتخاب‌شده پیدا نشد.'},{status:404});
      const drive=manualDrive();if(!drive)return Response.json({error:'Google Drive برای کپی دستی تنظیم نشده یا تنظیمات آن ناقص است؛ پشتیبان خودکار روی لیارا مستقل است.'},{status:503});
      try{
        const result=await drive.copy(item);
        if(result.verified!==true||result.bytes!==item.bytes||result.sha256!==item.sha256)throw Error('DRIVE_BACKUP_HASH_MISMATCH');
        let warning='';
        try{await writeAudit(user,{area:'system',action:'backup_drive_copy',entityType:'backup',summary:'کپی دستی آرشیو رمزگذاری‌شده در Google Drive با دریافت مجدد و تطبیق هش تأیید شد'});}catch{warning='کپی تأیید شد، اما ثبت رویداد آن کامل نشد؛ بررسی مدیر لازم است.';}
        return Response.json({verified:true,message:'کپی دستی Google Drive با دریافت مجدد و تطبیق هش تأیید شد.',warning});
      }catch(error){
        if(error instanceof Error&&error.message==='DRIVE_BACKUP_COPY_BUSY')return Response.json({error:'یک کپی دستی Google Drive در جریان است؛ پس از پایان آن دوباره تلاش کنید.'},{status:409});
        const auth=error instanceof Error&&error.message==='DRIVE_BACKUP_AUTH_FAILED';
        return Response.json({error:auth?'اتصال Google Drive منقضی یا لغو شده است؛ برای کپی دستی، مالک باید اتصال را دوباره تأیید کند. پشتیبان اصلی تغییر نکرد.':'کپی دستی Google Drive تأیید نشد؛ اتصال یا فضای ذخیره را بررسی کنید. پشتیبان اصلی تغییر نکرد.'},{status:503});
      }
    }
    if (["export", "stored"].includes(String(payload.action))) return handleBackupTransfer(request, String(payload.action), String(payload.key || ""));
    if (!await hasRolePermission(user, "backup", "approve")) return Response.json({ error: "اجازه بازیابی نسخه پشتیبان برای نقش شما فعال نیست." }, { status: 403 });
    if(!canManageMonthlyPlan(user)) return Response.json({error:"بازیابی داده برنامه ماهانه فقط برای میلاد زمانی مجاز است."},{status:403});
    if (String(payload.action || "") !== "restore") return Response.json({ error: "عملیات معتبر نیست." }, { status: 400 });
    if (String(payload.confirmation || "").trim() !== "بازیابی BPA") return Response.json({ error: "عبارت تأیید دقیق وارد نشده است." }, { status: 400 });
    const backup = payload.backup as { system?: string; format?: string; schemaVersion?: number; data?: Record<string, unknown[]> } | undefined;
    if (!backup || backup.system !== "BPA ERP" || backup.format !== "bpa-backup-v1" || !backup.data) return Response.json({ error: "فایل، پشتیبان معتبر BPA ERP نیست." }, { status: 400 });
    const d1 = await ensureSchema();
    const token = String(payload.resetToken || "");
    const stored = await d1.prepare(`SELECT id FROM maintenance_reset_tokens WHERE token_hash = ? AND requested_by_user_id = ?
      AND used_at = '' AND expires_at > CURRENT_TIMESTAMP LIMIT 1`).bind(await digest(token), user.id).first<{ id: string }>();
    if (!stored) return Response.json({ error: "ابتدا از وضعیت فعلی پشتیبان بگیرید؛ مجوز بازیابی ۳۰ دقیقه اعتبار دارد." }, { status: 400 });
    const allowed = await listBackupTables(d1);
    const current = await createBackupSnapshot(d1, user.displayName);
    const plan = await prepareBackupRestore(d1, backup, current, allowed);
    const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
    if (!files) return Response.json({ error: "ذخیره پشتیبان ایمنی در R2 در دسترس نیست؛ بازیابی شروع نشد." }, { status: 503 });
    const safetyKey = await storeBackup(files, current, "manual");
    const safetyCopy = await files.get(safetyKey);
    if (!safetyCopy || await digest(await safetyCopy.text()) !== await digest(JSON.stringify(current))) return Response.json({ error: "نسخه ایمنی ذخیره‌شده تأیید نشد؛ بازیابی شروع نشد." }, { status: 503 });
    await d1.batch([
      d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM maintenance_reset_tokens WHERE id = ? AND requested_by_user_id = ?
        AND used_at = '' AND expires_at > CURRENT_TIMESTAMP) THEN 1 ELSE json('BACKUP_RESTORE_CONFLICT') END`).bind(stored.id, user.id),
      ...plan.statements,
      d1.prepare("UPDATE maintenance_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?").bind(stored.id),
      d1.prepare(`INSERT INTO maintenance_backup_history
        (id, action, file_name, schema_version, table_count, record_count, detail, created_by_user_id, created_by_name)
        VALUES (?, 'restore', ?, ?, ?, ?, ?, ?, ?)`)
        .bind(`BKH-${crypto.randomUUID()}`, String(payload.fileName || "backup.json").slice(0, 180), Number(backup.schemaVersion || 0), plan.tableCount, plan.recordCount, `بازیابی یکپارچه؛ نسخه ایمنی: ${safetyKey}`, user.id, user.displayName),
      d1.prepare(`INSERT INTO audit_events (id, area, action, entity_type, summary, after_data, created_by_user_id, created_by_name)
        VALUES (?, 'system', 'backup_restore', 'backup', ?, ?, ?, ?)`)
        .bind(`AUD-${crypto.randomUUID()}`, `${plan.recordCount} رکورد در تراکنش واحد بازیابی شد`, JSON.stringify({ safetyKey, tableCount: plan.tableCount }), user.id, user.displayName),
    ]);
    return Response.json({
      restored: true,
      tableCount: plan.tableCount,
      recordCount: plan.recordCount,
      safetyKey,
      history: await storedBackupHistory(d1, files).catch(() => []),
    });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof BackupValidationError) return Response.json({ error: error.message }, { status: 400 });
    if (error instanceof Error && /BACKUP_RESTORE_CONFLICT|malformed JSON/.test(error.message)) return Response.json({ error: "داده‌ها یا مجوز بازیابی هم‌زمان تغییر کرده‌اند؛ بازیابی انجام نشد. نسخه ایمنی تازه تهیه و دوباره بررسی کنید." }, { status: 409 });
    if (error instanceof Error && /QC_DEFINITION_LOCKED|FOREIGN KEY|constraint failed/i.test(error.message)) return Response.json({ error: "فایل با قیود داده یا تعاریف قفل‌شده QC سازگار نیست؛ کل بازیابی برگشت خورد و داده فعلی حفظ شد." }, { status: 409 });
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "بازیابی کامل نشد؛ هیچ بخش از تراکنش بازیابی اعمال نشده است." }, { status });
  }
}
