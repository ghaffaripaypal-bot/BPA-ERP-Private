import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import {randomBytes,createHash} from 'node:crypto';
import {packEncryptedBackup,fileDigest} from '../deployment/node-host/cloud-backups.mjs';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {createFullBackup} from '../deployment/node-host/backup.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
let downloadAndVerifyPredeployBackup;
try{({downloadAndVerifyPredeployBackup}=await import('../scripts/lib/liara-independent-predeploy-backup.mjs'));}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
const chunkSize=384*1024;
async function fixture(t,{large=false}={}){
 assert.equal(typeof downloadAndVerifyPredeployBackup,'function','independent transfer and actual local restore helper is required');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-independent-predeploy-')),db=new SqliteBinding(path.join(root,'source.sqlite'));
 t.after(async()=>{db.close();await fs.rm(root,{recursive:true,force:true});});
 await db.exec("CREATE TABLE synthetic_rows(id TEXT PRIMARY KEY,value TEXT);INSERT INTO synthetic_rows VALUES('one','synthetic backup acceptance'),('two','no production data')");
 const bucket=new FileBucket(path.join(root,'objects'));await bucket.init();const objectBytes=large?randomBytes(900*1024):Buffer.from('synthetic private object');await bucket.put('synthetic/object',objectBytes);
 const snapshot=path.join(root,'snapshot'),summary=await createFullBackup({db,bucket,directory:snapshot,barrier:new OperationBarrier()}),encryptionKey=randomBytes(32).toString('base64'),archive=path.join(root,'encrypted.bpaenc'),packed=await packEncryptedBackup(snapshot,archive,encryptionKey);
 const backup=Object.freeze({...summary,...packed,key:'full/production/predeploy-2026-10-31T15-00-00.000Z.bpaenc',restored:true}),directory=path.join(root,'independent');
 let active=0,maxActive=0,calls=0;const scripts=[];
 const remote=async script=>{active++;calls++;maxActive=Math.max(maxActive,active);scripts.push(script);try{await new Promise(resolve=>setTimeout(resolve,2));let result,failed=false;const restrictedFs={async open(file,flags){assert.equal(file,'/app/backup-volume/production-backups/'+backup.key);assert.equal(flags,'r');return fs.open(archive,'r');}};
  await vm.runInNewContext(script,{Buffer,require:name=>{assert.equal(name,'node:fs/promises');return restrictedFs;},console:{log(line){assert.ok(line.startsWith('BPA_RELEASE_RESULT '));result=JSON.parse(line.slice('BPA_RELEASE_RESULT '.length));}},process:{set exitCode(value){failed=value!==0;}}});if(failed)throw Error('remote chunk failed');return result;
 }finally{active--;}};
 return {root,backup,archive,directory,encryptionKey,objectBytes,remote,scripts,get calls(){return calls;},get maxActive(){return maxActive;}};
}
test('chunked read-only remote transfer verifies exact bytes then independently restores the real encrypted archive',async t=>{
 const f=await fixture(t,{large:true});const result=await downloadAndVerifyPredeployBackup(f);assert.equal(f.calls,Math.ceil(f.backup.bytes/chunkSize));assert.equal(f.maxActive,2);assert.equal(await fileDigest(result.archive),f.backup.sha256);assert.equal((await fs.stat(result.archive)).size,f.backup.bytes);assert.ok(path.resolve(result.archive).startsWith(path.resolve(f.directory)+path.sep));assert.notEqual(result.restoredDirectory,path.dirname(result.archive));
 const restored=new SqliteBinding(path.join(result.restoredDirectory,'erp.sqlite'),{readonly:true});try{assert.equal(restored.database.prepare('SELECT count(*) n FROM synthetic_rows').get().n,2);}finally{restored.close();}
 const object=await new FileBucket(path.join(result.restoredDirectory,'objects')).get('synthetic/object');assert.deepEqual(Buffer.from(await object.arrayBuffer()),f.objectBytes);assert.equal(result.proof.independent,true);assert.equal(result.proof.restored,true);for(const key of ['tables','objects','rows','bytes','sha256'])assert.equal(result.proof[key],f.backup[key]);
 const log=await fs.readFile(result.logFile);assert.equal(createHash('sha256').update(log).digest('hex'),result.logSha256);assert.deepEqual(JSON.parse(log),result.proof);assert.equal(JSON.stringify(result).includes(f.encryptionKey),false);assert.equal(log.includes(Buffer.from(f.encryptionKey)),false);assert.ok(f.scripts.every(script=>!script.includes(f.encryptionKey)));
 if(process.platform!=='win32')assert.equal((await fs.stat(result.archive)).mode&0o777,0o600);
 const second=await downloadAndVerifyPredeployBackup(f);assert.notEqual(second.archive,result.archive);assert.notEqual(second.restoredDirectory,result.restoredDirectory);
});
test('predeploy identity restored status digest byte and counter metadata fail closed before remote reads',async t=>{
 const f=await fixture(t);for(const patch of [{restored:false},{restored:'true'},{key:'full/production/daily-2026.bpaenc'},{key:'full/production/predeploy-../../escape.bpaenc'},{key:"full/production/predeploy-';throw Error('x');//.bpaenc"},{key:'full/production/predeploy-2026-02-30T15-00-00.000Z.bpaenc'},{sha256:'g'.repeat(64)},{sha256:'a'.repeat(63)},{bytes:0},{bytes:'42'},{tables:0},{rows:-1},{objects:1.5}])await assert.rejects(()=>downloadAndVerifyPredeployBackup({...f,backup:{...f.backup,...patch}}));assert.equal(f.calls,0);
 await assert.rejects(()=>downloadAndVerifyPredeployBackup({...f,encryptionKey:'invalid'}));assert.equal(f.calls,0);
});
test('missing malformed and misidentified chunk responses cannot produce an independent success proof',async t=>{
 const f=await fixture(t);for(const mutate of [()=>null,r=>({...r,key:'wrong'}),r=>({...r,offset:r.offset+1}),r=>({...r,totalBytes:r.totalBytes+1}),r=>({...r,bytes:r.bytes-1}),r=>({...r,body:r.body.slice(4)}),r=>({...r,body:r.body+'!'}),r=>({...r,body:'a'.repeat(r.body.length)}),r=>{const bytes=Buffer.from(r.body,'base64');bytes[0]^=1;return {...r,body:bytes.toString('base64')};}]){
  await assert.rejects(()=>downloadAndVerifyPredeployBackup({...f,remote:async script=>mutate(await f.remote(script))}));
 }
 await assert.rejects(()=>downloadAndVerifyPredeployBackup({...f,remote:async()=>{throw Error(f.encryptionKey);}}),error=>!error.message.includes(f.encryptionKey));
});
test('a rejected large-archive chunk stops further requests and drains the second worker before closing its file',async t=>{
 const f=await fixture(t,{large:true});let started=0,finished=0;
 await assert.rejects(()=>downloadAndVerifyPredeployBackup({...f,remote:async script=>{const index=started++;if(index===0){await new Promise(resolve=>setTimeout(resolve,1));finished++;return null;}const result=await f.remote(script);await new Promise(resolve=>setTimeout(resolve,10));finished++;return result;}}));
 assert.equal(started,2);assert.equal(finished,2);for(const name of await fs.readdir(f.directory))assert.equal((await fs.readdir(path.join(f.directory,name))).includes('independent-proof.json'),false);
});
test('full archive hash authentication and restored manifest counters are verified locally rather than trusted flags',async t=>{
 const f=await fixture(t);await assert.rejects(()=>downloadAndVerifyPredeployBackup({...f,backup:{...f.backup,sha256:'0'.repeat(64)}}),/HASH/);
 await assert.rejects(()=>downloadAndVerifyPredeployBackup({...f,encryptionKey:randomBytes(32).toString('base64')}),/RESTORE/);
 for(const counter of ['tables','rows','objects'])await assert.rejects(()=>downloadAndVerifyPredeployBackup({...f,backup:{...f.backup,[counter]:f.backup[counter]+1}}),/COUNTER/);
 const directories=await fs.readdir(f.directory);for(const name of directories){const entries=await fs.readdir(path.join(f.directory,name));assert.equal(entries.includes('independent-proof.json'),false);}
});
