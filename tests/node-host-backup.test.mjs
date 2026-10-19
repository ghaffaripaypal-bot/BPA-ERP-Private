import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {pushSchema} from '../deployment/node-host/push-schema.mjs';
let SqliteBinding,createFullBackup,verifyFullBackup;
try{({SqliteBinding}=await import('../deployment/node-host/sqlite.mjs'));({createFullBackup,verifyFullBackup}=await import('../deployment/node-host/backup.mjs'));}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
test('Push preferences, dedupe receipts, device keys and pending leases survive full backup restore',{skip:!SqliteBinding&&'Install deployment/node-host dependencies'},async t=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-push-backup-')),db=new SqliteBinding(path.join(folder,'source.sqlite'));t.after(async()=>{db.close();await fs.rm(folder,{recursive:true,force:true});});
 assert.equal(pushSchema,await fs.readFile(new URL('../drizzle/0078_web_push.sql',import.meta.url),'utf8'));
 await db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY);INSERT INTO factory_users VALUES('test');"+pushSchema);
 await db.exec("INSERT INTO push_preferences VALUES('test',1,0,1,0);INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,session_hash) VALUES('device','test','https://fcm.googleapis.com/fcm/send/synthetic','public-test','auth-test','session-hash-test');INSERT INTO push_events VALUES('event','test','action','key','/?view=dashboard',1,999999);INSERT INTO push_seen VALUES('device','key');INSERT INTO push_outbox(id,event_id,subscription_id,lease_until,lease_owner,attempts) VALUES('job','event','device',99999,'owner',2);");
 const bucket=new FileBucket(path.join(folder,'files')),snapshot=path.join(folder,'snapshot');await bucket.init();await createFullBackup({db,bucket,directory:snapshot,barrier:new OperationBarrier()});assert.equal((await verifyFullBackup(snapshot)).ok,true);
 const restored=new SqliteBinding(path.join(snapshot,'erp.sqlite'),{readonly:true});try{assert.equal((await restored.prepare('SELECT approval FROM push_preferences').first()).approval,0);assert.equal((await restored.prepare('SELECT auth FROM push_subscriptions').first()).auth,'auth-test');assert.equal((await restored.prepare('SELECT notice_key FROM push_seen').first()).notice_key,'key');const job=await restored.prepare('SELECT attempts,lease_until,lease_owner FROM push_outbox').first();assert.deepEqual(job,{attempts:2,lease_until:99999,lease_owner:'owner'});}finally{restored.close();}
});
test('snapshot barrier drains ongoing operations and holds later requests until the snapshot completes',async()=>{
 const barrier=new OperationBarrier(),order=[];let finish;
 const first=barrier.run(async()=>{order.push('ongoing');await new Promise(resolve=>{finish=resolve;});});
 await Promise.resolve();
 const backup=barrier.exclusive(async()=>{order.push('snapshot');await Promise.resolve();});
 const later=barrier.run(async()=>{order.push('later');});finish();await Promise.all([first,backup,later]);assert.deepEqual(order,['ongoing','snapshot','later']);
 await assert.rejects(barrier.exclusive(()=>{throw Error('synthetic');}));assert.equal(await barrier.run(()=>42),42);
});
test('full backup restores security tables and all private object bytes and metadata and detects corruption',{skip:!SqliteBinding&&'Install deployment/node-host dependencies'},async t=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-full-backup-'));
 const db=new SqliteBinding(path.join(folder,'source.sqlite'));t.after(async()=>{db.close();await fs.rm(folder,{recursive:true,force:true});});await db.exec("CREATE TABLE private_auth(id TEXT PRIMARY KEY,hash TEXT);INSERT INTO private_auth VALUES('synthetic','hash-only');");
 const bucket=new FileBucket(path.join(folder,'files'));await bucket.put('profiles/synthetic','private',{customMetadata:{owner:'synthetic'},httpMetadata:{contentType:'text/plain'}});
 const backup=path.join(folder,'snapshot'),report=await createFullBackup({db,bucket,directory:backup,barrier:new OperationBarrier()});assert.equal(report.tables,1);assert.equal(report.objects,1);
 await db.prepare('DELETE FROM private_auth').run();await bucket.put('profiles/synthetic','new');assert.equal((await verifyFullBackup(backup)).ok,true);
 const restored=new SqliteBinding(path.join(backup,'erp.sqlite'),{readonly:true});assert.equal((await restored.prepare('SELECT hash FROM private_auth').first()).hash,'hash-only');restored.close();
 const files=new FileBucket(path.join(backup,'objects')),object=await files.head('profiles/synthetic');await fs.writeFile(path.join(backup,'objects/blobs',object.blob),'corrupt');await assert.rejects(verifyFullBackup(backup),/BACKUP_OBJECT_HASH_MISMATCH/);
 await fs.writeFile(path.join(backup,'objects/blobs',object.blob),'private');
 const changedSchema=new SqliteBinding(path.join(backup,'erp.sqlite'));await changedSchema.exec('CREATE INDEX changed_schema ON private_auth(hash)');changedSchema.close();await assert.rejects(verifyFullBackup(backup),/BACKUP_DATABASE_HASH_MISMATCH/);
});
