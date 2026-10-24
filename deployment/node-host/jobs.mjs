import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createFullBackup} from './backup.mjs';
import {packEncryptedBackup} from './cloud-backups.mjs';
export function productionJobHandlers({db,bucket,barrier,data,store,replica,encryptionKey,applicationJobs,pushHandler,logger=console}){
 if(!store)throw Error('Production backup destination required');
 const work=path.join(data,'backup-work');
 return {
  ...(pushHandler?{push:()=>barrier.run(pushHandler)}:{}),
  monitor:()=>barrier.run(()=>applicationJobs.monitorBackup(db)),
  'report-reminder':()=>barrier.run(()=>applicationJobs.runDailyReportReminders(db)),
  'report-deadline':()=>barrier.run(()=>applicationJobs.runDailyReportDeadlines(db)),
  'purchase-review-reminder':()=>barrier.run(()=>applicationJobs.runPurchaseReviewReminders(db)),
  'daily-backup':async()=>{
   await fs.mkdir(work,{recursive:true,mode:0o700});
   // This folder contains only host-created backup work, never factory records.
   const old=(await fs.readdir(work,{withFileTypes:true})).filter(entry=>entry.isDirectory()&&/^job-[a-f0-9-]{36}$/.test(entry.name));
   const dated=await Promise.all(old.map(async entry=>({name:entry.name,at:(await fs.stat(path.join(work,entry.name))).mtimeMs})));dated.sort((a,b)=>b.at-a.at);
   for(const item of dated.slice(2)){const target=path.resolve(work,item.name);if(path.dirname(target)!==path.resolve(work))throw Error('BACKUP_WORK_PATH_INVALID');await fs.rm(target,{recursive:true,force:true});}
   const directory=path.join(work,'job-'+randomUUID()),snapshot=path.join(directory,'snapshot'),archive=path.join(directory,'full.bpaenc');await fs.mkdir(directory,{mode:0o700});
   let local;
   try{
    local=await barrier.run(()=>applicationJobs.runDailyBackup({DB:db,BPA_FILES:bucket}));
    const summary=await createFullBackup({db,bucket,barrier,directory:snapshot});
    await packEncryptedBackup(snapshot,archive,encryptionKey);
    const key='full/production/daily-'+new Date().toISOString().replaceAll(':','-')+'.bpaenc';
    const receipt=await store.upload(archive,key);
    // Read it back before declaring this daily backup complete or applying retention.
    await store.download(key,path.join(directory,'verified-download.bpaenc'));
    await store.retain('full/production/',7);
    const status={...receipt,...summary,primaryVerified:true,googleDriveConfigured:!!replica,googleDriveVerified:false,at:new Date().toISOString()};
    await fs.writeFile(path.join(data,'backup-status.private.json'),JSON.stringify(status),{mode:0o600});
    if(replica){
     const remote=await replica.upload(archive,key);
     const downloaded=await replica.download(key,path.join(directory,'verified-drive-download.bpaenc'));
     if(downloaded.sha256!==receipt.sha256||downloaded.bytes!==receipt.bytes||remote.sha256!==receipt.sha256)throw Error('BACKUP_REPLICA_HASH_MISMATCH');
     await replica.retain('full/production/',30);
     await fs.writeFile(path.join(data,'backup-status.private.json'),JSON.stringify({...status,googleDriveVerified:true,googleDriveFileId:remote.id,at:new Date().toISOString()}),{mode:0o600});
    }
    logger.info('HOST_FULL_BACKUP_VERIFIED',{tables:summary.tables,objects:summary.objects});
   }catch(error){
    if(local?.key)await barrier.run(()=>db.prepare("UPDATE maintenance_backup_history SET action='auto_export_failed',detail='نسخهٔ محلی ساخته شد، اما ذخیره و بررسی بکاپ کامل خارج از دیسک موفق نبود.' WHERE action='auto_export' AND file_name=?").bind(local.key).run());
    throw error;
   }
  }
 };
}
