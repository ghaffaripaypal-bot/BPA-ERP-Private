// JSON export failure is history only; it must not abort the encrypted full archive.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {SeparateDiskBackupStore} from '../deployment/node-host/disk-backups.mjs';
import {productionJobHandlers} from '../deployment/node-host/jobs.mjs';
import * as tracking from '../deployment/node-host/full-backup-runs.mjs';
test('daily job finishes the encrypted archive verified when JSON export fails and records that failure separately',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-full-job-')),db=new SqliteBinding(path.join(root,'source.sqlite'));
 t.after(async()=>{db.close();await fs.rm(root,{recursive:true,force:true});});
 await db.exec(await fs.readFile(new URL('../deployment/node-host/release-migrations/0099_full_backup_runs.sql',import.meta.url),'utf8'));
 await db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER);INSERT INTO factory_users VALUES('usr-milad-zamani',1);CREATE TABLE user_notifications(id TEXT PRIMARY KEY,dedupe_key TEXT UNIQUE,user_id TEXT,title TEXT,detail TEXT,target_view TEXT);CREATE TABLE maintenance_backup_history(id TEXT PRIMARY KEY,action TEXT,file_name TEXT,schema_version INTEGER,table_count INTEGER,record_count INTEGER,detail TEXT,created_by_user_id TEXT,created_by_name TEXT,created_at TEXT)");
 const bucket=new FileBucket(path.join(root,'objects'));await bucket.init();
 const secret='C:\\\\private\\\\synthetic-json-export',detail='خروجی JSON روزانه ناموفق بود؛ نتیجهٔ آرشیو کامل جدا ثبت می‌شود.';
 const handlers=productionJobHandlers({db,bucket,barrier:new OperationBarrier(),data:root,store:new SeparateDiskBackupStore(path.join(root,'disk')),replica:null,encryptionKey:randomBytes(32).toString('base64'),applicationJobs:{fullBackupJobs:tracking,runDailyBackup:async()=>{throw Error(secret);}},logger:{info(){},error(){}}});
 await handlers['daily-backup']();
 const row=await db.prepare('SELECT status,error_code,bytes FROM full_backup_runs').first();
 assert.equal(row.status,'succeeded');assert.equal(row.error_code,'');assert.ok(row.bytes>0);
 assert.equal((await db.prepare("SELECT status FROM full_backup_destinations WHERE destination='primary'").first()).status,'verified');
 const history=(await db.prepare('SELECT action,detail FROM maintenance_backup_history').all()).results;
 assert.equal(history.length,1);assert.equal(history[0].action,'auto_export_failed');assert.equal(history[0].detail,detail);
 assert.equal(JSON.stringify(history).includes(secret),false);assert.equal(JSON.stringify(row).includes(secret),false);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM user_notifications').first()).n,0);
 const status=JSON.parse(await fs.readFile(path.join(root,'backup-status.private.json'),'utf8'));
 assert.equal(status.primaryVerified,true);assert.equal(JSON.stringify(status).includes(secret),false);
});
test('real JSON exporter and host record one failure for the same archive run', async t=>{
 const {runDailyBackup}=await import('../db/backups.ts');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-json-history-')),db=new SqliteBinding(path.join(root,'source.sqlite'));
 t.after(async()=>{db.close();await fs.rm(root,{recursive:true,force:true});});
 await db.exec(await fs.readFile(new URL('../deployment/node-host/release-migrations/0099_full_backup_runs.sql',import.meta.url),'utf8'));
 await db.exec(await fs.readFile(new URL('../drizzle/0142_daily_report_backup_structure.sql',import.meta.url),'utf8'));
 const bucket=new FileBucket(path.join(root,'objects'));await bucket.init();
 bucket.put=async()=>{throw Error('SYNTHETIC_JSON_FAILURE');};
 const handlers=productionJobHandlers({db,bucket,barrier:new OperationBarrier(),data:root,store:new SeparateDiskBackupStore(path.join(root,'disk')),encryptionKey:randomBytes(32).toString('base64'),applicationJobs:{fullBackupJobs:tracking,runDailyBackup},logger:{info(){},error(){}}});
 await handlers['daily-backup']();
 assert.equal((await db.prepare("SELECT count(*) n FROM maintenance_backup_history WHERE action='auto_export_failed'").first()).n,1);
 assert.equal((await db.prepare('SELECT status FROM full_backup_runs').first()).status,'succeeded');
});

