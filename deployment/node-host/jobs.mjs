import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createFullBackup} from './backup.mjs';
import {packEncryptedBackup} from './cloud-backups.mjs';
export function productionJobHandlers({db,bucket,barrier,data,store,encryptionKey,applicationJobs,pushHandler,nativePushHandler,logger=console}){
 if(!store)throw Error('Production backup destination required');
 const work=path.join(data,'backup-work');
 return {
  ...(pushHandler?{push:()=>barrier.run(pushHandler)}:{}),
  ...(nativePushHandler?{'android-push':()=>barrier.run(nativePushHandler)}:{}),
  ...(applicationJobs.runGoodsApprovalSms?{'goods-approval-sms':()=>barrier.run(()=>applicationJobs.runGoodsApprovalSms(db))}:{}),
  ...(applicationJobs.runLeaveRequestSms?{'leave-request-sms':()=>barrier.run(()=>applicationJobs.runLeaveRequestSms(db))}:{}),
  monitor:()=>barrier.run(()=>applicationJobs.monitorBackup(db)),
  'report-reminder':()=>barrier.run(()=>applicationJobs.runDailyReportReminders(db)),
  'report-deadline':()=>barrier.run(()=>applicationJobs.runDailyReportDeadlines(db)),
  'purchase-review-reminder':()=>barrier.run(()=>applicationJobs.runPurchaseReviewReminders(db)),
  ...(applicationJobs.runTaskEscalations?{'task-escalation':()=>barrier.run(()=>applicationJobs.runTaskEscalations(db))}:{}),
  'daily-backup':async()=>{
   const tracking=applicationJobs.fullBackupJobs;
   if(!tracking)throw Error('FULL_BACKUP_TRACKING_REQUIRED');
   const id='FBR-'+randomUUID();let stage='PREPARE',local;
   // Every invocation is an attempt; retry alerts share its persisted UTC daily key.
   await barrier.run(()=>tracking.startFullBackupRun(db,{id,replicaRequired:false}));
   try{
   await fs.mkdir(work,{recursive:true,mode:0o700});
   // This folder contains only host-created backup work, never factory records.
   const old=(await fs.readdir(work,{withFileTypes:true})).filter(entry=>entry.isDirectory()&&/^job-[a-f0-9-]{36}$/.test(entry.name));
   const dated=await Promise.all(old.map(async entry=>({name:entry.name,at:(await fs.stat(path.join(work,entry.name))).mtimeMs})));dated.sort((a,b)=>b.at-a.at);
   for(const item of dated.slice(2)){const target=path.resolve(work,item.name);if(path.dirname(target)!==path.resolve(work))throw Error('BACKUP_WORK_PATH_INVALID');await fs.rm(target,{recursive:true,force:true});}
   const directory=path.join(work,'job-'+randomUUID()),snapshot=path.join(directory,'snapshot'),archive=path.join(directory,'full.bpaenc');await fs.mkdir(directory,{mode:0o700});
    stage='LOCAL_EXPORT';
    // A JSON export error can contain paths. Keep a fixed history line and continue the encrypted archive.
    const failureHistoryId='BKH-'+id;
    try{local=await barrier.run(()=>applicationJobs.runDailyBackup({DB:db,BPA_FILES:bucket},failureHistoryId));}
    catch{try{await barrier.run(()=>db.prepare("INSERT OR IGNORE INTO maintenance_backup_history (id,action,detail,created_by_user_id,created_by_name) VALUES (?,'auto_export_failed',?,'system','سامانه خودکار')").bind(failureHistoryId,'خروجی JSON روزانه ناموفق بود؛ نتیجهٔ آرشیو کامل جدا ثبت می‌شود.').run());}catch{logger.error?.('BACKUP_LOCAL_HISTORY_REPORT_FAILED');}}
    stage='SNAPSHOT';
    const summary=await createFullBackup({db,bucket,barrier,directory:snapshot});
    stage='ARCHIVE';
    const packed=await packEncryptedBackup(snapshot,archive,encryptionKey);
    await barrier.run(()=>tracking.recordFullBackupArchive(db,id,packed,summary));
    const key='full/production/daily-'+new Date().toISOString().replaceAll(':','-')+'.bpaenc';
    stage='PRIMARY_UPLOAD';const receipt=await store.upload(archive,key);
    // Read it back before declaring this daily backup complete or applying retention.
    stage='PRIMARY_DOWNLOAD';const primaryDownload=await store.download(key,path.join(directory,'verified-download.bpaenc'));
    stage='PRIMARY_VERIFY';await barrier.run(()=>tracking.verifyFullBackupDestination(db,id,'primary',packed,receipt,primaryDownload));
    const status={...summary,...receipt,runId:id,primaryVerified:true,googleDriveMode:'manual-only',googleDriveVerified:false,at:new Date().toISOString()};
    stage='RECEIPT';
    await fs.writeFile(path.join(data,'backup-status.private.json'),JSON.stringify(status),{mode:0o600});
    stage='COMPLETE';await barrier.run(async()=>{await tracking.recordVerifiedBackupArtifact(db,{id,runId:id,kind:'daily',key,bytes:packed.bytes,sha256:packed.sha256,createdAt:status.at,tableCount:summary.tables,recordCount:summary.rows,objectCount:summary.objects});await tracking.finishFullBackupRun(db,id);});
    logger.info('HOST_FULL_BACKUP_VERIFIED',{tables:summary.tables,objects:summary.objects});
   }catch(error){
    try{await barrier.run(async()=>{await tracking.failFullBackupRun(db,id,stage);await tracking.notifyFullBackupFailure(db,id);});}
    catch{logger.error?.('FULL_BACKUP_FAILURE_REPORT_FAILED');}
    if(local?.key)try{await barrier.run(()=>db.prepare("UPDATE maintenance_backup_history SET action='auto_export_failed',detail='نسخهٔ محلی ساخته شد، اما ذخیره و بررسی بکاپ کامل خارج از دیسک موفق نبود.' WHERE action='auto_export' AND file_name=?").bind(local.key).run());}catch{logger.error?.('BACKUP_LOCAL_HISTORY_REPORT_FAILED');}
    throw error;
   }
   // Retention must never downgrade a completed, independently verified run.
   try{
    const archives=await barrier.run(()=>tracking.listSuccessfulDailyBackupReceipts(db));
    await store.retain('full/production/',tracking.DAILY_FULL_BACKUP_LIMIT,archives);
   }catch{logger.error?.('HOST_FULL_BACKUP_RETENTION_FAILED');}
  }
 };
}


