import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import syncFs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createIntent,releasePaths,snapshotStage} from '../scripts/lib/liara-release-intent.mjs';
let preflight={};
try { preflight=await import('../scripts/lib/reports-readonly-preflight.mjs'); } catch { /* best-effort: failure is intentionally ignored */ }

// Break caught: transport errors and host exceptions disappear behind a generic catch.
test('controlled transport failures retain a typed stage and disclose no raw error',async()=>{
 assert.equal(typeof preflight.executePreflightPlan,'function');
 const plan=preflight.stagePreflightPlan('export const collectReadOnlyPreflight=()=>({})','{}',{},'offline');
 for(const [index,stage] of [[0,'remote-directory'],[1,'remote-upload'],[plan.scripts.length-1,'remote-observation']]){
  let call=0;
  await assert.rejects(()=>preflight.executePreflightPlan(plan,async()=>{
   if(call++===index){const error=Error('token=SECRET /private/session business-row');error.reason='timeout';throw error;}
   return {staged:true};
  }),error=>{
   assert.equal(error.name,'ReadOnlyPreflightError');
   assert.equal(error.stage,stage);assert.equal(error.reason,'timeout');
   assert.deepEqual(JSON.parse(JSON.stringify(error)),{code:'READONLY_PREFLIGHT_UNAVAILABLE',stage,reason:'timeout'});
   assert.doesNotMatch(error.stack,/SECRET|private\/session|business-row/);return true;
  });
 }
});

// Break caught: remote Node errors emit no structured result and lose the failing stage.
test('staged command emits a bounded typed directory failure without raw filesystem details',async()=>{
 assert.equal(typeof preflight.stagePreflightPlan,'function');
 const plan=preflight.stagePreflightPlan('export const collectReadOnlyPreflight=()=>({})','{}',{},'offline'),logs=[];
 const fakeFs={lstatSync(){throw Error('token=SECRET /private/path');}};
 vm.runInNewContext(plan.scripts[0],{require:n=>{assert.equal(n,'node:fs');return fakeFs;},console:{log:s=>logs.push(s)}});
 assert.equal(logs.length,1);
 assert.deepEqual(JSON.parse(logs[0].slice('BPA_RELEASE_RESULT '.length)),{preflightError:{stage:'remote-directory',reason:'operation-failed'}});
 assert.doesNotMatch(logs[0],/SECRET|private/);
});

test('unconfirmed staging never reaches collector and arbitrary remote error values are sanitized',async()=>{
 assert.equal(typeof preflight.executePreflightPlan,'function');
 const plan=preflight.stagePreflightPlan('export const collectReadOnlyPreflight=()=>({})','{}',{},'offline');
 await assert.rejects(()=>preflight.executePreflightPlan(plan,async()=>({staged:false})),e=>e.stage==='remote-directory'&&e.reason==='unconfirmed');
 await assert.rejects(()=>preflight.executePreflightPlan(plan,async()=>({preflightError:{stage:'SECRET',reason:'token=SECRET'}})),e=>e.stage==='remote-directory'&&e.reason==='invalid-result'&&!JSON.stringify(e).includes('SECRET'));
});

test('missing local evidence fails with a local typed error before loading credentials',async()=>{
 assert.equal(typeof preflight.runFreshHostPreflight,'function');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-preflight-test-'));let loaded=false;
 try{
  await assert.rejects(()=>runPreflight({evidenceDirectory:dir,loadRemote:async()=>{loaded=true;throw Error('credential-load-should-not-run');}}),e=>e.stage==='candidate-files'&&e.reason==='operation-failed');
  assert.equal(loaded,false);
 }finally{const resolved=path.resolve(dir);if(resolved.startsWith(path.resolve(os.tmpdir())+path.sep+'bpa-preflight-test-'))await fs.rm(resolved,{recursive:true,force:true});}
});