test('daily job labels an archive failure as its own stage when JSON export also failed',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-full-job-')),db=new SqliteBinding(path.join(root,'source.sqlite'));
 t.after(async()=>{db.close();await fs.rm(root,{recursive:true,force:true});});
 await db.exec(await fs.readFile(new URL('../deployment/node-host/release-migrations/0099_full_backup_runs.sql',import.meta.url),'utf8'));
 await db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER);INSERT INTO factory_users VALUES('usr-milad-zamani',1);CREATE TABLE user_notifications(id TEXT PRIMARY KEY,dedupe_key TEXT UNIQUE,user_id TEXT,title TEXT,detail TEXT,target_view TEXT);CREATE TABLE maintenance_backup_history(id TEXT PRIMARY KEY,action TEXT,file_name TEXT,schema_version INTEGER,table_count INTEGER,record_count INTEGER,detail TEXT,created_by_user_id TEXT,created_by_name TEXT,created_at TEXT)");
 const bucket=new FileBucket(path.join(root,'objects'));await bucket.init();
 const secret='C:\\\\private\\\\synthetic-json-export',detail='خروجی JSON روزانه ناموفق بود؛ نتیجهٔ آرشیو کامل جدا ثبت می‌شود.';
 const handlers=productionJobHandlers({db,bucket,barrier:new OperationBarrier(),data:root,store:new SeparateDiskBackupStore(path.join(root,'disk')),replica:null,encryptionKey:'invalid',applicationJobs:{fullBackupJobs:tracking,runDailyBackup:async()=>{throw Error(secret);}},logger:{info(){},error(){}}});
 await assert.rejects(handlers['daily-backup'](),error=>!String(error.message).includes(secret));
 const row=await db.prepare('SELECT status,error_code FROM full_backup_runs').first();
 assert.equal(row.status,'failed');assert.equal(row.error_code,'FULL_BACKUP_ARCHIVE_FAILED');
 const history=(await db.prepare('SELECT action,detail FROM maintenance_backup_history').all()).results;
 assert.equal(history.length,1);assert.equal(history[0].action,'auto_export_failed');assert.equal(history[0].detail,detail);
 assert.equal(JSON.stringify(history).includes(secret),false);assert.equal(JSON.stringify(row).includes(secret),false);
 const note=await db.prepare('SELECT title,detail FROM user_notifications').first();
 assert.equal(note.detail.includes(secret),false);assert.equal(note.detail.includes('JSON'),false);
});

test('streamed daily JSON keeps the original WAL snapshot through backpressure and excludes protected tables',async t=>{
 const {runDailyBackup}=await import('../db/backups.ts');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-json-stream-')),db=new SqliteBinding(path.join(root,'source.sqlite'));
 t.after(async()=>{db.close();await fs.rm(root,{recursive:true,force:true});});
 await db.exec(await fs.readFile(new URL('../drizzle/0142_daily_report_backup_structure.sql',import.meta.url),'utf8'));
 db.database.exec("CREATE TABLE documents(id INTEGER PRIMARY KEY,note TEXT); CREATE TABLE factory_users(id TEXT)");
 db.database.transaction(()=>{const s=db.database.prepare('INSERT INTO documents VALUES(?,?)');for(let i=0;i<200;i++)s.run(i,'original'.repeat(200));})();
 const bucket=new FileBucket(path.join(root,'files'));await bucket.init();
 const put=bucket.put.bind(bucket);let reads=0;
 bucket.put=async(key,stream,options)=>{
  assert.ok(stream instanceof ReadableStream);
  const reader=stream.getReader();
  const delayed=new ReadableStream({async pull(controller){
   const chunk=await reader.read();
   if(chunk.done){controller.close();return;}
   if(++reads===1)db.database.prepare("UPDATE documents SET note='changed' WHERE id=199").run();
   controller.enqueue(chunk.value);
  }});
  return put(key,delayed,options);
 };
 const {key}=await runDailyBackup({DB:db,BPA_FILES:bucket});
 const object=await bucket.get(key),snapshot=await object.json();
 assert.ok(reads>1);assert.equal(snapshot.schemaVersion,57);assert.ok(!snapshot.tables.includes('factory_users'));
 assert.equal(snapshot.data.documents.length,200);assert.equal(object.customMetadata.recordCount,'200');
 assert.equal(snapshot.data.documents.at(-1).note,'original'.repeat(200));assert.equal(db.database.prepare('SELECT note FROM documents WHERE id=199').get().note,'changed');
});
