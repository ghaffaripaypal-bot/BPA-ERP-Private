import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {digest,validatePreflightContents} from './live-read-safety.mjs';
import {liaraMaintenanceCommand} from '../../scripts/lib/liara-maintenance-command.mjs';
const HERE=path.dirname(fileURLToPath(import.meta.url)),ROOT=path.resolve(HERE,'../..'),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),sha=s=>/^[a-f0-9]{64}$/.test(s||'');
export const FIXED_CANDIDATE_FILES=['candidate-pinned.json','candidate-preservation.json','candidate-dispatch-terminal.json','publication-active.json','expected-preservation.json'];
export function validateCandidateMetadata(files,currentHead,now=Date.now()){
 const fail=()=>{throw Error('CANDIDATE_METADATA_BINDING');};const [p,v,t,a,e]=FIXED_CANDIDATE_FILES.map(n=>files[n]);if(!p||!v||!t||!a||!e)fail();
 const binding={runId:p.runId,commit:p.descriptor?.commit,contextDigest:p.snapshot?.contextDigest,intent:e.prepared?.id,backupKey:e.prepared?.intent?.backup?.key,backupSha256:e.prepared?.intent?.backup?.sha256};
 if(!binding.runId||binding.commit!==currentHead||!/^[a-f0-9]{40}$/.test(currentHead)||!sha(binding.contextDigest)||!sha(binding.intent)||!sha(binding.backupSha256)||!binding.backupKey)fail();
 if(p.descriptor?.version!=='0.24.0'||e.prepared?.intent?.version!=='0.24.0'||e.prepared.intent.commit!==currentHead||digest(e.prepared.text)!==binding.intent||!same(JSON.parse(e.prepared.text),e.prepared.intent)||e.prepared.intent.backup?.restored!==true)fail();
 if(!same(e.binding,binding)||!same(v.binding,binding)||!same(a.binding,binding)||v.verified!==true||a.active!==true||a.version!=='0.24.0'||a.acceptancePending!==true)fail();
 if(t.app!=='bpa-erp-copy-20261015'||t.runId!==binding.runId||t.commit!==currentHead||t.contextDigest!==binding.contextDigest||t.intent!==binding.intent||t.record?.state!=='READY'||t.record?.type!=='DEPLOY'||t.record?._id!==v.terminalReleaseId||t.record?.message!==t.message||t.baselineIds?.includes(t.record._id)||!t.baselineIds?.includes(t.anchor))fail();
 if(v.migration?.verified!==true||v.migration?.preservingRows!==true||v.migration?.intent!==binding.intent||v.migration?.backup!==binding.backupKey||v.actual?.verified!==true||v.actual?.version!=='0.24.0'||v.actual?.enabled!=='0'||!sha(v.actual?.full?.schemaSha256)||v.actual.full.integrity!=='ok'||v.actual.full.foreignKeys!==0)fail();
 const dates=[t.startedAt,t.record.createdAt,v.at,a.at].map(Date.parse);if(dates.some(d=>!Number.isFinite(d)||d>now)||dates.some((d,i)=>i&&d<dates[i-1])||now-dates.at(-1)>86400000)fail();
 const runtime=p.runtime;if(!runtime||!Object.keys(runtime).length||Object.entries(runtime).some(([n,h])=>!sha(h)||path.isAbsolute(n)||n.split(/[\\/]/).includes('..')))fail();
 for(const[n,h]of Object.entries(e.prepared.intent.artifactHashes||{}))if(runtime[n]!==h)fail();
 return{binding,runtimePaths:Object.keys(runtime).sort(),runtimeSha256:digest(Object.keys(runtime).sort().map(n=>[n,runtime[n]])),preservedBaselineSchemaSha256:v.actual.full.schemaSha256,finalizedAt:v.at,candidatePinnedSha256:digest(files.__bytes['candidate-pinned.json']),candidatePreservationSha256:digest(files.__bytes['candidate-preservation.json'])};
}
export function stagePreflightPlan(moduleBytes,contractBytes,config,nonce=randomUUID()){
 const bytes=[Buffer.from(moduleBytes),Buffer.from(contractBytes)],names=['collector.mjs','contract.json'],bundle=digest(Buffer.concat([...bytes,Buffer.from(nonce)])),dir='/tmp/bpa-rpt-preflight-'+bundle;
 const common=`const fs=require('node:fs'),crypto=require('node:crypto'),hash=b=>crypto.createHash('sha256').update(b).digest('hex'),dir=${JSON.stringify(dir)};const st=fs.lstatSync(dir);if(!st.isDirectory()||st.isSymbolicLink()||fs.realpathSync(dir)!==dir)throw Error('PREFLIGHT_TMP_DIRECTORY');`;
 const scripts=[`(()=>{const fs=require('node:fs'),dir=${JSON.stringify(dir)};const tmp=fs.lstatSync('/tmp');if(!tmp.isDirectory()||tmp.isSymbolicLink())throw Error('PREFLIGHT_TMP_ROOT');fs.mkdirSync(dir,{mode:0o700});console.log('BPA_RELEASE_RESULT '+JSON.stringify({staged:true}));})()`];
 for(let f=0;f<bytes.length;f++)for(let offset=0;offset<bytes[f].length;offset+=2048){const chunk=bytes[f].subarray(offset,offset+2048),prefix=digest(bytes[f].subarray(0,offset));scripts.push(`(()=>{${common}const file=dir+'/${names[f]}',offset=${offset},chunk=Buffer.from('${chunk.toString('base64')}','base64');${offset?`const ls=fs.lstatSync(file);if(!ls.isFile()||ls.isSymbolicLink()||ls.nlink!==1||ls.size!==offset||hash(fs.readFileSync(file))!=='${prefix}')throw Error('PREFLIGHT_TMP_PREFIX');`:''}const fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW|${offset?'fs.constants.O_APPEND':'fs.constants.O_CREAT|fs.constants.O_EXCL'},0o600);try{const st=fs.fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.size!==offset)throw Error('PREFLIGHT_TMP_FILE');if(fs.writeSync(fd,chunk)!==chunk.length)throw Error('PREFLIGHT_TMP_PARTIAL_WRITE');}finally{fs.closeSync(fd);}console.log('BPA_RELEASE_RESULT '+JSON.stringify({staged:true}));})()`);}
 const final=`(async()=>{${common}const check=(name,expected)=>{const file=dir+'/'+name,s=fs.lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1)throw Error('PREFLIGHT_TMP_KIND');const b=fs.readFileSync(file);if(hash(b)!==expected)throw Error('PREFLIGHT_TMP_SHA');return b;};check('collector.mjs','${digest(bytes[0])}');const contractBytes=check('contract.json','${digest(bytes[1])}');const m=await import(require('node:url').pathToFileURL(dir+'/collector.mjs').href);const result=await m.collectReadOnlyPreflight({...${JSON.stringify(config)},contractBytes,acceptanceNonce:${JSON.stringify(nonce)}});console.log('BPA_RELEASE_RESULT '+JSON.stringify(result));})()`;
 scripts.push(final);for(const script of scripts)liaraMaintenanceCommand(script);return{scripts,nonce,dir};
}
export async function runFreshHostPreflight(){
 // Fixed files only. A caller-supplied JSON, digest, database path or --preflight argument is never an input.
 const files={__bytes:{}};for(const name of FIXED_CANDIDATE_FILES){const file=path.join(HERE,name),s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink())throw Error('CANDIDATE_METADATA_FILE');const b=await fs.readFile(file);files.__bytes[name]=b;files[name]=JSON.parse(b);}
 const head=execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8',windowsHide:true}).trim(),bound=validateCandidateMetadata(files,head);
 const {assertStageFrozen,validateIntent}=await import('../../scripts/lib/liara-release-intent.mjs');validateIntent(files['expected-preservation.json'].prepared.text,bound.binding.intent);await assertStageFrozen(files['candidate-pinned.json'].stage,files['candidate-pinned.json'].snapshot);
 const contractBytes=await fs.readFile(path.join(HERE,'live-ddl-preflight-contract.json')),contract=JSON.parse(contractBytes);for(const [source,sha]of Object.entries(contract.sourceFiles||{}))if(digest(await fs.readFile(path.join(ROOT,source)))!==sha)throw Error('AUDITED_SOURCE_CHANGED');
 const config={...bound,runId:bound.binding.runId,candidateIntent:bound.binding.intent};delete config.binding;
 const plan=stagePreflightPlan(await fs.readFile(path.join(HERE,'live-ddl-preflight-remote.mjs')),contractBytes,config);
 // All local immutable metadata and every command budget have passed before credentials may be read.
 const {remote}=await import('./remote.mjs');let proof;for(let i=0;i<plan.scripts.length;i++){const result=await remote(plan.scripts[i]);if(i<plan.scripts.length-1&&result?.staged!==true)throw Error('PREFLIGHT_STAGE_UNCONFIRMED');proof=result;}
 for(const name of FIXED_CANDIDATE_FILES)if(digest(await fs.readFile(path.join(HERE,name)))!==digest(files.__bytes[name]))throw Error('CANDIDATE_METADATA_CHANGED_DURING_PREFLIGHT');
 if(proof?.acceptanceNonce!==plan.nonce)throw Error('FRESH_AUTHENTICATED_OBSERVATION_REQUIRED');
 const validation=validatePreflightContents(proof,{...config,contract,contractSha256:digest(contractBytes)});if(!validation.valid)throw Error('FRESH_HOST_PREFLIGHT_UNAVAILABLE');
 await fs.writeFile(path.join(HERE,'live-preflight-observation.json'),JSON.stringify(proof,null,2),{mode:0o600});return validation.proof;
}
