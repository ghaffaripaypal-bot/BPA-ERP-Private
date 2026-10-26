import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {GoogleDriveBackupStore} from '../deployment/node-host/drive-backups.mjs';
import {productionJobHandlers} from '../deployment/node-host/jobs.mjs';
import {SeparateDiskBackupStore} from '../deployment/node-host/disk-backups.mjs';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import * as fullBackupJobs from '../deployment/node-host/full-backup-runs.mjs';
const config={clientId:'synthetic-client',clientSecret:'synthetic-secret',refreshToken:'synthetic-refresh',folderId:'synthetic_folder_123'};
function drive(){
 const state={files:[],bytes:Buffer.alloc(0),refreshes:0,corrupt:false};
 const fetchImpl=async(url,options={})=>{
  if(url==='https://oauth2.googleapis.com/token'){state.refreshes++;assert.equal(new URLSearchParams(options.body).get('grant_type'),'refresh_token');return Response.json({access_token:'synthetic-access',expires_in:3600});}
  assert.equal(options.headers.Authorization,'Bearer synthetic-access');
  const u=new URL(url);
  if(options.method==='PATCH'){state.files.find(x=>u.pathname.endsWith('/'+x.id)).trashed=true;return Response.json({});}
  if(u.searchParams.get('alt')==='media')return new Response(state.corrupt?Buffer.from('corrupt'):state.bytes);
  if(u.pathname==='/drive/v3/files'){assert.match(u.searchParams.get('q'),/synthetic_folder_123/);return Response.json({files:state.files.filter(x=>!x.trashed)});}
  if(options.method==='POST'){state.pending=JSON.parse(options.body);return new Response(null,{headers:{location:'https://www.googleapis.com/upload/drive/v3/files?upload_id=synthetic'}});}
  if(options.method==='PUT'){
   const chunks=[];for await(const chunk of options.body)chunks.push(chunk);state.bytes=Buffer.concat(chunks);
   const row={...state.pending,id:'synthetic_file_123',size:String(state.bytes.length)};state.files.push(row);return Response.json(row);
  }
  throw Error('Unexpected Drive test request');
 };
 return {state,store:new GoogleDriveBackupStore({...config,fetchImpl})};
}
test('Drive replica uploads encrypted bytes, reads back their hash, preserves duplicate identity and never follows an external upload URL',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-drive-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const file=path.join(root,'encrypted.bpaenc');await fs.writeFile(file,Buffer.concat([Buffer.from('BPAFULL1'),randomBytes(80)]));const {state,store}=drive();
 assert.throws(()=>new GoogleDriveBackupStore({...config,folderId:'bad/path'}),/CONFIGURATION_REQUIRED/);
 assert.throws(()=>store.filename('full/production/../secret'),/KEY_INVALID/);
 const key='full/production/precutover-test.bpaenc',receipt=await store.upload(file,key);
 assert.equal(receipt.sha256,createHash('sha256').update(await fs.readFile(file)).digest('hex'));
 assert.equal((await store.download(key,path.join(root,'download.bpaenc'))).sha256,receipt.sha256);
 assert.equal((await store.upload(file,key)).id,receipt.id);assert.equal(state.files.length,1);assert.equal(state.refreshes,1);
 await assert.rejects(store.request('https://attacker.invalid/upload'),/ENDPOINT_INVALID/);
 const plaintext=path.join(root,'plain.sql');await fs.writeFile(plaintext,'synthetic plain SQL');await assert.rejects(store.upload(plaintext,'full/production/invalid.bpaenc'),/ENCRYPTED_ARCHIVE_REQUIRED/);
 state.corrupt=true;await assert.rejects(store.download(key,path.join(root,'corrupt.bpaenc')),/HASH_MISMATCH/);
 await fs.appendFile(file,'changed');await assert.rejects(store.upload(file,key),/EXISTING_MISMATCH/);
});
test('Drive retention only trashes managed daily backups, keeping manual archives and unrelated files',async()=>{
 const {state,store}=drive();state.files.push({id:'protected_file_123',name:'precutover-test.bpaenc'});
 for(let day=1;day<=4;day++)state.files.push({id:'synthetic_day_00'+day,name:`daily-2026-10-0${day}T21-00-00.000Z.bpaenc`});
 assert.deepEqual(await store.retain('full/production/',2),{kept:2,trashed:2});assert.equal(state.files[0].trashed,undefined);
 assert.deepEqual(state.files.filter(x=>x.trashed).map(x=>x.id).sort(),['synthetic_day_001','synthetic_day_002']);
});
test('failed offsite upload preserves a verified disk backup and reports offsite as unverified',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-dual-backup-'));
 const db=new SqliteBinding(path.join(root,'erp.sqlite'));t.after(async()=>{db.close();await fs.rm(root,{recursive:true,force:true});});await db.exec('CREATE TABLE example(id INTEGER PRIMARY KEY); INSERT INTO example VALUES(1);');
 await db.exec(await fs.readFile(new URL('../drizzle/0099_full_backup_runs.sql',import.meta.url),'utf8'));
 await db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER); CREATE TABLE user_notifications(id TEXT PRIMARY KEY,dedupe_key TEXT UNIQUE,user_id TEXT,title TEXT,detail TEXT,target_view TEXT)");
 const bucket=new FileBucket(path.join(root,'objects'));await bucket.init();
 const handlers=productionJobHandlers({db,bucket,barrier:new OperationBarrier(),data:root,store:new SeparateDiskBackupStore(path.join(root,'disk')),replica:{upload:async()=>{throw Error('synthetic offsite unavailable');}},encryptionKey:randomBytes(32).toString('base64'),applicationJobs:{fullBackupJobs,runDailyBackup:async()=>({})},logger:{info(){}}});
 await assert.rejects(handlers['daily-backup'](),/synthetic offsite unavailable/);
 const status=JSON.parse(await fs.readFile(path.join(root,'backup-status.private.json'),'utf8'));assert.equal(status.primaryVerified,true);assert.equal(status.googleDriveVerified,false);assert.equal(status.googleDriveConfigured,true);
 assert.equal((await fs.stat(path.join(root,'disk',status.key))).isFile(),true);
 const mismatch=productionJobHandlers({db,bucket,barrier:new OperationBarrier(),data:root,store:new SeparateDiskBackupStore(path.join(root,'disk')),replica:{upload:async()=>({id:'synthetic_file',sha256:'0'.repeat(64)}),download:async()=>({sha256:'0'.repeat(64),bytes:0}),retain:async()=>{throw Error('Retention must not run for mismatched bytes');}},encryptionKey:randomBytes(32).toString('base64'),applicationJobs:{fullBackupJobs,runDailyBackup:async()=>({})},logger:{info(){}}});
 await assert.rejects(mismatch['daily-backup'](),/RECEIPT_MISMATCH/);
 const failed=JSON.parse(await fs.readFile(path.join(root,'backup-status.private.json'),'utf8'));assert.equal(failed.primaryVerified,true);assert.equal(failed.googleDriveVerified,false);
});