// The committed reviewed template pins sources of an earlier release. Fixtures stage a
// template bound to their own synthetic commit, so the fail-closed hash comparison is exercised for real.
const runPreflight=options=>preflight.runFreshHostPreflight({reviewedRoot:options.repositoryRoot,...options});
async function withFixture(run,{collectorSuffix='',beforeRun,hostFault='',sourceVariant=false,tickingClock=false,extraSource=null,extraRuntimeFiles={}}={}){
 const fixtureBase=path.resolve(os.tmpdir());
 const root=await fs.mkdtemp(path.join(fixtureBase,'bpa-preflight-test-')),evidence=path.join(root,'evidence'),stage=path.join(root,'stage'),remoteRoot=path.join(root,'remote');
 const slot='__preflight_'+path.basename(root).replaceAll('-','_');
 try{
  assert.equal(typeof preflight.runFreshHostPreflight,'function');
  const {digest}=await import('../scripts/lib/reports-read-safety.mjs'),{DatabaseSync}=await import('node:sqlite');
  const committedTemplate=JSON.parse(await fs.readFile(new URL('../scripts/lib/reports-readonly-contract.json',import.meta.url),'utf8'));
  const template={...committedTemplate,sourceFiles:Object.fromEntries(await Promise.all(Object.keys(committedTemplate.sourceFiles).map(async name=>[name,digest(await fs.readFile(path.resolve(name)))])))};
  const required=[...Object.keys(template.sourceFiles),'scripts/lib/reports-readonly-contract.json'];
  const sourceFiles={};
  for(const name of required){let bytes=name==='scripts/lib/reports-readonly-contract.json'?Buffer.from(JSON.stringify(template,null,2)+'\n'):await fs.readFile(path.resolve(name));if(sourceVariant&&name==='app/api/warehouses/route.ts')bytes=Buffer.concat([bytes,Buffer.from('\n// committed but not reviewed by this schema template\n')]);const file=path.join(root,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);sourceFiles[name]=digest(bytes);}
  if(extraSource){const {name,bytes}=extraSource;await fs.writeFile(path.join(root,name),bytes);sourceFiles[name]=digest(bytes);required.push(name);}
  const source=path.join(root,'audited.mjs');await fs.writeFile(source,'offline-source');sourceFiles['audited.mjs']=digest('offline-source');
  const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']});
  git(['init','-q']);git(['add','--',...required,'audited.mjs']);git(['-c','user.name=Offline Test','-c','user.email=offline@example.invalid','commit','-qm','synthetic source audit']);
  const head=git(['rev-parse','HEAD']).trim(),now=Date.now(),date=n=>new Date(now-n).toISOString();
  await fs.mkdir(evidence);await fs.mkdir(remoteRoot);
  const dbFile=path.join(root,'host.sqlite'),db=new DatabaseSync(dbFile);
  const objects=new Map(Object.values(template.paths).flatMap(x=>x.objects).map(o=>[o.type+':'+o.name,o]));
  for(const object of [...objects.values()].sort((a,b)=>a.type==='table'?-1:b.type==='table'?1:0))db.exec(object.sql);
  for(const rule of Object.values(template.paths))for(const [table,columns]of Object.entries(rule.columns)){
   const present=new Set(db.prepare('PRAGMA table_info("'+table+'")').all().map(c=>c.name));
   for(const column of columns){const name=typeof column==='string'?column:column.name;if(!present.has(name)){db.exec('ALTER TABLE "'+table+'" ADD COLUMN "'+name+'" TEXT');present.add(name);}}
  }
  const schema=digest(db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all());db.close();
  const runtimeContents={...Object.fromEntries(releasePaths.map(name=>[name,name==='private-config.json'?JSON.stringify({version:hostFault==='version'?'0.23.1':'0.24.0'}):'synthetic:'+name])),...extraRuntimeFiles};
  const hashes={};for(const [name,content]of Object.entries(runtimeContents)){const file=path.join(stage,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,content);const copy=path.join(stage,'app-code',name);await fs.mkdir(path.dirname(copy),{recursive:true});await fs.copyFile(file,copy);hashes[name]=digest(content);}
  const prepared=createIntent({version:'0.24.0',commit:head,hashes,backup:{restored:true,key:'full/production/predeploy-offline.bpaenc',sha256:'c'.repeat(64)}}),snapshot=await snapshotStage(stage),binding={runId:'offline-run',commit:head,contextDigest:snapshot.contextDigest,intent:prepared.id,backupKey:prepared.intent.backup.key,backupSha256:prepared.intent.backup.sha256};
  const files={
   'candidate-pinned.json':{runId:binding.runId,descriptor:{version:'0.24.0',commit:head},stage,snapshot,runtime:hashes},
   'candidate-preservation.json':{binding,verified:true,terminalReleaseId:'offline-release',at:date(2000),migration:{verified:true,preservingRows:true,intent:binding.intent,backup:binding.backupKey},actual:{verified:true,version:'0.24.0',enabled:'0',full:{schemaSha256:hostFault==='schema'?'e'.repeat(64):schema,integrity:'ok',foreignKeys:0}}},
   'candidate-dispatch-terminal.json':{app:'bpa-erp-copy-20261015',...binding,record:{_id:'offline-release',state:'READY',type:'DEPLOY',createdAt:date(3000),message:'offline'},message:'offline',baselineIds:['old'],anchor:'old',startedAt:date(4000)},
   'publication-active.json':{binding,active:true,version:'0.24.0',acceptancePending:true,at:date(1000)},
   'expected-preservation.json':{binding,prepared}
  };
  for(const [name,value]of Object.entries(files))await fs.writeFile(path.join(evidence,name),JSON.stringify(value));
  await fs.writeFile(path.join(evidence,'live-ddl-preflight-contract.json'),JSON.stringify({...template,sourceFiles}));
  await fs.copyFile(new URL('../scripts/lib/reports-readonly-collector.mjs',import.meta.url),path.join(evidence,'live-ddl-preflight-remote.mjs'));
  let commands=0,loaded=0;
  const redirect=n=>n==='/tmp'?remoteRoot:typeof n==='string'&&n.startsWith('/tmp/bpa-rpt-preflight-')?path.join(remoteRoot,n.slice(5)):typeof n==='string'&&n.startsWith('/app/')?path.join(stage,'app-code',n.slice(5)):n;
  const fakeFs=new Proxy(syncFs,{get:(target,key)=>key==='realpathSync'?n=>{target.realpathSync(redirect(n));return n;}:typeof target[key]==='function'?((...args)=>{
   if(hostFault==='unknown'&&args[0]==='/app/private-config.json')throw Error('QUERY_ONLY_REQUIRED token=SECRET');
   const newChunk='/app/public/_next/static/chunks/ManagementReportsView-new.js';
   if(key==='readFileSync'&&hostFault==='missing-new-chunk'&&args[0]===newChunk)throw Error('ENOENT synthetic missing chunk');
   if(key==='readFileSync'&&((hostFault==='changed-new-chunk'&&args[0]===newChunk)||(hostFault==='changed-preload-html'&&args[0]==='/app/public/index.html'))){const bytes=target[key](redirect(args[0]),...args.slice(1));return Buffer.from(bytes.toString('utf8').replaceAll('\n','\r\n'));}
   return target[key](redirect(args[0]),...args.slice(1));
  }):target[key]});
  // Only host dependency resolution is remapped. The fixed audited collector's
  // environment, version, runtime, SQL, query_only and schema checks all execute.
  class ReadonlyDatabase{
   constructor(file,options){assert.equal(file,'/app/data/runtime/erp.sqlite');assert.deepEqual(options,{readonly:true,fileMustExist:true});this.db=new DatabaseSync(dbFile,{readOnly:true});}
   pragma(sql,{simple=false}={}){if(hostFault==='query-only'&&sql==='query_only')return 0;const rows=this.db.prepare('PRAGMA '+sql).all();return simple?Object.values(rows[0])[0]:rows;}
   prepare(sql){return this.db.prepare(sql);}
   transaction(fn){return()=>{this.db.exec('BEGIN');try{const value=fn();this.db.exec('COMMIT');return value;}catch(error){this.db.exec('ROLLBACK');throw error;}};}
   close(){this.db.close();}
  }
  let ticks=0;const clockBase=Date.now()-1000;
  class HostDate extends Date{constructor(...args){super(...(args.length?args:[clockBase+ticks++]));}static now(){return clockBase+ticks++;}}
  globalThis[slot]={fs:fakeFs,path:path.posix,Database:ReadonlyDatabase,Date:tickingClock?HostDate:Date,env:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'1'}};
  const require=createRequire(import.meta.url);
  const moduleUrl=file=>{
   const text=syncFs.readFileSync(redirect(file),'utf8').replace("const require=createRequire('/app/package.json'),Database=require('better-sqlite3');",`const Database=globalThis.${slot}.Database;`).replace("import fs from 'node:fs';",`const fs=globalThis.${slot}.fs;`).replace("import path from 'node:path';",`const path=globalThis.${slot}.path;`).replaceAll('process.env.',`globalThis.${slot}.env.`);
   return {href:'data:text/javascript;base64,'+Buffer.from(`const Date=globalThis.${slot}.Date;\n`+text).toString('base64')};
  };
  const loadRemote=async()=>{loaded++;return async script=>{commands++;const logs=[];await new Function('require','console','return '+script)(name=>name==='node:fs'?fakeFs:name==='node:url'?{pathToFileURL:moduleUrl}:require(name),{log:s=>logs.push(s)});assert.equal(logs.length,1);let result=JSON.parse(logs[0].slice('BPA_RELEASE_RESULT '.length));if(result.acceptanceNonce&&collectorSuffix)result=new Function('result','return ({...result'+collectorSuffix+'})')(result);return result;};};
  if(beforeRun)await beforeRun({repositoryRoot:root,files,evidence,source});
  await run({repositoryRoot:root,evidence,files,source,loadRemote,counts:()=>({commands,loaded})});
 }finally{delete globalThis[slot];const resolved=path.resolve(root);if(resolved.startsWith(fixtureBase+path.sep+'bpa-preflight-test-'))await fs.rm(resolved,{recursive:true,force:true});}
}

