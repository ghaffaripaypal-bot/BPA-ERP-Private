import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import * as backup from '../scripts/lib/liara-release-backup.mjs';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {createFullBackup} from '../deployment/node-host/backup.mjs';
import {packEncryptedBackup,restoreEncryptedBackup} from '../deployment/node-host/cloud-backups.mjs';
import {SeparateDiskBackupStore} from '../deployment/node-host/disk-backups.mjs';
const {preservingUpload,selectBackupScript,backupScript}=backup;

async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-preserve-test-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const dir=path.join(root,'store','full','production');await fs.mkdir(dir,{recursive:true});const archive=path.join(root,'backup');await fs.writeFile(archive,'real-encrypted-data');
 const old=path.join(dir,'predeploy-2026-01-01T01-01-01.000Z.bpaenc');await fs.writeFile(old,'existing');
 return {root,dir,archive,old,key:'predeploy-2026-01-02T01-01-01.000Z.bpaenc'};
}
const fsWith=(extra)=>new Proxy(fs,{get(t,p){return p in extra?extra[p]:t[p];}});

test('preserving mode is explicit and confined to 0.41.23; default is unchanged',()=>{
 assert.equal(typeof selectBackupScript,'function');
 assert.equal(selectBackupScript({version:'0.41.23'}),backupScript);
 assert.throws(()=>selectBackupScript({version:'0.41.24',preserve:true}),/VERSION/);
 assert.throws(()=>selectBackupScript({version:'0.41.23',preserve:true,reserveBytes:0}),/RESERVE/);
 assert.doesNotMatch(selectBackupScript({version:'0.41.23',preserve:true}),/retainPredeployment/);
});

test('archive and metadata fit with specified reserve; previous backups unchanged',async t=>{
 const f=await fixture(t),size=(await fs.stat(f.archive)).size, fake=fsWith({statfs:async()=>({bavail:BigInt(size+10+4096),bsize:1n})});
 const r=await preservingUpload({archive:f.archive,directory:f.dir,name:f.key,reserveBytes:10,filesystem:fake});
 assert.equal(r.bytes,size);assert.equal(await fs.readFile(f.old,'utf8'),'existing');assert.equal(await fs.readFile(path.join(f.dir,f.key),'utf8'),'real-encrypted-data');
 const meta=JSON.parse(await fs.readFile(path.join(f.dir,f.key+'.json'),'utf8'));assert.equal(meta.sha256,r.sha256);
});

test('insufficient capacity never creates target, even if free space changes during preflight',async t=>{
 const f=await fixture(t),size=(await fs.stat(f.archive)).size;let calls=0;const fake=fsWith({statfs:async()=>({bavail:BigInt(size+(calls++?4:100)),bsize:1n})});
 await assert.rejects(preservingUpload({archive:f.archive,directory:f.dir,name:f.key,reserveBytes:10,filesystem:fake}),/CAPACITY/);
 assert.deepEqual((await fs.readdir(f.dir)).sort(),[path.basename(f.old)]);
});

test('existing archive or metadata and symlink are never overwritten or deleted',async t=>{
 const f=await fixture(t);await assert.rejects(preservingUpload({archive:f.archive,directory:f.dir,name:path.basename(f.old),reserveBytes:1}),/EEXIST/);assert.equal(await fs.readFile(f.old,'utf8'),'existing');
 const link=path.join(f.root,'linked');try{await fs.symlink(f.dir,link,'junction');}catch(e){if(e.code==='EPERM'){t.skip('symlink permission');return;}throw e;}
 await assert.rejects(preservingUpload({archive:f.archive,directory:link,name:f.key,reserveBytes:1}),/SYMLINK/);
});

test('partial disk failure removes only the newly created target and preserves prior files',async t=>{
 const f=await fixture(t);const fake=fsWith({open:async(file,flags,...rest)=>{const h=await fs.open(file,flags,...rest);if(file!==path.join(f.dir,f.key))return h;return new Proxy(h,{get(target,prop){if(prop==='write')return async(...args)=>{await target.write(...args);const e=Error('disk full');e.code='ENOSPC';throw e;};const value=target[prop];return typeof value==='function'?value.bind(target):value;}});}});
 await assert.rejects(preservingUpload({archive:f.archive,directory:f.dir,name:f.key,reserveBytes:1,filesystem:fake}),/disk full/);
 assert.deepEqual(await fs.readdir(f.dir),[path.basename(f.old)]);assert.equal(await fs.readFile(f.old,'utf8'),'existing');
});

test('real encrypted full backup is downloaded and restored without deleting prior archives',async t=>{
 const f=await fixture(t),db=new SqliteBinding(path.join(f.root,'source.sqlite')),bucket=new FileBucket(path.join(f.root,'objects'));
 try{
 await db.exec('CREATE TABLE source(id INTEGER PRIMARY KEY, value TEXT); INSERT INTO source VALUES(1,\'synthetic\')');await bucket.init();await bucket.put('sample','nonprivate synthetic');
 const summary=await createFullBackup({db,bucket,barrier:new OperationBarrier(),directory:path.join(f.root,'snapshot')});assert.equal(summary.objects,1);
 const archive=path.join(f.root,'encrypted'),secret=randomBytes(32).toString('base64');await packEncryptedBackup(path.join(f.root,'snapshot'),archive,secret);
 const stored=await preservingUpload({archive,directory:f.dir,name:f.key,reserveBytes:1});const store=new SeparateDiskBackupStore(path.join(f.root,'store'));
 await store.download(stored.key,path.join(f.root,'download'));const result=await restoreEncryptedBackup(path.join(f.root,'download'),path.join(f.root,'restore'),secret,stored.sha256);
 assert.equal(result.ok,true);assert.equal(result.objects,1);assert.equal(await fs.readFile(f.old,'utf8'),'existing');
 const restored=new SqliteBinding(path.join(f.root,'restore','erp.sqlite'),{readonly:true});try{assert.equal((await restored.prepare('SELECT value FROM source WHERE id=1').first()).value,'synthetic');}finally{restored.close();}
 }finally{db.close();}
});

test('pre-existing metadata and replay do not alter existing objects',async t=>{
 const f=await fixture(t),metadata=path.join(f.dir,f.key+'.json');await fs.writeFile(metadata,'prior metadata');
 await assert.rejects(preservingUpload({archive:f.archive,directory:f.dir,name:f.key,reserveBytes:1}),/EEXIST/);
 assert.equal(await fs.readFile(metadata,'utf8'),'prior metadata');assert.deepEqual((await fs.readdir(f.dir)).sort(),[path.basename(f.old),path.basename(metadata)].sort());
 await fs.unlink(metadata);const first=await preservingUpload({archive:f.archive,directory:f.dir,name:f.key,reserveBytes:1});
 await assert.rejects(preservingUpload({archive:f.archive,directory:f.dir,name:f.key,reserveBytes:1}),/EEXIST/);
 assert.equal(JSON.parse(await fs.readFile(metadata,'utf8')).sha256,first.sha256);assert.equal(await fs.readFile(f.old,'utf8'),'existing');
});
