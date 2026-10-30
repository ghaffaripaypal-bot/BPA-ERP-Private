import fs from 'node:fs/promises';
import {selectLiveProgram} from './reports-live-program-selection.mjs';
import {recordedTerminalMessageBound} from './reports-provider-binding.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {digest,validatePreflightContents} from './reports-read-safety.mjs';
import {liaraMaintenanceCommand} from './liara-maintenance-command.mjs';
const HERE=path.dirname(fileURLToPath(import.meta.url)),ROOT=path.resolve(HERE,'../..'),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),sha=s=>/^[a-f0-9]{64}$/.test(s||'');
// Deliberately retain no cause, raw message, file path, script, token or host rows.
const stages=new Set(['selection','observation-slot','candidate-files','candidate-binding','release-intent','frozen-stage','runtime-tree','source-contract','command-plan','remote-initialization','remote-directory','remote-upload','remote-observation','candidate-recheck','observation-nonce','observation-validation','observation-save']);
const reasons=new Set(['operation-failed','transport','timeout','output-limit','missing-result','invalid-result','unconfirmed','nonce-mismatch','invalid-proof']);
export class ReadOnlyPreflightError extends Error {
 constructor(stage,reason='operation-failed') {
  const safeStage=stages.has(stage)?stage:'remote-observation',safeReason=reasons.has(reason)?reason:'operation-failed';
  super(`READONLY_PREFLIGHT_UNAVAILABLE stage=${safeStage} reason=${safeReason}`);
  this.name='ReadOnlyPreflightError';this.code='READONLY_PREFLIGHT_UNAVAILABLE';this.stage=safeStage;this.reason=safeReason;
 }
 toJSON(){return {code:this.code,stage:this.stage,reason:this.reason};}
}
async function atStage(stage,operation){try{return await operation();}catch(error){if(error instanceof ReadOnlyPreflightError)throw error;throw new ReadOnlyPreflightError(stage,reasons.has(error?.reason)?error.reason:'operation-failed');}}
function wrapRemoteCommand(script,stage){
 // Both synchronous filesystem failures and asynchronous collector/import failures
 // produce the result marker expected by the existing bounded transport parser.
 return `(async()=>{try{return await (${script});}catch{console.log('BPA_RELEASE_RESULT '+JSON.stringify({preflightError:{stage:${JSON.stringify(stage)},reason:'operation-failed'}}));}})()`;
}
export async function executePreflightPlan(plan,remote){
 let proof;
 for(let i=0;i<plan.scripts.length;i++){
  const stage=i===0?'remote-directory':i===plan.scripts.length-1?'remote-observation':'remote-upload';
  proof=await atStage(stage,()=>remote(plan.scripts[i]));
  if(proof?.preflightError){const e=proof.preflightError;throw new ReadOnlyPreflightError(stage,e.stage===stage&&e.reason==='operation-failed'?'operation-failed':'invalid-result');}
  if(i<plan.scripts.length-1&&proof?.staged!==true)throw new ReadOnlyPreflightError(stage,'unconfirmed');
 }
 return proof;
}
export const FIXED_CANDIDATE_FILES=['candidate-pinned.json','candidate-preservation.json','candidate-dispatch-terminal.json','publication-active.json','expected-preservation.json'];
export function validateCandidateMetadata(files,currentHead,now=Date.now()){
 const fail=()=>{throw Error('CANDIDATE_METADATA_BINDING');};const [p,v,t,a,e]=FIXED_CANDIDATE_FILES.map(n=>files[n]);if(!p||!v||!t||!a||!e)fail();
 const binding={runId:p.runId,commit:p.descriptor?.commit,contextDigest:p.snapshot?.contextDigest,intent:e.prepared?.id,backupKey:e.prepared?.intent?.backup?.key,backupSha256:e.prepared?.intent?.backup?.sha256};
 if(!binding.runId||binding.commit!==currentHead||!/^[a-f0-9]{40}$/.test(currentHead)||!sha(binding.contextDigest)||!sha(binding.intent)||!sha(binding.backupSha256)||!binding.backupKey)fail();
 if(p.descriptor?.version!=='0.24.0'||e.prepared?.intent?.version!=='0.24.0'||e.prepared.intent.commit!==currentHead||digest(e.prepared.text)!==binding.intent||!same(JSON.parse(e.prepared.text),e.prepared.intent)||e.prepared.intent.backup?.restored!==true)fail();
 if(!same(e.binding,binding)||!same(v.binding,binding)||!same(a.binding,binding)||v.verified!==true||a.active!==true||a.version!=='0.24.0'||a.acceptancePending!==true)fail();
 if(t.app!=='bpa-erp-copy-20261015'||t.runId!==binding.runId||t.commit!==currentHead||t.contextDigest!==binding.contextDigest||t.intent!==binding.intent||t.record?.state!=='READY'||t.record?.type!=='DEPLOY'||t.record?._id!==v.terminalReleaseId||!recordedTerminalMessageBound(t,{identity:{version:p.descriptor.version,...binding},runtimeDigest:digest(Object.keys(p.runtime||{}).sort().map(n=>[n,p.runtime[n]])),runtimeFiles:Object.keys(p.runtime||{}).length})||t.baselineIds?.includes(t.record._id)||!t.baselineIds?.includes(t.anchor))fail();
 if(v.migration?.verified!==true||v.migration?.preservingRows!==true||v.migration?.intent!==binding.intent||v.migration?.backup!==binding.backupKey||v.actual?.verified!==true||v.actual?.version!=='0.24.0'||v.actual?.enabled!=='0'||!sha(v.actual?.full?.schemaSha256)||v.actual.full.integrity!=='ok'||v.actual.full.foreignKeys!==0)fail();
 const dates=[t.startedAt,t.record.createdAt,v.at,a.at].map(Date.parse);if(dates.some(d=>!Number.isFinite(d)||d>now)||dates.some((d,i)=>i&&d<dates[i-1])||now-dates.at(-1)>86400000)fail();
 const runtime=p.runtime;if(!runtime||!Object.keys(runtime).length||Object.entries(runtime).some(([n,h])=>!sha(h)||path.isAbsolute(n)||n.split(/[\\/]/).includes('..')))fail();
 for(const[n,h]of Object.entries(e.prepared.intent.artifactHashes||{}))if(runtime[n]!==h)fail();
 return{binding,runtimePaths:Object.keys(runtime).sort(),runtimeSha256:digest(Object.keys(runtime).sort().map(n=>[n,runtime[n]])),preservedBaselineSchemaSha256:v.actual.full.schemaSha256,finalizedAt:v.at,candidatePinnedSha256:digest(files.__bytes['candidate-pinned.json']),candidatePreservationSha256:digest(files.__bytes['candidate-preservation.json'])};
}
export async function assertRuntimeTree(directory,expected){const rootStat=await fs.lstat(directory);if(!rootStat.isDirectory()||rootStat.isSymbolicLink())throw Error('RUNTIME_TREE_ROOT');const actual={};async function walk(relative=''){const entries=await fs.readdir(path.join(directory,relative),{withFileTypes:true});entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);for(const entry of entries){if(entry.isSymbolicLink())throw Error('RUNTIME_TREE_SYMLINK');const name=relative?relative+'/'+entry.name:entry.name;if(entry.isDirectory())await walk(name);else if(entry.isFile())actual[name]=digest(await fs.readFile(path.join(directory,name)));else throw Error('RUNTIME_TREE_KIND');}}await walk();const ordered=x=>Object.entries(x||{}).sort(([a],[b])=>a<b?-1:a>b?1:0);if(!same(ordered(actual),ordered(expected)))throw Error('RUNTIME_TREE_MISMATCH');return actual;}
export function stagePreflightPlan(moduleBytes,contractBytes,config,nonce=randomUUID()){
 const bytes=[Buffer.from(moduleBytes),Buffer.from(contractBytes)],names=['collector.mjs','contract.json'],bundle=digest(Buffer.concat([...bytes,Buffer.from(nonce)])),dir='/tmp/bpa-rpt-preflight-'+bundle;
 const common=`const fs=require('node:fs'),crypto=require('node:crypto'),hash=b=>crypto.createHash('sha256').update(b).digest('hex'),dir=${JSON.stringify(dir)};const st=fs.lstatSync(dir);if(!st.isDirectory()||st.isSymbolicLink()||fs.realpathSync(dir)!==dir)throw Error('PREFLIGHT_TMP_DIRECTORY');`;
 const scripts=[`(()=>{const fs=require('node:fs'),dir=${JSON.stringify(dir)};const tmp=fs.lstatSync('/tmp');if(!tmp.isDirectory()||tmp.isSymbolicLink())throw Error('PREFLIGHT_TMP_ROOT');fs.mkdirSync(dir,{mode:0o700});console.log('BPA_RELEASE_RESULT '+JSON.stringify({staged:true}));})()`];
 for(let f=0;f<bytes.length;f++)for(let offset=0;offset<bytes[f].length;offset+=2048){const chunk=bytes[f].subarray(offset,offset+2048),prefix=digest(bytes[f].subarray(0,offset));scripts.push(`(()=>{${common}const file=dir+'/${names[f]}',offset=${offset},chunk=Buffer.from('${chunk.toString('base64')}','base64');${offset?`const ls=fs.lstatSync(file);if(!ls.isFile()||ls.isSymbolicLink()||ls.nlink!==1||ls.size!==offset||hash(fs.readFileSync(file))!=='${prefix}')throw Error('PREFLIGHT_TMP_PREFIX');`:''}const fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW|${offset?'fs.constants.O_APPEND':'fs.constants.O_CREAT|fs.constants.O_EXCL'},0o600);try{const st=fs.fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.size!==offset)throw Error('PREFLIGHT_TMP_FILE');if(fs.writeSync(fd,chunk)!==chunk.length)throw Error('PREFLIGHT_TMP_PARTIAL_WRITE');}finally{fs.closeSync(fd);}console.log('BPA_RELEASE_RESULT '+JSON.stringify({staged:true}));})()`);}
 const final=`(async()=>{${common}const check=(name,expected)=>{const file=dir+'/'+name,s=fs.lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1)throw Error('PREFLIGHT_TMP_KIND');const b=fs.readFileSync(file);if(hash(b)!==expected)throw Error('PREFLIGHT_TMP_SHA');return b;};check('collector.mjs','${digest(bytes[0])}');const contractBytes=check('contract.json','${digest(bytes[1])}');const m=await import(require('node:url').pathToFileURL(dir+'/collector.mjs').href);const result=await m.collectReadOnlyPreflight({...${JSON.stringify(config)},contractBytes,acceptanceNonce:${JSON.stringify(nonce)}});console.log('BPA_RELEASE_RESULT '+JSON.stringify(result));})()`;
 scripts.push(final);const wrapped=scripts.map((script,i)=>wrapRemoteCommand(script,i===0?'remote-directory':i===scripts.length-1?'remote-observation':'remote-upload'));for(const script of wrapped)liaraMaintenanceCommand(script);return{scripts:wrapped,nonce,dir};
}