test('complete controlled staging returns fresh bound readonly proof and saves it exclusively',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
  const proof=await runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote});
  assert.equal(proof.validated,true);assert.equal(proof.readonly,true);assert.equal(proof.queryOnly,true);
  assert.ok(counts().commands>3);assert.equal(counts().loaded,1);
  const saved=await fs.readFile(path.join(evidence,'live-preflight-observation.json'),'utf8');
  await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>e.stage==='observation-slot');
  assert.equal(await fs.readFile(path.join(evidence,'live-preflight-observation.json'),'utf8'),saved);assert.equal(counts().loaded,1);
 });
});

test('source drift and candidate binding drift fail before transport initialization',async()=>{
 for(const beforeRun of [async({source})=>fs.writeFile(source,'changed'),async({evidence,files})=>{files['publication-active.json'].binding.runId='foreign';await fs.writeFile(path.join(evidence,'publication-active.json'),JSON.stringify(files['publication-active.json']));}]){
  await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
   await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>['source-contract','candidate-binding'].includes(e.stage));
   assert.deepEqual(counts(),{commands:0,loaded:0});
  },{beforeRun});
 }
});

test('remote nonce readonly expiry runtime and scope drift fail without saving an observation',async()=>{
 for(const collectorSuffix of [",acceptanceNonce:'foreign'",',queryOnly:false',",expiresAt:'2000-01-01T00:00:00Z'",",observedRuntimeSha256:'0'.repeat(64)",',paths:{}']){
  await withFixture(async({repositoryRoot,evidence,loadRemote})=>{
   await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>['observation-nonce','observation-validation'].includes(e.stage));
   assert.equal(await fs.stat(path.join(evidence,'live-preflight-observation.json')).then(()=>true,()=>false),false);
  },{collectorSuffix});
 }
});

