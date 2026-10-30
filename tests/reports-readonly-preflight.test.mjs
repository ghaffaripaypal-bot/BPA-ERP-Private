import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import syncFs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createIntent,releasePaths,snapshotStage} from '../scripts/lib/liara-release-intent.mjs';
let preflight={};
try { preflight=await import('../scripts/lib/reports-readonly-preflight.mjs'); } catch {}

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
  await assert.rejects(()=>preflight.runFreshHostPreflight({evidenceDirectory:dir,loadRemote:async()=>{loaded=true;throw Error('credential-load-should-not-run');}}),e=>e.stage==='candidate-files'&&e.reason==='operation-failed');
  assert.equal(loaded,false);
 }finally{const resolved=path.resolve(dir);if(resolved.startsWith(path.resolve(os.tmpdir())+path.sep+'bpa-preflight-test-'))await fs.rm(resolved,{recursive:true,force:true});}
});

async function withFixture(run,{collectorSuffix='',beforeRun}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-preflight-test-')),evidence=path.join(root,'evidence'),stage=path.join(root,'stage'),remoteRoot=path.join(root,'remote');
 try{
  assert.equal(typeof preflight.runFreshHostPreflight,'function');
  const {digest,API_RULES}=await import('../scripts/lib/reports-read-safety.mjs');
  await fs.mkdir(evidence);await fs.mkdir(remoteRoot);
  const hashes={};for(const name of releasePaths){const file=path.join(stage,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,'synthetic:'+name);const copy=path.join(stage,'app-code',name);await fs.mkdir(path.dirname(copy),{recursive:true});await fs.copyFile(file,copy);hashes[name]=digest('synthetic:'+name);}
  const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',windowsHide:true}).trim(),now=Date.now(),date=n=>new Date(now-n).toISOString();
  const prepared=createIntent({version:'0.24.0',commit:head,hashes,backup:{restored:true,key:'full/production/predeploy-offline.bpaenc',sha256:'c'.repeat(64)}}),snapshot=await snapshotStage(stage),binding={runId:'offline-run',commit:head,contextDigest:snapshot.contextDigest,intent:prepared.id,backupKey:prepared.intent.backup.key,backupSha256:prepared.intent.backup.sha256};
  const files={
   'candidate-pinned.json':{runId:binding.runId,descriptor:{version:'0.24.0',commit:head},stage,snapshot,runtime:hashes},
   'candidate-preservation.json':{binding,verified:true,terminalReleaseId:'offline-release',at:date(2000),migration:{verified:true,preservingRows:true,intent:binding.intent,backup:binding.backupKey},actual:{verified:true,version:'0.24.0',enabled:'0',full:{schemaSha256:'e'.repeat(64),integrity:'ok',foreignKeys:0}}},
   'candidate-dispatch-terminal.json':{app:'bpa-erp-copy-20261015',...binding,record:{_id:'offline-release',state:'READY',type:'DEPLOY',createdAt:date(3000),message:'offline'},message:'offline',baselineIds:['old'],anchor:'old',startedAt:date(4000)},
   'publication-active.json':{binding,active:true,version:'0.24.0',acceptancePending:true,at:date(1000)},
   'expected-preservation.json':{binding,prepared}
  };
  for(const [name,value]of Object.entries(files))await fs.writeFile(path.join(evidence,name),JSON.stringify(value));
  const source=path.join(root,'audited.mjs');await fs.writeFile(source,'offline-source');
  await fs.writeFile(path.join(evidence,'live-ddl-preflight-contract.json'),JSON.stringify({allowedPaths:Object.keys(API_RULES),paths:{},sourceFiles:{[path.relative(process.cwd(),source)]:digest('offline-source')}}));
  // The collector is a synthetic host boundary; the complete emitted staging
  // commands, transport result parser, immutable checks and proof gates are real.
  await fs.writeFile(path.join(evidence,'live-ddl-preflight-remote.mjs'),`export function collectReadOnlyPreflight(config){const now=Date.now();return {...config,version:'0.24.0',actualHost:true,enabled:1,observedAt:new Date(now-1).toISOString(),observedVersion:'0.24.0',observedRuntimeSha256:config.runtimeSha256,contractSha256:hash(config.contractBytes),finalized:true,checkedAt:new Date(now-1).toISOString(),expiresAt:new Date(now+300000).toISOString(),readonly:true,queryOnly:true,schemaSha256:config.preservedBaselineSchemaSha256,paths:Object.fromEntries(JSON.parse(config.contractBytes).allowedPaths.map(p=>[p,{allowed:true,evidence:{objects:[],columns:{}}}]))${collectorSuffix}};}import {createHash}from'node:crypto';const hash=x=>createHash('sha256').update(x).digest('hex');`);
  let commands=0,loaded=0;
  const redirect=n=>n==='/tmp'?remoteRoot:typeof n==='string'&&n.startsWith('/tmp/bpa-rpt-preflight-')?path.join(remoteRoot,n.slice(5)):n;
  const fakeFs=new Proxy(syncFs,{get:(target,key)=>key==='realpathSync'?n=>{target.realpathSync(redirect(n));return n;}:typeof target[key]==='function'?((...args)=>target[key](redirect(args[0]),...args.slice(1))):target[key]});
  const require=createRequire(import.meta.url);
  const loadRemote=async()=>{loaded++;return async script=>{commands++;const logs=[];await new Function('require','console','return '+script)(name=>name==='node:fs'?fakeFs:name==='node:url'?{pathToFileURL:n=>pathToFileURL(redirect(n))}:require(name),{log:s=>logs.push(s)});assert.equal(logs.length,1);return JSON.parse(logs[0].slice('BPA_RELEASE_RESULT '.length));};};
  if(beforeRun)await beforeRun({files,evidence,source});
  await run({evidence,files,source,loadRemote,counts:()=>({commands,loaded})});
 }finally{const resolved=path.resolve(root);if(resolved.startsWith(path.resolve(os.tmpdir())+path.sep+'bpa-preflight-test-'))await fs.rm(resolved,{recursive:true,force:true});}
}

