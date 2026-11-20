import test from'node:test';import assert from'node:assert/strict';import{spawnSync}from'node:child_process';import{liaraMaintenanceCommand}from'../scripts/lib/liara-maintenance-command.mjs';
test('direct maintenance exec preserves Persian text, quotes and newlines in one quote-free Node argument',()=>{
 const expected={message:'آزمون بکاپ',quoted:'"value"',line:'first\nsecond'},script='console.log('+JSON.stringify('BPA_RELEASE_RESULT '+JSON.stringify(expected))+');';const command=liaraMaintenanceCommand(script);assert.ok(command.startsWith('node -e '));const argument=command.slice(8);assert.doesNotMatch(argument,/[\s\x22\x27`]/);const r=spawnSync(process.execPath,['-e',argument],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout.trim().replace('BPA_RELEASE_RESULT ','')),expected);
});

import {createHash} from 'node:crypto';
import {gunzipSync,brotliDecompressSync} from 'node:zlib';
import vm from 'node:vm';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as crypto from 'node:crypto';
import {createIntent,releasePaths,persistIntentScript,verifyIntentScript,finalizeIntentScript} from '../scripts/lib/liara-release-intent.mjs';
const digest=value=>createHash('sha256').update(value).digest('hex');
const hashes=Object.fromEntries(releasePaths.map(p=>[p,digest('reviewed0250-artifact:'+p)]));
const prepared=createIntent({version:'0.25.0',commit:digest('reviewed0250-commit').slice(0,40),hashes,backup:{tables:Number.MAX_SAFE_INTEGER,rows:Number.MAX_SAFE_INTEGER-1,objects:Number.MAX_SAFE_INTEGER-2,bytes:Number.MAX_SAFE_INTEGER-3,key:'full/production/predeploy-2026-10-31T20-00-00.000Z.bpaenc',sha256:digest('encrypted-backup'),restored:true}});
const scripts={persist:persistIntentScript(prepared),verify:verifyIntentScript(prepared.id),finalize:finalizeIntentScript(prepared.id,{version:'0.25.0'})};

test('intent persistence includes complete validators but excludes unused runtime and migration finalizers',()=>{
 assert.match(scripts.persist,/validateBackup:/);assert.match(scripts.persist,/validateIntent:/);assert.match(scripts.persist,/persistIntent:/);
 assert.doesNotMatch(scripts.persist,/\b(?:loadIntent|verifyRuntime|finalizeRelease):/);
 assert.match(scripts.verify,/verifyRuntime:/);assert.match(scripts.finalize,/import\('\/app\/release-0250-finalizer\.mjs'\)/);
});
test('0250 compact persistence executes complete validators and preserves every exact intent byte with44 independent SHA and16-digit counters',async()=>{
 assert.equal(Object.keys(prepared.intent.artifactHashes).length,44);assert.equal(new Set(Object.values(prepared.intent.artifactHashes)).size,44);
 for(const key of ['tables','rows','objects','bytes']){assert.equal(String(prepared.intent.backup[key]).length,16);assert.ok(Number.isSafeInteger(prepared.intent.backup[key]));}
 const prefix=path.join(os.tmpdir(),'bpa-wire0250-'),directory=await fs.mkdtemp(prefix),outputs=[];
 const redirect=n=>typeof n==='string'&&/^[/\\]app[/\\]/.test(n)?path.join(directory,n.slice(4)):n;
 const fakeFs=new Proxy(fs,{get:(target,key)=>typeof target[key]==='function'?((...args)=>target[key](redirect(args[0]),...args.slice(1))):target[key]});
 const execute=async wire=>{const script=persistIntentScript(wire),command=liaraMaintenanceCommand(script);let decoded;vm.runInNewContext(command.slice(8),{Buffer,require,eval:value=>{decoded=value;}});assert.equal(decoded,script);const processProbe={env:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'},getuid:()=>1000,exitCode:0};await vm.runInNewContext(decoded,{Buffer,require:name=>({'node:fs/promises':fakeFs,'node:path':path,'node:crypto':crypto}[name]),process:processProbe,console:{log:value=>outputs.push(value)}});return {result:JSON.parse(outputs.pop().slice(19)),exitCode:processProbe.exitCode};};
 try{
  // Noncanonical JSON spacing is part of the content-addressed intent identity.
  const text=prepared.text+'\n',valid={text,id:digest(text)},first=await execute(valid),file=path.join(directory,'data/maintenance/prepared-releases',valid.id+'.json');
  assert.equal(first.result.persisted,true);assert.equal(first.exitCode,0);assert.equal(await fs.readFile(file,'utf8'),text);assert.equal((await execute(valid)).result.persisted,true);
  const mutations=[i=>i.backup.restored=false,i=>i.backup.sha256='bad',i=>delete i.artifactHashes['release-0250-finalizer.mjs'],i=>i.artifactHashes.unreviewed='a'.repeat(64),i=>i.requiredMigrations.reverse(),i=>i.version='0.25.1'];
  for(const mutate of mutations){const intent=structuredClone(prepared.intent);mutate(intent);const text=JSON.stringify(intent),id=digest(text),failed=await execute({id,text}).catch(error=>{if(!/exceeds request budget/.test(error.message))throw error;return {exitCode:1,result:{reason:'intent-or-operation-failed'}};});assert.equal(failed.exitCode,1);assert.equal(failed.result.reason,'intent-or-operation-failed');assert.equal(await fs.access(path.join(directory,'data/maintenance/prepared-releases',id+'.json')).then(()=>true,()=>false),false);}
  const failed=await execute({id:'f'.repeat(64),text:prepared.text});assert.equal(failed.exitCode,1);assert.equal(failed.result.reason,'intent-or-operation-failed');
 }finally{assert.ok(path.resolve(directory).startsWith(path.resolve(prefix)));await fs.rm(directory,{recursive:true,force:true});}
});
test('actual generated release scripts fit conservative authenticated request budget and decode identically',()=>{
 for(const [name,script] of Object.entries(scripts)){
  const command=liaraMaintenanceCommand(script),url=new URL('wss://api.iran.liara.ir/v1/exec');
  url.search=new URLSearchParams({token:'x'.repeat(1024),cmd:command,project_id:'bpa-erp-copy-20261015',teamID:''}).toString();
  assert.ok(Buffer.byteLength(url.pathname+url.search)<=7000,name+' exceeds 7000 byte request budget');
  const argument=command.slice(8);assert.doesNotMatch(argument,/[\s\x22\x27`]/);
  let decoded;vm.runInNewContext(argument,{require,Buffer,eval:value=>{decoded=value;}});assert.equal(decoded,script,name);
 }
});
function require(name){assert.equal(name,'node:zlib');return {gunzipSync,brotliDecompressSync};}
test('adversarial source remains data through shell-like quote stripping and whitespace splitting',()=>{
 const value='فارسی 😃 / \\ " \' ` $() ; & | < >\n\r\t',script='console.log('+JSON.stringify(value)+')';
 const command=liaraMaintenanceCommand(script),args=command.replace(/[\x22\x27]/g,'').split(/\s+/);
 assert.equal(args.length,3);const result=spawnSync(process.execPath,args.slice(1),{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);assert.equal(result.stdout,value+'\n');
});
test('empty scripts and oversized compressed commands fail closed',()=>{
 for(const value of [null,'','  '])assert.throws(()=>liaraMaintenanceCommand(value),/Maintenance script required/);
 const noise=Array.from({length:2000},(_,i)=>digest(String(i))).join('');
 assert.throws(()=>liaraMaintenanceCommand('/*'+noise+'*/'),/request budget/);
});
