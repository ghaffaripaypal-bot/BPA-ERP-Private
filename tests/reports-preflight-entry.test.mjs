import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const entry=new URL('../scripts/operations/reports-readonly-preflight.mjs',import.meta.url);

test('prepared entry defaults to offline and rejects caller proof origin and database overrides',async()=>{
 assert.equal(await fs.access(entry).then(()=>true,()=>false),true,'tracked prepared entry missing');
 const execute=args=>spawnSync(process.execPath,[fileURLToPath(entry),...args],{encoding:'utf8',windowsHide:true});
 const offline=execute([]);assert.equal(offline.status,0);assert.deepEqual(JSON.parse(offline.stdout),{mode:'OFFLINE',credentialsRead:false,networkCalls:0,readyForAuthorizedRun:false});
 for(const args of [['--origin=https://foreign.invalid'],['--preflight=forged.json'],['--db=/private/database'],['--run','--run']]){
  const result=execute(args);assert.equal(result.status,2);assert.deepEqual(JSON.parse(result.stderr),{code:'INVALID_PREFLIGHT_ARGUMENTS'});
 }
});

test('disposable prepared entry reports typed missing-candidate failure before any authenticated access',async()=>{
 assert.equal(await fs.access(entry).then(()=>true,()=>false),true,'tracked prepared entry missing');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-preflight-entry-'));
 try{
  const target=path.join(root,'scripts','operations','reports-readonly-preflight.mjs');await fs.mkdir(path.dirname(target),{recursive:true});
  // Only module resolution changes in this disposable caller; its fixed cohort,
  // argument handling and sanitized catch execute unchanged against the real gate.
  const helper=pathToFileURL(fileURLToPath(new URL('../scripts/lib/reports-readonly-preflight.mjs',import.meta.url))).href;
  await fs.writeFile(target,(await fs.readFile(entry,'utf8')).replace('../lib/reports-readonly-preflight.mjs',helper));
  const result=spawnSync(process.execPath,[target,'--run'],{encoding:'utf8',windowsHide:true});
  assert.equal(result.status,2);assert.equal(result.stdout,'');
  assert.deepEqual(JSON.parse(result.stderr),{code:'READONLY_PREFLIGHT_UNAVAILABLE',stage:'candidate-files',reason:'operation-failed'});
  assert.equal(await fs.stat(path.join(root,'output')).then(()=>true,()=>false),false);
 }finally{const resolved=path.resolve(root);if(resolved.startsWith(path.resolve(os.tmpdir())+path.sep+'bpa-preflight-entry-'))await fs.rm(resolved,{recursive:true,force:true});}
});
