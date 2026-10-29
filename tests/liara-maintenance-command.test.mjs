import test from'node:test';import assert from'node:assert/strict';import{spawnSync}from'node:child_process';import{liaraMaintenanceCommand}from'../scripts/lib/liara-maintenance-command.mjs';
test('direct maintenance exec preserves Persian text, quotes and newlines in one quote-free Node argument',()=>{
 const expected={message:'آزمون بکاپ',quoted:'"value"',line:'first\nsecond'},script='console.log('+JSON.stringify('BPA_RELEASE_RESULT '+JSON.stringify(expected))+');';const command=liaraMaintenanceCommand(script);assert.ok(command.startsWith('node -e '));const argument=command.slice(8);assert.doesNotMatch(argument,/[\s\x22\x27`]/);const r=spawnSync(process.execPath,['-e',argument],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout.trim().replace('BPA_RELEASE_RESULT ','')),expected);
});

import {createHash} from 'node:crypto';
import {gunzipSync,brotliDecompressSync} from 'node:zlib';
import vm from 'node:vm';
import {createIntent,releasePaths,persistIntentScript,verifyIntentScript,finalizeIntentScript} from '../scripts/lib/liara-release-intent.mjs';
const digest=value=>createHash('sha256').update(value).digest('hex');
const prepared=createIntent({version:'0.22.89',commit:'a'.repeat(40),hashes:Object.fromEntries(releasePaths.map(p=>[p,digest(p)])),backup:{key:'full/production/predeploy-compact-test.bpaenc',sha256:digest('backup'),restored:true}});
const scripts={persist:persistIntentScript(prepared),verify:verifyIntentScript(prepared.id),finalize:finalizeIntentScript(prepared.id)};

test('intent persistence includes complete validators but excludes unused runtime and migration finalizers',()=>{
 assert.match(scripts.persist,/function validateBackup\(/);assert.match(scripts.persist,/function validateIntent\(/);assert.match(scripts.persist,/function persistIntent\(/);
 assert.doesNotMatch(scripts.persist,/function (?:loadIntent|verifyRuntime|finalizeRelease)\(/);
 assert.match(scripts.verify,/function verifyRuntime\(/);assert.match(scripts.finalize,/function finalizeRelease\(/);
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
