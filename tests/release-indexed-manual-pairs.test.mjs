import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {constants} from 'node:fs';
import {verifyIndexedPairs,archiveCheckSource} from '../scripts/release/lib/archive-check.mjs';

test('protects each indexed manual pair across preflight and dispatch, admitting legitimate daily rotation',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-backup-guard-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const uid=(await fs.stat(dir)).uid,index=[];
 async function add(name,data){
  const sha256=crypto.createHash('sha256').update(data).digest('hex'),bytes=Buffer.byteLength(data);
  const row={id:name,archiveKey:'full/production/'+name,kind:name.split('-')[0],sha256,bytes};
  await fs.writeFile(path.join(dir,name),data);
  await fs.writeFile(path.join(dir,name+'.json'),JSON.stringify({sha256,bytes,format:'bpa-encrypted-full-v1'}));
  index.push(row);
  return row;
 }
 const selected=await add('manual-selected.bpaenc','selected'),prior=await add('manual-prior.bpaenc','prior');
 const daily=await add('daily-one.bpaenc','daily');
 const verify=(input=selected)=>verifyIndexedPairs(fs,path,crypto,constants,dir,index,input,uid);
 const first=await verify();
 assert.equal(first.manualPairs,2);assert.equal(first.dailyPairs,1);
 const pinned={...selected,sidecarSha256:first.sidecarSha256,manualSetSha256:first.manualSetSha256};
 await add('daily-two.bpaenc','daily2');
 await fs.unlink(path.join(dir,daily.id));await fs.unlink(path.join(dir,daily.id+'.json'));
 assert.equal((await verify(pinned)).manualSetSha256,first.manualSetSha256);
 const external=path.join(path.dirname(dir),path.basename(dir)+'-link');
 await fs.link(path.join(dir,prior.id),external);
 try {await assert.rejects(verify(pinned),/ARCHIVE_STAT_INVALID/);} finally {await fs.unlink(external);}
 const fakeFs={...fs,lstat:async filename=>filename===path.join(dir,prior.id+'.json')?{isFile:()=>false}:fs.lstat(filename)};
 await assert.rejects(verifyIndexedPairs(fakeFs,path,crypto,constants,dir,index,pinned,uid),/ARCHIVE_STAT_INVALID/);
 await fs.writeFile(path.join(dir,prior.id),'other');
 await assert.rejects(verify(pinned),/ARCHIVE_HASH_CHANGED/);
 await fs.writeFile(path.join(dir,prior.id),'prior');
 await fs.appendFile(path.join(dir,prior.id+'.json'),' ');
 await assert.rejects(verify(pinned),/MANUAL_SET_CHANGED/);
 await fs.unlink(path.join(dir,prior.id+'.json'));
 await assert.rejects(verify(pinned),/EXACT_PROTECTED_PAIR_REQUIRED/);
 await fs.unlink(path.join(dir,prior.id));
 await assert.rejects(verify(pinned),/EXACT_PROTECTED_PAIR_REQUIRED/);
 index.splice(index.indexOf(prior),1);
 await assert.rejects(verify(pinned),/MANUAL_SET_CHANGED/);
 await fs.writeFile(path.join(dir,'unrecognized'),'unexpected');
 await assert.rejects(verify(),/EXACT_PROTECTED_PAIR_REQUIRED/);
 await fs.unlink(path.join(dir,'unrecognized'));
 const unknown=await add('manual-extra.bpaenc','extra');
 await assert.rejects(verify(pinned),/MANUAL_SET_CHANGED/);
 index.splice(index.indexOf(unknown),1);
 await assert.rejects(verify(),/BACKUP_PAIR_INDEX_INVALID/);
 assert.equal(typeof Function('return ('+archiveCheckSource+')')(),'function');
});