test('complete controlled staging returns fresh bound readonly proof and saves it exclusively',async()=>{
 await withFixture(async({evidence,loadRemote,counts})=>{
  const proof=await preflight.runFreshHostPreflight({evidenceDirectory:evidence,loadRemote});
  assert.equal(proof.validated,true);assert.equal(proof.readonly,true);assert.equal(proof.queryOnly,true);
  assert.ok(counts().commands>3);assert.equal(counts().loaded,1);
  const saved=await fs.readFile(path.join(evidence,'live-preflight-observation.json'),'utf8');
  await assert.rejects(()=>preflight.runFreshHostPreflight({evidenceDirectory:evidence,loadRemote}),e=>e.stage==='observation-slot');
  assert.equal(await fs.readFile(path.join(evidence,'live-preflight-observation.json'),'utf8'),saved);assert.equal(counts().loaded,1);
 });
});

test('source drift and candidate binding drift fail before transport initialization',async()=>{
 for(const beforeRun of [async({source})=>fs.writeFile(source,'changed'),async({evidence,files})=>{files['publication-active.json'].binding.runId='foreign';await fs.writeFile(path.join(evidence,'publication-active.json'),JSON.stringify(files['publication-active.json']));}]){
  await withFixture(async({evidence,loadRemote,counts})=>{
   await assert.rejects(()=>preflight.runFreshHostPreflight({evidenceDirectory:evidence,loadRemote}),e=>['source-contract','candidate-binding'].includes(e.stage));
   assert.deepEqual(counts(),{commands:0,loaded:0});
  },{beforeRun});
 }
});

test('remote nonce readonly expiry runtime and scope drift fail without saving an observation',async()=>{
 for(const collectorSuffix of [",acceptanceNonce:'foreign'",',queryOnly:false',",expiresAt:'2000-01-01T00:00:00Z'",",observedRuntimeSha256:'0'.repeat(64)",',paths:{}']){
  await withFixture(async({evidence,loadRemote})=>{
   await assert.rejects(()=>preflight.runFreshHostPreflight({evidenceDirectory:evidence,loadRemote}),e=>['observation-nonce','observation-validation'].includes(e.stage));
   assert.equal(await fs.stat(path.join(evidence,'live-preflight-observation.json')).then(()=>true,()=>false),false);
  },{collectorSuffix});
 }
});

test('frozen context and exact runtime manifest reject extra files before credentials',async()=>{
 for(const beforeRun of [async({files})=>fs.writeFile(path.join(files['candidate-pinned.json'].stage,'Dockerfile'),'later-context'),async({files})=>fs.writeFile(path.join(files['candidate-pinned.json'].stage,'app-code','extra.js'),'later-runtime')]){
  await withFixture(async({evidence,loadRemote,counts})=>{
   await assert.rejects(()=>preflight.runFreshHostPreflight({evidenceDirectory:evidence,loadRemote}),e=>e.stage==='frozen-stage');
   assert.deepEqual(counts(),{commands:0,loaded:0});
  },{beforeRun});
 }
});

test('candidate files changed during controlled staging prevent proof persistence',async()=>{
 await withFixture(async({evidence,loadRemote})=>{
  const remote=await loadRemote();let changed=false;
  await assert.rejects(()=>preflight.runFreshHostPreflight({evidenceDirectory:evidence,loadRemote:async()=>async script=>{
   const result=await remote(script);
   if(!changed){changed=true;await fs.appendFile(path.join(evidence,'candidate-pinned.json'),' ');}
   return result;
  }}),e=>e.stage==='candidate-recheck');
  assert.equal(await fs.stat(path.join(evidence,'live-preflight-observation.json')).then(()=>true,()=>false),false);
 });
});

test('collector throw remains fail closed with a typed observation error',async()=>{
 await withFixture(async({evidence,loadRemote})=>{
  await fs.writeFile(path.join(evidence,'live-ddl-preflight-remote.mjs'),"export function collectReadOnlyPreflight(){throw Error('SECRET token private-row');}");
  await assert.rejects(()=>preflight.runFreshHostPreflight({evidenceDirectory:evidence,loadRemote}),e=>e.stage==='remote-observation'&&e.reason==='operation-failed'&&!e.stack.includes('SECRET'));
  assert.equal(await fs.stat(path.join(evidence,'live-preflight-observation.json')).then(()=>true,()=>false),false);
 });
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
 await withFixture(async({evidence,loadRemote,counts})=>{
  const link=path.join(path.dirname(evidence),'cohort-link');await fs.symlink(evidence,link,process.platform==='win32'?'junction':'dir');
  await assert.rejects(()=>preflight.runFreshHostPreflight({evidenceDirectory:link,loadRemote}),e=>e.stage==='candidate-files');
  assert.deepEqual(counts(),{commands:0,loaded:0});
 });
});
