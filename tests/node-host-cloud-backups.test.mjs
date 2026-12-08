import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomBytes} from 'node:crypto';
import {Readable} from 'node:stream';
let modules;
try{modules=await Promise.all([import('../deployment/node-host/cloud-backups.mjs'),import('../deployment/node-host/sqlite.mjs'),import('../deployment/node-host/backup.mjs'),import('../deployment/node-host/files.mjs'),import('../deployment/node-host/barrier.mjs')]);}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
test('full cloud backup encrypts and restores every private byte, rejects corruption, preserves existing targets and verifies remote content',{skip:!modules&&'Install node-host dependencies'},async t=>{
 const [{packEncryptedBackup,restoreEncryptedBackup,LiaraBackupStore},{SqliteBinding},{createFullBackup},{FileBucket},{OperationBarrier}]=modules;
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-cloud-')),db=new SqliteBinding(path.join(root,'source.sqlite'));
 t.after(async()=>{db.close();await fs.rm(root,{recursive:true,force:true});});
 await db.exec("CREATE TABLE private_users(id TEXT PRIMARY KEY,hash TEXT);INSERT INTO private_users VALUES('synthetic','not-a-live-secret')");
 const bucket=new FileBucket(path.join(root,'files'));await bucket.put('private/synthetic','synthetic confidential bytes');
 const snapshot=path.join(root,'snapshot');await createFullBackup({db,bucket,directory:snapshot,barrier:new OperationBarrier()});
 const key=randomBytes(32).toString('base64'),archive=path.join(root,'snapshot.bpaenc'),packed=await packEncryptedBackup(snapshot,archive,key);
 assert.ok(!(await fs.readFile(archive)).includes(Buffer.from('synthetic confidential bytes')));
 assert.equal((await restoreEncryptedBackup(archive,path.join(root,'restored'),key,packed.sha256)).ok,true);
 await assert.rejects(restoreEncryptedBackup(archive,path.join(root,'restored'),key,packed.sha256),/TARGET_EXISTS/);
 const corrupt=path.join(root,'corrupt.bpaenc'),bytes=await fs.readFile(archive);bytes[30]^=1;await fs.writeFile(corrupt,bytes);
 await assert.rejects(restoreEncryptedBackup(corrupt,path.join(root,'corrupt-target'),key,packed.sha256),/HASH_MISMATCH/);
 await assert.rejects(restoreEncryptedBackup(corrupt,path.join(root,'corrupt-target'),key));
 assert.throws(()=>new LiaraBackupStore({endpoint:'https://example.com',bucket:'synthetic',accessKeyId:'synthetic',secretAccessKey:'synthetic'}),/ENDPOINT_REQUIRED/);
 const objects=new Map(),client={async send(command){const input=command.input,name=command.constructor.name;
  if(name==='PutObjectCommand'){const chunks=[];for await(const chunk of input.Body)chunks.push(chunk);objects.set(input.Key,{bytes:Buffer.concat(chunks),Metadata:input.Metadata});return {};}
  if(name==='HeadObjectCommand'){const object=objects.get(input.Key);return {ContentLength:object.bytes.length,Metadata:object.Metadata};}
  if(name==='GetObjectCommand'){const object=objects.get(input.Key);return {Body:Readable.from(object.bytes),Metadata:object.Metadata};}
  if(name==='ListObjectsV2Command')return {Contents:[...objects.keys()].map(Key=>({Key})),IsTruncated:false};
  if(name==='DeleteObjectCommand'){objects.delete(input.Key);return {};}
  throw Error('Unexpected backup operation');
 }};
 const store=new LiaraBackupStore({endpoint:'https://storage.example.liara.space',bucket:'synthetic',accessKeyId:'synthetic',secretAccessKey:'synthetic'},{client});
 for(let i=1;i<=9;i++)await store.upload(archive,'full/copy/daily-2026-10-'+String(i).padStart(2,'0')+'T21-00-00.000Z.bpaenc');
 await store.upload(archive,'full/copy/precutover-protected.bpaenc');
 assert.equal((await store.retain('full/copy/',7)).deleted,2);assert.ok(objects.has('full/copy/precutover-protected.bpaenc'));
 const downloaded=path.join(root,'download.bpaenc');assert.equal((await store.download('full/copy/precutover-protected.bpaenc',downloaded)).sha256,packed.sha256);
 assert.equal((await restoreEncryptedBackup(downloaded,path.join(root,'remote-restored'),key,packed.sha256)).ok,true);

 const daily=day=>'full/production/daily-2026-10-'+day+'T21-00-00.000Z.bpaenc';
 const completed=[];
 for(const day of ['12','10','08','06'])completed.push(await store.upload(archive,daily(day)));
 await store.upload(archive,daily('14'));
 const damaged=objects.get(daily('10'));
 damaged.Metadata={...damaged.Metadata,sha256:'0'.repeat(64)};
 assert.deepEqual(await store.retain('full/production/',2,completed),{kept:2,deleted:1});
 assert.ok(objects.has(daily('14'))&&objects.has(daily('12'))&&objects.has(daily('10'))&&objects.has(daily('08')));
 assert.ok(!objects.has(daily('06')));

});
