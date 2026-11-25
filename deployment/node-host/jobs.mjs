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
    stage='PRIMARY_RETENTION';await store.retain('full/production/',7);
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
  }
 };
}
