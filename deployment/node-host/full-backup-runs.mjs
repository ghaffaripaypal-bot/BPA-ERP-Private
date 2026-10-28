export {recordVerifiedBackupArtifact} from '../../app/lib/backup-artifact-catalog.mjs';
// Bundled application jobs import this module; it contains no Node-only APIs.
import {verifyBackupReceipts} from '../../app/lib/full-backup-health.mjs';
const stages=new Set(['PREPARE','LOCAL_EXPORT','SNAPSHOT','ARCHIVE','PRIMARY_UPLOAD','PRIMARY_DOWNLOAD','PRIMARY_VERIFY','PRIMARY_RETENTION','DRIVE_UPLOAD','DRIVE_DOWNLOAD','DRIVE_VERIFY','DRIVE_RETENTION','RECEIPT','COMPLETE']);
const runId=value=>{if(!/^[a-zA-Z0-9_-]{1,100}$/.test(value))throw Error('FULL_BACKUP_RUN_ID_INVALID');return value;};
const iso=value=>{const date=new Date(value);if(!Number.isFinite(date.getTime()))throw Error('FULL_BACKUP_TIME_INVALID');return date.toISOString();};
export async function startFullBackupRun(db,{id,replicaRequired,at=new Date()}){
 runId(id);const started=iso(at);
 await db.batch([
  db.prepare("INSERT INTO full_backup_runs(id,kind,status,started_at,replica_required) VALUES(?,'daily','running',?,?)").bind(id,started,replicaRequired?1:0),
  db.prepare("INSERT INTO full_backup_destinations(run_id,destination,status) VALUES(?,'primary','pending')").bind(id),
  db.prepare("INSERT INTO full_backup_destinations(run_id,destination,status) VALUES(?,'drive',?)").bind(id,replicaRequired?'pending':'not_configured')
 ]);
}
export async function recordFullBackupArchive(db,id,packed,summary){
 verifyBackupReceipts(packed,packed,packed);
 if(![summary.tables,summary.rows,summary.objects].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('FULL_BACKUP_COUNTS_INVALID');
 const result=await db.prepare("UPDATE full_backup_runs SET bytes=?,sha256=?,table_count=?,record_count=?,object_count=? WHERE id=? AND status='running' AND sha256=''")
  .bind(packed.bytes,packed.sha256,summary.tables,summary.rows,summary.objects,runId(id)).run();
 if(result.meta.changes!==1)throw Error('FULL_BACKUP_RUN_STATE_INVALID');
}
export async function verifyFullBackupDestination(db,id,destination,packed,uploaded,downloaded,at=new Date()){
 if(!['primary','drive'].includes(destination))throw Error('FULL_BACKUP_DESTINATION_INVALID');
 verifyBackupReceipts(packed,uploaded,downloaded);
 const result=await db.prepare(`UPDATE full_backup_destinations SET status='verified',verified_at=?,bytes=?,sha256=?
  WHERE run_id=? AND destination=? AND status='pending' AND EXISTS(SELECT 1 FROM full_backup_runs r
  WHERE r.id=run_id AND r.status='running' AND r.bytes=? AND r.sha256=?)`)
  .bind(iso(at),packed.bytes,packed.sha256,runId(id),destination,packed.bytes,packed.sha256).run();
 if(result.meta.changes!==1)throw Error('FULL_BACKUP_DESTINATION_STATE_INVALID');
}
export async function finishFullBackupRun(db,id,at=new Date()){
 const result=await db.prepare(`UPDATE full_backup_runs SET status='succeeded',finished_at=? WHERE id=? AND status='running' AND bytes>0
  AND EXISTS(SELECT 1 FROM full_backup_destinations d WHERE d.run_id=id AND d.destination='primary' AND d.status='verified')
  AND (replica_required=0 OR EXISTS(SELECT 1 FROM full_backup_destinations d WHERE d.run_id=id AND d.destination='drive' AND d.status='verified'))`)
  .bind(iso(at),runId(id)).run();
 if(result.meta.changes!==1)throw Error('FULL_BACKUP_VERIFICATION_INCOMPLETE');
}
export async function failFullBackupRun(db,id,stage,at=new Date()){
 const code='FULL_BACKUP_'+(stages.has(stage)?stage:'EXECUTION')+'_FAILED';
 await db.batch([
  db.prepare("UPDATE full_backup_destinations SET status='failed' WHERE run_id=? AND status='pending' AND EXISTS(SELECT 1 FROM full_backup_runs WHERE id=? AND status='running')").bind(runId(id),id),
  db.prepare("UPDATE full_backup_runs SET status='failed',finished_at=?,error_code=? WHERE id=? AND status='running'").bind(iso(at),code,id)
 ]);
 return code;
}
export async function notifyFullBackupFailure(db,id){
 // No external delivery, paths, exception strings or tokens enter this message.
 await db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
  SELECT ?,('full-backup-failure:daily:'||substr(started_at,1,10)),'usr-milad-zamani','نیاز به بررسی پشتیبان کامل','آخرین تلاش پشتیبان کامل موفق نبود؛ جزئیات وضعیت پشتیبان را بررسی کنید.','backup'
  FROM full_backup_runs WHERE id=? AND status='failed'
  AND EXISTS(SELECT 1 FROM factory_users WHERE id='usr-milad-zamani' AND is_active=1)`)
  .bind('FB-NOTIF-'+runId(id),id).run();
}