test('frozen context and exact runtime manifest reject extra files before credentials',async()=>{
 for(const beforeRun of [async({files})=>fs.writeFile(path.join(files['candidate-pinned.json'].stage,'Dockerfile'),'later-context'),async({files})=>fs.writeFile(path.join(files['candidate-pinned.json'].stage,'app-code','extra.js'),'later-runtime')]){
  await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
   await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>e.stage==='frozen-stage');
   assert.deepEqual(counts(),{commands:0,loaded:0});
  },{beforeRun});
 }
});

test('candidate files changed during controlled staging prevent proof persistence',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote})=>{
  const remote=await loadRemote();let changed=false;
  await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote:async()=>async script=>{
   const result=await remote(script);
   if(!changed){changed=true;await fs.appendFile(path.join(evidence,'candidate-pinned.json'),' ');}
   return result;
  }}),e=>e.stage==='candidate-recheck');
  assert.equal(await fs.stat(path.join(evidence,'live-preflight-observation.json')).then(()=>true,()=>false),false);
 });
});

test('unknown collector dependency failures remain generic and fail closed',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote})=>{
  await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>e.stage==='remote-observation'&&e.reason==='operation-failed'&&!e.stack.includes('SECRET'));
  assert.equal(await fs.stat(path.join(evidence,'live-preflight-observation.json')).then(()=>true,()=>false),false);
 },{hostFault:'unknown'});
});