async function authenticatedRemote(){
 const {createRequire}=await import('node:module');
 const {liaraToken}=await import('./liara-api.mjs');
 const {createReleaseRemote}=await import('./liara-release-exec.mjs');
 const require=createRequire(new URL('../../deployment/liara-tools/package.json',import.meta.url));
 return createReleaseRemote({WebSocket:require('ws'),token:await liaraToken()});
}

// Library for a future separately authorized operator. Importing this module never
// reads credentials, creates sessions, contacts a host, or executes a release.
// loadRemote is the authenticated transport boundary, also used by offline tests.
// Proofs, metadata JSON and database paths are never accepted as caller inputs.
export async function runFreshHostPreflight({evidenceDirectory,repositoryRoot=ROOT,attempt=null,loadRemote=authenticatedRemote}={}){
 const selected=await atStage('selection',()=>selectLiveProgram(attempt===null?[]:['--attempt='+attempt]));
 const directory=await atStage('candidate-files',async()=>{
  if(typeof evidenceDirectory!=='string'||!path.isAbsolute(evidenceDirectory))throw Error();
  const stat=await fs.lstat(evidenceDirectory),resolved=path.resolve(evidenceDirectory);
  if(!stat.isDirectory()||stat.isSymbolicLink()||await fs.realpath(evidenceDirectory)!==resolved)throw Error();
  return resolved;
 });
 const observationFile=path.join(directory,selected.preflightObservationName);
 await atStage('observation-slot',async()=>{try{await fs.lstat(observationFile);throw Error();}catch(error){if(error.code!=='ENOENT')throw error;}});
 const files={__bytes:{}};
 await atStage('candidate-files',async()=>{for(const name of FIXED_CANDIDATE_FILES){const file=path.join(directory,name),s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink())throw Error();const b=await fs.readFile(file);files.__bytes[name]=b;files[name]=JSON.parse(b);}});
 const bound=await atStage('candidate-binding',()=>{const head=execFileSync('git',['rev-parse','HEAD'],{cwd:repositoryRoot,encoding:'utf8',windowsHide:true}).trim();return validateCandidateMetadata(files,head);});
 const {assertStageFrozen,validateIntent}=await import('./liara-release-intent.mjs');
 await atStage('release-intent',()=>validateIntent(files['expected-preservation.json'].prepared.text,bound.binding.intent));
 await atStage('frozen-stage',()=>assertStageFrozen(files['candidate-pinned.json'].stage,files['candidate-pinned.json'].snapshot));
 await atStage('runtime-tree',()=>assertRuntimeTree(path.join(files['candidate-pinned.json'].stage,'app-code'),files['candidate-pinned.json'].runtime));
 const {contractBytes,contract}=await atStage('source-contract',async()=>{
  const contractBytes=await fs.readFile(path.join(directory,'live-ddl-preflight-contract.json')),contract=JSON.parse(contractBytes);
  for(const [source,sha]of Object.entries(contract.sourceFiles||{}))if(digest(await fs.readFile(path.join(repositoryRoot,source)))!==sha)throw Error();
  return {contractBytes,contract};
 });
 const config={...bound,runId:bound.binding.runId,candidateIntent:bound.binding.intent};delete config.binding;
 const plan=await atStage('command-plan',async()=>stagePreflightPlan(await fs.readFile(path.join(directory,'live-ddl-preflight-remote.mjs')),contractBytes,config));
 // Every fixed-file, immutable-tree, source and request-budget check precedes auth.
 const remote=await atStage('remote-initialization',()=>loadRemote());
 const proof=await executePreflightPlan(plan,remote);
 await atStage('candidate-recheck',async()=>{for(const name of FIXED_CANDIDATE_FILES)if(digest(await fs.readFile(path.join(directory,name)))!==digest(files.__bytes[name]))throw Error();});
 if(proof?.acceptanceNonce!==plan.nonce)throw new ReadOnlyPreflightError('observation-nonce','nonce-mismatch');
 const validation=await atStage('observation-validation',()=>validatePreflightContents(proof,{...config,contract,contractSha256:digest(contractBytes)}));
 if(!validation.valid)throw new ReadOnlyPreflightError('observation-validation','invalid-proof');
 await atStage('observation-save',()=>fs.writeFile(observationFile,JSON.stringify(proof,null,2),{mode:0o600,flag:'wx'}));
 return validation.proof;
}
