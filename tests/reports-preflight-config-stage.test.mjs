import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {stagePreflightPlan,executePreflightPlan} from '../scripts/lib/reports-readonly-preflight.mjs';
import {liaraMaintenanceCommand} from '../scripts/lib/liara-maintenance-command.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const paths=JSON.parse(await fs.readFile(new URL('./fixtures/reports-preflight-runtime-paths.json',import.meta.url),'utf8')).runtimePaths;
const config={runtimePaths:paths,runtimeSha256:hash('representative complete runtime'),runId:'9f148450-653e-4cb1-8080-4639502b1d19',candidateIntent:hash('representative candidate intent'),candidatePinnedSha256:hash('representative candidate pin'),candidatePreservationSha256:hash('representative preservation'),preservedBaselineSchemaSha256:hash('representative schema'),finalizedAt:'2026-10-30T14:27:12.161Z'};

test('the real expanded local runtime path inventory fits the unchanged authenticated command budget losslessly',async()=>{
 const moduleBytes=await fs.readFile(new URL('../scripts/lib/reports-readonly-collector.mjs',import.meta.url)),contractBytes=await fs.readFile(new URL('../scripts/lib/reports-readonly-contract.json',import.meta.url));
 let plan;assert.doesNotThrow(()=>{plan=stagePreflightPlan(moduleBytes,contractBytes,config,'87444f50-626e-4b9e-8371-f2dd9cb79981');});
 for(const script of plan.scripts){const command=liaraMaintenanceCommand(script),bytes=Buffer.byteLength('/v1/exec?'+new URLSearchParams({token:'x'.repeat(1024),cmd:command,project_id:'bpa-erp-copy-20261015',teamID:''}));assert.ok(bytes<=7000);}
});

// Probe only the planner's wire/FS boundary here; authorization tests execute the
// fixed trusted collector through runFreshHostPreflight in the integration file.
async function withStagedProbe(run){
 const parent=path.resolve(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'bpa-config-stage-'));
 try{
  const input={...config,label:'آزمون "نقل قول"\nبدون تغییر',acceptanceNonce:'caller-nonce',contractBytes:'caller-contract'};
  const probe='export function collectReadOnlyPreflight({contractBytes,...input}){return {...input,contractText:Buffer.from(contractBytes).toString("utf8")};}';
  const plan=stagePreflightPlan(probe,'{"pinned":true}',input,'fresh-planner-nonce'),directory=path.join(root,path.posix.basename(plan.dir)),file=path.join(directory,'config.json');
  const redirect=value=>value==='/tmp'?root:typeof value==='string'&&value.startsWith(plan.dir)?path.join(root,value.slice(5)):value;
  const fakeFs=new Proxy(syncFs,{get:(target,key)=>key==='realpathSync'?value=>{target.realpathSync(redirect(value));return value;}:typeof target[key]==='function'?((...args)=>target[key](redirect(args[0]),...args.slice(1))):target[key]});
  const require=createRequire(import.meta.url);
  const execute=async({before,after}={})=>{
   let index=0;return executePreflightPlan(plan,async script=>{
    const current=index++;if(before)await before({index:current,last:current===plan.scripts.length-1});
    const logs=[];await new Function('require','console','return '+script)(name=>name==='node:fs'?fakeFs:name==='node:url'?{pathToFileURL:value=>pathToFileURL(redirect(value))}:require(name),{log:value=>logs.push(value)});
    if(after)await after({index:current,last:current===plan.scripts.length-1});
    assert.equal(logs.length,1);return JSON.parse(logs[0].slice('BPA_RELEASE_RESULT '.length));
   });
  };
  await run({root,directory,file,input,plan,execute});
 }finally{if(path.dirname(root)===parent&&path.basename(root).startsWith('bpa-config-stage-'))await fs.rm(root,{recursive:true,force:true});}
}

test('hashed config staging round-trips every runtime path and Unicode while retaining trusted nonce and contract precedence',async()=>{
 await withStagedProbe(async({file,input,execute})=>{
  const result=await execute();assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),input);
  assert.deepEqual(result.runtimePaths,paths);assert.equal(result.label,input.label);
  assert.equal(result.acceptanceNonce,'fresh-planner-nonce');assert.equal(result.contractText,'{"pinned":true}');
 });
});

test('tampered or foreign config JSON fails its exact hash before use without leaking contents',async()=>{
 await withStagedProbe(async({file,execute})=>{
  await assert.rejects(()=>execute({before:async({last})=>{if(last)await fs.writeFile(file,'{"runId":"SECRET-token-foreign-config"}');}}),error=>error.stage==='remote-observation'&&error.reason==='tmp-sha-mismatch'&&!JSON.stringify(error).includes('SECRET'));
 });
});

test('a truncated config prefix is rejected before the next append',async()=>{
 await withStagedProbe(async({file,execute})=>{
  let truncated=false;
  await assert.rejects(()=>execute({after:async()=>{if(!truncated){const stat=await fs.stat(file).catch(()=>null);if(stat){truncated=true;await fs.truncate(file,stat.size-1);}}}}),error=>error.stage==='remote-upload'&&error.reason==='tmp-prefix-mismatch');
  assert.equal(truncated,true);
 });
});

test('linked config prefixes are rejected before appending to symlinks or multiple hardlinks',async()=>{
 for(const kind of ['symlink','hardlink'])await withStagedProbe(async({root,file,execute})=>{
  let linked=false;
  await assert.rejects(()=>execute({after:async()=>{
   if(linked||!await fs.stat(file).then(()=>true,()=>false))return;linked=true;
   if(kind==='hardlink')await fs.link(file,path.join(root,'other-config.json'));
   else{await fs.rename(file,path.join(root,'saved-config.json'));if(process.platform==='win32'){const target=path.join(root,'link-target');await fs.mkdir(target);await fs.symlink(target,file,'junction');}else await fs.symlink(path.join(root,'saved-config.json'),file,'file');}
  }}),error=>error.stage==='remote-upload'&&error.reason==='tmp-prefix-mismatch');
  assert.equal(linked,true);
 });
});

test('an existing config slot is not overwritten by the first config chunk',async()=>{
 await withStagedProbe(async({directory,file,execute})=>{
  let created=false;
  await assert.rejects(()=>execute({before:async()=>{
   if(created||!await fs.stat(path.join(directory,'contract.json')).then(()=>true,()=>false))return;
   created=true;await fs.writeFile(file,Buffer.alloc(0),{flag:'wx'});
  }}),error=>error.stage==='remote-upload'&&error.reason==='operation-failed');
  assert.equal(created,true);assert.equal((await fs.stat(file)).size,0);
 });
});