test('audited read policy still rejects writes origin scope query and expired proof',async()=>{
 const {readDecision,validatePreflight}=await import('../scripts/lib/reports-read-safety.mjs'),proof={validated:true,expiresAt:new Date(Date.now()+300000).toISOString(),paths:{'/api/production-plans':{allowed:true}}};
 assert.equal(readDecision('GET',new URL('https://erp.evotecmed.com/api/production-plans'),proof).forward,true);
 for(const [method,url,p]of [
  ['POST','https://erp.evotecmed.com/api/production-plans',proof],
  ['GET','https://foreign.invalid/api/production-plans',proof],
  ['GET','https://erp.evotecmed.com/api/chat',proof],
  ['HEAD','https://erp.evotecmed.com/api/production-plans?refreshSource=1',proof],
  ['GET','https://erp.evotecmed.com/api/production-plans',{...proof,expiresAt:'2000-01-01T00:00:00Z'}]
 ])assert.equal(readDecision(method,new URL(url),p).forward,false);
 assert.equal(validatePreflight({...proof,actualHost:true,readonly:true,queryOnly:true},{}).valid,false);
});

test('a symlinked evidence cohort cannot redirect the fixed candidate file boundary',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
  const link=path.join(path.dirname(evidence),'cohort-link');await fs.symlink(evidence,link,process.platform==='win32'?'junction':'dir');
  await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:link,loadRemote}),e=>e.stage==='candidate-files');
  assert.deepEqual(counts(),{commands:0,loaded:0});
 });
});

test('exact audited collector invariant failures retain distinct finite safe reasons',async()=>{
 for(const [hostFault,reason]of [['query-only','query-only-required'],['version','host-version-mismatch'],['schema','preserved-schema-mismatch'],['unknown','operation-failed']]){
  await withFixture(async({repositoryRoot,evidence,loadRemote})=>{
   await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>{assert.equal(e.stage,'remote-observation');assert.equal(e.reason,reason);assert.doesNotMatch(e.stack,/SECRET/);return true;});
  },{hostFault});
 }
});

test('missing or empty source audit contract fails locally before authenticated initialization',async()=>{
 for(const change of [c=>delete c.sourceFiles,c=>c.sourceFiles={},c=>c.sourceFiles={'../private.js':'a'.repeat(64)},c=>c.allowedPaths=['/api/production-plans']]){
  await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
   const file=path.join(evidence,'live-ddl-preflight-contract.json'),contract=JSON.parse(await fs.readFile(file,'utf8'));change(contract);await fs.writeFile(file,JSON.stringify(contract));
   await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>e.stage==='source-contract');
   assert.deepEqual(counts(),{commands:0,loaded:0});
  });
 }
});

test('linked contract or collector files cannot cross the fixed audited boundary',async()=>{
 for(const name of ['live-ddl-preflight-contract.json','live-ddl-preflight-remote.mjs']){
  await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
   const file=path.join(evidence,name),target=path.join(evidence,'saved-'+name);await fs.rename(file,target);await (process.platform==='win32'?fs.link(target,file):fs.symlink(target,file,'file'));
   await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>['source-contract','command-plan'].includes(e.stage));
   assert.deepEqual(counts(),{commands:0,loaded:0});
  });
 }
});

