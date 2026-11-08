import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

test('actual unit runner bounds selected inventory only when a valid concurrency override is set',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'bpa-unit-concurrency-'));
 t.after(()=>{
  assert.equal(path.dirname(path.resolve(root)),path.resolve(tmpdir()));
  assert.match(path.basename(root),/^bpa-unit-concurrency-/);
  return rm(root,{recursive:true,force:true});
 });
 for(const directory of ['scripts','tests','deployment/node-host/node_modules/better-sqlite3','deployment/node-host/node_modules/sharp'])await mkdir(path.join(root,directory),{recursive:true});
 const runner=path.join(root,'scripts/test-unit.mjs'),capture=path.join(root,'executed.jsonl');
 await copyFile(new URL('../scripts/test-unit.mjs',import.meta.url),runner);
 await writeFile(path.join(root,'deployment/node-host/package.json'),'{}');
 // This isolated runner fixture must never install packages. Real native probes run separately.
 await writeFile(path.join(root,'deployment/node-host/node_modules/better-sqlite3/index.js'),'module.exports=class{prepare(){return{get:()=>({ok:1})}}close(){}}');
 await writeFile(path.join(root,'deployment/node-host/node_modules/sharp/index.js'),'module.exports={}');
 for(const file of ['ordinary.test.mjs','node-host-fixture.test.mjs'])await writeFile(path.join(root,'tests',file),`import test from 'node:test';import fs from 'node:fs';test('selected fixture',()=>fs.appendFileSync(process.env.BPA_UNIT_CAPTURE,JSON.stringify({file:${JSON.stringify(file)},args:process.execArgv})+'\\n'));`);
 await writeFile(path.join(root,'tests/excluded.browser.test.mjs'),"throw Error('Browser inventory must remain excluded')");
 const run=(value,args=[])=>{
  const env={...process.env,BPA_UNIT_CAPTURE:capture};
  delete env.NODE_TEST_CONTEXT;
  if(value===undefined)delete env.BPA_TEST_CONCURRENCY;else env.BPA_TEST_CONCURRENCY=value;
  return spawnSync(process.execPath,[runner,...args],{env,encoding:'utf8',timeout:15000});
 };
 for(const value of [undefined,'1','2']){
  await rm(capture,{force:true});
  const result=run(value);assert.ifError(result.error);assert.equal(result.status,0,result.stderr||result.stdout);
  const rows=(await readFile(capture,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(rows.map(row=>row.file).sort(),['node-host-fixture.test.mjs','ordinary.test.mjs']);
  if(value!==undefined)assert.ok(rows.every(row=>row.args.includes('--test-concurrency='+value)),result.stdout);
 }
 await rm(capture,{force:true});
 const hostOnly=run('2',['--node-host-only']);assert.ifError(hostOnly.error);assert.equal(hostOnly.status,0,hostOnly.stderr);
 assert.deepEqual((await readFile(capture,'utf8')).trim().split('\n').map(line=>JSON.parse(line).file),['node-host-fixture.test.mjs']);
 for(const value of ['','0','3','-1','02','2.0','2garbage',' 2']){
  await rm(capture,{force:true});
  const result=run(value);assert.ifError(result.error);assert.notEqual(result.status,0,'Unexpected acceptance: '+JSON.stringify(value));
  assert.match(result.stderr,/BPA_TEST_CONCURRENCY/);
  await assert.rejects(readFile(capture),{code:'ENOENT'});
 }
});
