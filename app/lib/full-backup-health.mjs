export {DAILY_FULL_BACKUP_LIMIT,listSuccessfulDailyBackupReceipts} from './backup-artifact-catalog.mjs';
// Canonical full encrypted backup evidence. Legacy JSON exports are not inputs.
const timestamp=value=>typeof value==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(value)?Date.parse(value):NaN;
export function verifyBackupReceipts(packed,uploaded,downloaded){
 if(!/^[a-f0-9]{64}$/.test(packed?.sha256||'')||!Number.isSafeInteger(packed?.bytes)||packed.bytes<=0||
  [uploaded,downloaded].some(receipt=>receipt?.sha256!==packed.sha256||receipt?.bytes!==packed.bytes))throw Error('BACKUP_RECEIPT_MISMATCH');
 return true;
}
export function fullBackupHealth(rows,now=new Date()){
 const valid=rows.filter(row=>['running','succeeded','failed'].includes(row.status)&&Number.isFinite(timestamp(row.startedAt)))
  .sort((a,b)=>timestamp(b.startedAt)-timestamp(a.startedAt)||String(b.id).localeCompare(String(a.id)));
 const verified=valid.filter(row=>row.status==='succeeded'&&row.primaryVerified===1&&(!row.replicaRequired||row.driveVerified===1)&&Number.isFinite(timestamp(row.finishedAt))&&timestamp(row.finishedAt)<=now.getTime()&&Number.isSafeInteger(row.bytes)&&row.bytes>0);
 const success=verified.sort((a,b)=>timestamp(b.finishedAt)-timestamp(a.finishedAt))[0];
 const failure=valid.filter(row=>row.status==='failed'&&Number.isFinite(timestamp(row.finishedAt))).sort((a,b)=>timestamp(b.finishedAt)-timestamp(a.finishedAt))[0];
 const age=success?Math.max(0,now.getTime()-timestamp(success.finishedAt)):null;
 const latest=valid[0];
 const stale=(age!==null&&age>26*3600000)||(latest?.status==='running'&&!success&&now.getTime()-timestamp(latest.startedAt)>26*3600000);
 const unresolvedFailure=failure&&(!success||timestamp(failure.finishedAt)>=timestamp(success.finishedAt));
 const status=unresolvedFailure?'failed':stale?'overdue':latest?.status==='running'?'pending':success?'healthy':'unknown';
 const googleDriveStatus=['pending','verified','failed','not_configured'].includes(latest?.driveStatus)?latest.driveStatus:latest?.driveVerified===1?'verified':'unknown';
 const googleDriveWarning=latest?.errorCode==='FULL_BACKUP_DRIVE_RETENTION_FAILED'?'کپی Google Drive تأیید شده، اما نگهداری نسخه‌های آن کامل نشد.':googleDriveStatus==='failed'?'کپی Google Drive ناموفق است؛ این مقصد اختیاری است و وضعیت پشتیبان اصلی جداگانه نمایش داده می‌شود.':'';
 return {status,source:'full-encrypted-backup',lastSuccess:success?.finishedAt||'',lastFailure:failure?.finishedAt||'',
  expectedAt:success?new Date(timestamp(success.finishedAt)+26*3600000).toISOString():'',schedule:'۰۰:۳۰ به وقت تهران',
  lastSuccessAgeMs:age,lastSuccessSize:success?.bytes??null,
  lastSuccessCounts:success?{tables:success.tableCount,rows:success.recordCount,objects:success.objectCount}:null,
  latestRunId:latest?.id||'',lastFailedRunId:failure?.id||'',primaryVerified:latest?.primaryVerified===1,googleDriveRequired:!!latest?.replicaRequired,googleDriveVerified:latest?.driveVerified===1,
  googleDriveStatus,googleDriveWarning,
  message:{healthy:'پشتیبان اصلی کامل و رمزگذاری‌شده با دریافت مجدد و تطبیق هش تأیید شده است.',pending:'تهیهٔ پشتیبان کامل آغاز شده و نتیجهٔ نهایی هنوز ثبت نشده است.',failed:'آخرین تلاش پشتیبان کامل شکست خورده است؛ بررسی مدیر لازم است.',overdue:'بیش از ۲۶ ساعت از آخرین پشتیبان کامل تأییدشده گذشته است؛ بررسی مدیر لازم است.',unknown:'سابقهٔ قابل تأیید پشتیبان کامل موجود نیست؛ خروجی محلی JSON تأیید پشتیبان کامل نیست.'}[status]};
}