test('substituting any untracked collector bytes fails before transport even when behavior is unchanged',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
  await fs.appendFile(path.join(evidence,'live-ddl-preflight-remote.mjs'),'\n// substituted untracked bytes');
  await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>e.stage==='source-contract');
  assert.deepEqual(counts(),{commands:0,loaded:0});
 });
});

test('a matching source hash cannot substitute a modified or untracked source for pinned HEAD',async()=>{
 for(const name of ['audited.mjs','untracked.mjs']){
  await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
   const {digest}=await import('../scripts/lib/reports-read-safety.mjs'),file=path.join(evidence,'live-ddl-preflight-contract.json'),contract=JSON.parse(await fs.readFile(file,'utf8'));
   await fs.writeFile(path.join(repositoryRoot,name),'modified-source');contract.sourceFiles[name]=digest('modified-source');await fs.writeFile(file,JSON.stringify(contract));
   await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>e.stage==='source-contract');
   assert.deepEqual(counts(),{commands:0,loaded:0});
  });
 }
});

test('a freshly committed and repinned source cannot reuse stale reviewed schema predicates',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
  await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>e.stage==='source-contract');
  assert.deepEqual(counts(),{commands:0,loaded:0});
 },{sourceVariant:true});
});

test('a one millisecond host clock tick cannot make the audited collector reject its own expiry',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote})=>{
  const proof=await runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote});
  assert.equal(proof.validated,true);
  assert.equal(Date.parse(proof.expiresAt)-Date.parse(proof.checkedAt),600000);
 },{tickingClock:true});
});

test('committed binary or malformed UTF8 source audits fail closed before credentials',async()=>{
 for(const extraSource of [{name:'binary.bin',bytes:Buffer.from([0,255,254])},{name:'malformed.mjs',bytes:Buffer.from([0xc3,0x28])}]){
  await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
   await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>e.stage==='source-contract');
   assert.deepEqual(counts(),{commands:0,loaded:0});
  },{extraSource});
 }
});

const generatedRuntimeBundle={
 ...Object.fromEntries(Array.from({length:120},(_,i)=>[`public/_next/static/chunks/generated-${i}.js`,`export const value${i}=${i};\n`])),
 'public/_next/static/chunks/ManagementReportsView-new.js':'export const report="reviewed";\n',
 'public/index.html':'<!doctype html>\n<script type="module">void import("/_next/static/chunks/ManagementReportsView-new.js");</script>\n',
};

test('the complete derived runtime inventory includes newly generated chunks and compiled preload HTML',async()=>{
 await withFixture(async({repositoryRoot,evidence,files,loadRemote})=>{
  const proof=await runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote});
  assert.equal(proof.validated,true);
  for(const name of Object.keys(generatedRuntimeBundle))assert.ok(Object.hasOwn(files['candidate-pinned.json'].runtime,name));
  assert.equal(proof.runtimeSha256,proof.observedRuntimeSha256);
 },{extraRuntimeFiles:generatedRuntimeBundle});
});

test('a partial candidate runtime list cannot omit a newly generated chunk before authentication',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
  await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>e.stage==='runtime-tree');
  assert.deepEqual(counts(),{commands:0,loaded:0});
 },{extraRuntimeFiles:generatedRuntimeBundle,beforeRun:async({evidence,files})=>{
  delete files['candidate-pinned.json'].runtime['public/_next/static/chunks/ManagementReportsView-new.js'];
  await fs.writeFile(path.join(evidence,'candidate-pinned.json'),JSON.stringify(files['candidate-pinned.json']));
 }});
});

test('missing chunks or byte-only changes to new chunks and compiled preload HTML reject host observation',async()=>{
 for(const hostFault of ['missing-new-chunk','changed-new-chunk','changed-preload-html']){
  await withFixture(async({repositoryRoot,evidence,loadRemote})=>{
   await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),e=>e.stage==='remote-observation'&&(hostFault==='missing-new-chunk'?e.reason==='operation-failed':e.reason==='runtime-digest-mismatch'));
   assert.equal(await fs.stat(path.join(evidence,'live-preflight-observation.json')).then(()=>true,()=>false),false);
  },{extraRuntimeFiles:generatedRuntimeBundle,hostFault});
 }
});