// The HTTP request itself holds a shared barrier slot. Return a receipt first so
// the snapshot can obtain its exclusive slot after the request finishes.
export function manualArchiveJobs({db,bucket,barrier,data,store,encryptionKey,tracking,logger=console}){
 let active=null;
 const area='manual_encrypted_backup';
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 async function status(id){
  if(id&&!uuid.test(id))throw Error('MANUAL_BACKUP_REQUEST_INVALID');
  const row=await db.prepare("SELECT entity_id AS id,after_data AS details FROM audit_events WHERE action=? AND (?='' OR entity_id=?) ORDER BY rowid DESC LIMIT 1").bind(area,id||'',id||'').first();
  if(!row)return null;
  if(active===row.id)return {id:row.id,state:'running'};
  const artifact=await db.prepare("SELECT id FROM full_backup_artifacts WHERE id=? AND kind='manual'").bind('MANUAL-'+row.id).first();
  if(artifact)return {id:row.id,state:'verified',artifactId:artifact.id};
  const {state,code}=JSON.parse(row.details);
  if(state==='running'&&active!==row.id)return {id:row.id,state:'failed',code:'INTERRUPTED'};
  return {id:row.id,state,...(code?{code}:{})};
 }
 async function perform(id){
  const artifactId='MANUAL-'+id,key='full/production/manual-'+id+'.bpaenc';
  let directory;
  try{
   const scratch=path.join(data,'manual-backup-work');
   await fs.mkdir(scratch,{recursive:true,mode:0o700});
   // Each job cleans exactly its own private scratch after success or failure.
   // Other workers or earlier releases may have outstanding snapshots.
   directory=await fs.mkdtemp(path.join(scratch,id+'-'));
   const snapshot=path.join(directory,'snapshot'),archive=path.join(directory,'backup.bpaenc');
   const summary=await createFullBackup({db,bucket,barrier,directory:snapshot});
   const packed=await packEncryptedBackup(snapshot,archive,encryptionKey);
   await store.assertUploadCapacity?.(packed.bytes);
   const upload=await store.upload(archive,key);
   const download=await store.download(key,path.join(directory,'download.bpaenc'));
   if([upload,download].some(receipt=>receipt.bytes!==packed.bytes||receipt.sha256!==packed.sha256))throw Error('MANUAL_BACKUP_VERIFICATION_FAILED');
   await barrier.run(()=>tracking.recordVerifiedBackupArtifact(db,{id:artifactId,kind:'manual',key,bytes:packed.bytes,sha256:packed.sha256,createdAt:new Date().toISOString(),tableCount:summary.tables,recordCount:summary.rows,objectCount:summary.objects}));
   await barrier.run(()=>db.prepare('UPDATE audit_events SET after_data=? WHERE id=? AND action=?').bind(JSON.stringify({state:'verified',artifactId}),'REQ-'+id,area).run());
  }catch(error){
   const code=error?.code==='ENOSPC'||error?.code==='EDQUOT'?'NO_SPACE':/HASH_MISMATCH|VERIFICATION_FAILED/.test(error?.message||'')?'VERIFY_FAILED':'BACKUP_FAILED';
   await barrier.run(()=>db.prepare('UPDATE audit_events SET after_data=? WHERE id=? AND action=?').bind(JSON.stringify({state:'failed',code}),'REQ-'+id,area).run());
  }finally{
   try{if(directory)await fs.rm(directory,{recursive:true,force:true});}finally{active=null;}
  }
 }
 async function start(id,user){
  if(!uuid.test(id))throw Error('MANUAL_BACKUP_REQUEST_INVALID');
  const previous=await status(id);if(previous)return previous;
  if(active)return {id:active,state:'running'};
  active=id;
  try{
   await db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) VALUES(?,'system',?,'backup',?,'درخواست پشتیبان کامل دستی',?,?,?)").bind('REQ-'+id,area,id,JSON.stringify({state:'running'}),user.id,user.displayName).run();
  }catch(error){active=null;throw error;}
  void perform(id).catch(()=>logger.error('MANUAL_BACKUP_JOB_FAILED'));
  return {id,state:'running'};
 }
 return {start,status};
}
