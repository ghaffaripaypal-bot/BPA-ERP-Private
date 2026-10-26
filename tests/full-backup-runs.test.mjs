import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {createFullBackup} from '../deployment/node-host/backup.mjs';
import {packEncryptedBackup,restoreEncryptedBackup} from '../deployment/node-host/cloud-backups.mjs';
import {SeparateDiskBackupStore} from '../deployment/node-host/disk-backups.mjs';
import {startFullBackupRun,recordFullBackupArchive,verifyFullBackupDestination,finishFullBackupRun,failFullBackupRun,notifyFullBackupFailure} from '../deployment/node-host/full-backup-runs.mjs';
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-full-evidence-')),db=new SqliteBinding(path.join(root,'source.sqlite'));
 t.after(async()=>{db.close();await fs.rm(root,{recursive:true,force:true});});
 await db.exec(await fs.readFile(new URL('../deployment/node-host/release-migrations/0099_full_backup_runs.sql',import.meta.url),'utf8'));
 await db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER); INSERT INTO factory_users VALUES('usr-milad-zamani',1); CREATE TABLE user_notifications(id TEXT PRIMARY KEY,dedupe_key TEXT UNIQUE,user_id TEXT,title TEXT,detail TEXT,target_view TEXT); CREATE TABLE example(id INTEGER PRIMARY KEY); INSERT INTO example VALUES(42)");
 return {root,db};
}
test('failure before any archive/local export is durable, safe and manager alert idempotent across retries',async t=>{
 const {db}=await fixture(t);
 await startFullBackupRun(db,{id:'attempt1',replicaRequired:true});
 await failFullBackupRun(db,'attempt1','private path token should never persist');
 await notifyFullBackupFailure(db,'attempt1');await notifyFullBackupFailure(db,'attempt1');
 const row=await db.prepare("SELECT * FROM full_backup_runs WHERE id='attempt1'").first();
 assert.equal(row.status,'failed');assert.equal(row.error_code,'FULL_BACKUP_EXECUTION_FAILED');assert.equal(row.bytes,0);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM user_notifications').first()).n,1);
 await startFullBackupRun(db,{id:'attempt2',replicaRequired:true});
 assert.equal((await db.prepare("SELECT status FROM full_backup_runs WHERE id='attempt1'").first()).status,'failed');
 await assert.rejects(finishFullBackupRun(db,'attempt2'),/INCOMPLETE/);
 await assert.rejects(db.prepare("DELETE FROM full_backup_runs WHERE id='attempt1'").run(),/IMMUTABLE/);
 await assert.rejects(db.prepare("UPDATE full_backup_runs SET error_code='changed' WHERE id='attempt1'").run(),/TERMINAL/);
});
test('actual copied SQLite and object full encrypted archive readback/restore produces canonical evidence, restart preserves it',async t=>{
 const {db,root}=await fixture(t),bucket=new FileBucket(path.join(root,'objects'));await bucket.init();await bucket.put('synthetic.bin',Buffer.from('synthetic object'));
 await startFullBackupRun(db,{id:'actual-copy',replicaRequired:true});
 const snapshot=path.join(root,'snapshot'),summary=await createFullBackup({db,bucket,directory:snapshot,barrier:new OperationBarrier()});
 const archive=path.join(root,'full.bpaenc'),key=randomBytes(32).toString('base64'),packed=await packEncryptedBackup(snapshot,archive,key);
 await recordFullBackupArchive(db,'actual-copy',packed,summary);
 for(const destination of ['primary','drive']){
  const store=new SeparateDiskBackupStore(path.join(root,destination)),objectKey='full/copy/copy-test.bpaenc';
  const uploaded=await store.upload(archive,objectKey),downloaded=await store.download(objectKey,path.join(root,destination+'-download.bpaenc'));
  await verifyFullBackupDestination(db,'actual-copy',destination,packed,uploaded,downloaded);
 }
 await finishFullBackupRun(db,'actual-copy');
 const restored=await restoreEncryptedBackup(path.join(root,'drive-download.bpaenc'),path.join(root,'restored'),key,packed.sha256);
 assert.equal(restored.ok,true);assert.equal(restored.objects,1);
 const restoredDb=new SqliteBinding(path.join(root,'restored','erp.sqlite'),{readonly:true});
 assert.equal((await restoredDb.prepare('SELECT id FROM example').first()).id,42);restoredDb.close();
 const reopened=new SqliteBinding(path.join(root,'source.sqlite'));
 assert.equal((await reopened.prepare("SELECT status FROM full_backup_runs WHERE id='actual-copy'").first()).status,'succeeded');reopened.close();
 // A new attempt must not infer an interrupted failure for a previous running row.
 await startFullBackupRun(db,{id:'unresolved',replicaRequired:false});await startFullBackupRun(db,{id:'retry',replicaRequired:false});
 assert.equal((await db.prepare("SELECT status FROM full_backup_runs WHERE id='unresolved'").first()).status,'running');
});
for(const stage of ['PREPARE','LOCAL_EXPORT','SNAPSHOT','ARCHIVE','PRIMARY_UPLOAD','PRIMARY_DOWNLOAD','PRIMARY_VERIFY','DRIVE_UPLOAD','DRIVE_DOWNLOAD','DRIVE_VERIFY'])
 test('observed '+stage+' failure persists once with no secret error text',async t=>{
  const {db}=await fixture(t);await startFullBackupRun(db,{id:stage,replicaRequired:true});
  await failFullBackupRun(db,stage,stage);await failFullBackupRun(db,stage,stage);await notifyFullBackupFailure(db,stage);await notifyFullBackupFailure(db,stage);
  assert.equal((await db.prepare('SELECT error_code FROM full_backup_runs').first()).error_code,'FULL_BACKUP_'+stage+'_FAILED');
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM user_notifications').first()).n,1);
 });