test('whole controlled preflight accepts an exact reviewed workbench stylesheet bound to HEAD',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote})=>{
  const contract=JSON.parse(await fs.readFile(path.join(evidence,'live-ddl-preflight-contract.json'),'utf8'));
  assert.match(contract.sourceFiles['app/workbench.css'],/^[a-f0-9]{64}$/);
  const proof=await runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote});
  assert.equal(proof.validated,true);
 });
});

test('valid committed CSS outside the exact reviewed source set still fails before credentials',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
  await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),error=>error.stage==='source-contract');
  assert.deepEqual(counts(),{commands:0,loaded:0});
 },{extraSource:{name:'unreviewed.css',bytes:Buffer.from('body{color:navy}\n')}});
});

for(const [label,value]of [['missing',undefined],['null',null],['empty',''],['number',17],['boolean',false],['array',[]],['object',{}]]){
 test(`terminal message ${label} fails whole preflight before credentials`,async()=>{
  await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
   const outcome=await runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}).then(proof=>({proof}),error=>({error}));
   assert.deepEqual(counts(),{commands:0,loaded:0});
   assert.equal(outcome.error?.stage,'candidate-binding');
   assert.equal(outcome.proof,undefined);
  },{beforeRun:async({files,evidence})=>{
   const terminal=files['candidate-dispatch-terminal.json'];
   if(value===undefined){delete terminal.message;delete terminal.record.message;}
   else{terminal.message=value;terminal.record.message=value;}
   await fs.writeFile(path.join(evidence,'candidate-dispatch-terminal.json'),JSON.stringify(terminal));
  }});
 });
}

async function prepareTruncatedTerminal({files,evidence},fault=''){
 const {digest}=await import('../scripts/lib/reports-read-safety.mjs'),terminal=files['candidate-dispatch-terminal.json'],candidate=files['candidate-pinned.json'];
 terminal.message='BPA offline synthetic full terminal message requiring authenticated runtime proof';
 terminal.record.message=terminal.message.slice(0,50);
 terminal.terminalVerifiedAt=files['candidate-preservation.json'].at;
 const identity={version:candidate.descriptor.version,commit:terminal.commit,contextDigest:terminal.contextDigest,intent:terminal.intent,runId:terminal.runId};
 terminal.truncationProof={verified:true,kind:'fresh-authenticated-full-runtime',observedLimit:50,recordId:terminal.record._id,fullMessage:terminal.message,identity,runtimeDigest:digest(Object.keys(candidate.runtime).sort().map(n=>[n,candidate.runtime[n]])),runtimeFiles:Object.keys(candidate.runtime).length,preparedIntentVerified:true,environment:'liara-production',enabled:'0',checkedAt:terminal.record.createdAt,providerSnapshot:[{_id:'old'},structuredClone(terminal.record)]};
 if(fault==='missing')delete terminal.truncationProof;
 if(fault==='runtime')terminal.truncationProof.runtimeDigest='0'.repeat(64);
 await fs.writeFile(path.join(evidence,'candidate-dispatch-terminal.json'),JSON.stringify(terminal));
}

test('terminal message valid truncation proof still passes whole controlled preflight',async()=>{
 await withFixture(async({repositoryRoot,evidence,loadRemote})=>{
  const proof=await runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote});
  assert.equal(proof.validated,true);
 },{beforeRun:prepareTruncatedTerminal});
});

test('terminal message truncation without matching runtime proof still fails before credentials',async()=>{
 for(const fault of ['missing','runtime'])await withFixture(async({repositoryRoot,evidence,loadRemote,counts})=>{
  await assert.rejects(()=>runPreflight({repositoryRoot,evidenceDirectory:evidence,loadRemote}),error=>error.stage==='candidate-binding');
  assert.deepEqual(counts(),{commands:0,loaded:0});
 },{beforeRun:context=>prepareTruncatedTerminal(context,fault)});
});
