import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
let SqliteBinding,createFullBackup,verifyFullBackup;
try{({SqliteBinding}=await import('../deployment/node-host/sqlite.mjs'));({createFullBackup,verifyFullBackup}=await import('../deployment/node-host/backup.mjs'));}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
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
