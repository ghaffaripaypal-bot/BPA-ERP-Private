import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs/promises';import path from'node:path';import os from'node:os';import{createHash}from'node:crypto';import{createRequire}from'node:module';
import{dependencyFingerprint,officialNodeBase,validateDependencyEntry,stageDependencyArchive,prepareOfflineDependencies}from'../scripts/lib/liara-offline-dependencies.mjs';
import * as offline from '../scripts/lib/liara-offline-dependencies.mjs';
import * as recovery from '../scripts/lib/liara-release-recovery.mjs';
import {liaraMaintenanceCommand} from '../scripts/lib/liara-maintenance-command.mjs';
const require=createRequire(import.meta.url),tar=require('../deployment/node-host/node_modules/tar');
const dockerfile='FROM docker.io/library/node@sha256:'+'a'.repeat(64)+'\nWORKDIR /app\n';
const source={packageText:'{"dependencies":{"tar":"7.5.22"}}',lockText:'{"packages":{"node_modules/tar":{"version":"7.5.22"}}}',dockerfile};
test('dependency proof normalizes transport newlines/JSON spacing but detects a changed package lock or Node recipe',()=>{const a=dependencyFingerprint(source),b=dependencyFingerprint({...source,packageText:'{ "dependencies": { "tar": "7.5.22" } }',dockerfile:dockerfile.replaceAll('\n','\r\n')});assert.deepEqual(a,b);assert.notEqual(a.lockHash,dependencyFingerprint({...source,lockText:'{}'}).lockHash);assert.notEqual(a.originalDockerHash,dependencyFingerprint({...source,dockerfile:dockerfile+'RUN false\n'}).originalDockerHash);});
test('offline base remains the reviewed pinned official Node image',()=>{assert.equal(officialNodeBase(dockerfile),'docker.io/library/node@sha256:'+'a'.repeat(64));for(const bad of['FROM private.example/app:latest','FROM docker.io/library/node:latest','FROM docker.io/library/node@sha256:'+'a'.repeat(64)+' extra'])assert.throws(()=>officialNodeBase(bad));});
test('dependency archive accepts ordinary package files and internal links, rejecting escape/private/special entries',()=>{
 for(const e of[{path:'node_modules/',type:'Directory'},{path:'node_modules/tar/index.js',type:'File'},{path:'node_modules/.bin/tar',type:'SymbolicLink',linkpath:'../tar/bin/tar.js'}])assert.doesNotThrow(()=>validateDependencyEntry(e));
 for(const e of[{path:'../.env',type:'File'},{path:'/node_modules/x',type:'File'},{path:'node_modules/../../erp.sqlite',type:'File'},{path:'node_modules/x/.env',type:'File'},{path:'node_modules/x/.npmrc',type:'File'},{path:'node_modules/x/secrets.private.json',type:'File'},{path:'node_modules/.bin/x',type:'SymbolicLink',linkpath:'../../.env'},{path:'node_modules/x',type:'CharacterDevice'}])assert.throws(()=>validateDependencyEntry(e));
});
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-dependency-stage-'));t.after(async()=>{const absolute=path.resolve(root);assert.ok(absolute.startsWith(path.resolve(os.tmpdir())+path.sep)&&path.basename(absolute).startsWith('bpa-dependency-stage-'));await fs.rm(absolute,{recursive:true,force:true});});const stage=path.join(root,'stage'),modules=path.join(root,'input');await fs.mkdir(stage);await fs.mkdir(path.join(modules,'node_modules','tar'),{recursive:true});await fs.writeFile(path.join(modules,'node_modules/tar/package.json'),'{"name":"tar","version":"7.5.22"}');const archive=path.join(root,'modules.tgz');await tar.create({cwd:modules,file:archive,gzip:true,portable:true,noMtime:true},['node_modules']);await fs.writeFile(path.join(stage,'package.json'),source.packageText);await fs.writeFile(path.join(stage,'package-lock.json'),source.lockText);await fs.writeFile(path.join(stage,'Dockerfile'),dockerfile);await fs.writeFile(path.join(stage,'server.mjs'),'export const version="test";');await fs.writeFile(path.join(stage,'private-config.json'),JSON.stringify({origin:'https://erp.evotecmed.com',version:'0.22.69'}));const fingerprint=dependencyFingerprint(source),proof={...fingerprint,archiveSha256:createHash('sha256').update(await fs.readFile(archive)).digest('hex'),entries:3,node:'v24.21.0',arch:'x64',installedVersionsMatch:true,sqliteSharpPass:true};return{stage,archive,proof,fingerprint};}
test('offline staging preserves exact application bytes and hash-covers archive provenance without an NPM fetch',async t=>{const f=await fixture(t),result=await stageDependencyArchive(f);assert.equal(result.used,true);assert.equal(await fs.readFile(path.join(f.stage,'app-code/server.mjs'),'utf8'),await fs.readFile(path.join(f.stage,'server.mjs'),'utf8'));const config=JSON.parse(await fs.readFile(path.join(f.stage,'private-config.json'),'utf8'));assert.equal(config.verifiedDependencyArchive.archiveSha256,f.proof.archiveSha256);assert.equal(await fs.readFile(path.join(f.stage,'app-code/private-config.json'),'utf8'),await fs.readFile(path.join(f.stage,'private-config.json'),'utf8'));const docker=await fs.readFile(path.join(f.stage,'Dockerfile'),'utf8');assert.match(docker,/ADD --chown=node:node verified-node-modules.tgz/);assert.match(docker,/better-sqlite3/);assert.match(docker,/sharp/);assert.doesNotMatch(docker,/npm ci|FROM private/);assert.equal(await fs.stat(path.join(f.stage,'app-code/verified-node-modules.tgz')).then(()=>true,()=>false),false);});
test('mismatched archive digest and unexpected private staging files fail before modifying reviewed code',async t=>{const f=await fixture(t),before=await fs.readFile(path.join(f.stage,'Dockerfile'),'utf8');await assert.rejects(stageDependencyArchive({...f,proof:{...f.proof,archiveSha256:'0'.repeat(64)}}));assert.equal(await fs.readFile(path.join(f.stage,'Dockerfile'),'utf8'),before);await fs.writeFile(path.join(f.stage,'.env'),'DO_NOT_COPY');await assert.rejects(stageDependencyArchive(f));assert.equal(await fs.readFile(path.join(f.stage,'Dockerfile'),'utf8'),before);assert.equal(await fs.stat(path.join(f.stage,'app-code')).then(()=>true,()=>false),false);});
test('verified download may already be in the reviewed stage without copying it onto itself',async t=>{const f=await fixture(t),inside=path.join(f.stage,'verified-node-modules.tgz');await fs.copyFile(f.archive,inside);const result=await stageDependencyArchive({...f,archive:inside});assert.equal(result.used,true);assert.equal(createHash('sha256').update(await fs.readFile(inside)).digest('hex'),f.proof.archiveSha256);});
test('hard-link semantics are not treated as relative symbolic links',()=>{assert.throws(()=>validateDependencyEntry({path:'node_modules/deep/link',type:'Link',linkpath:'../outside'}));});
test('normal prepared release preserves reviewed ignore files at stage root without copying them into application code',async t=>{
 const f=await fixture(t),ignore='node_modules\ndata\n.git\n*.zip\n';
 for(const name of ['.dockerignore','.liaraignore'])await fs.writeFile(path.join(f.stage,name),ignore);
 // Mirror the prepared artifact's runtime files and code-only directories.
 for(const name of ['start.mjs','http.mjs','avatar.mjs','environment.mjs','sqlite.mjs','files.mjs','barrier.mjs','backup.mjs','scheduler.mjs','cloud-backups.mjs','disk-backups.mjs','drive-backups.mjs','jobs.mjs','push.mjs','push-schema.mjs','release-migrations.mjs'])await fs.copyFile(new URL('../deployment/node-host/'+name,import.meta.url),path.join(f.stage,name));
 for(const name of ['routes.mjs','application-jobs.mjs'])await fs.writeFile(path.join(f.stage,name),'export {};\n');
 await fs.mkdir(path.join(f.stage,'public'));await fs.writeFile(path.join(f.stage,'public/index.html'),'<!doctype html><title>test</title>');
 await fs.mkdir(path.join(f.stage,'release-migrations'));await fs.writeFile(path.join(f.stage,'release-migrations/test.sql'),'SELECT 1;\n');
 assert.equal((await stageDependencyArchive(f)).used,true);
 for(const name of ['.dockerignore','.liaraignore']){
  assert.equal(await fs.readFile(path.join(f.stage,name),'utf8'),ignore);
  assert.equal(await fs.stat(path.join(f.stage,'app-code',name)).then(()=>true,()=>false),false);
 }
 assert.equal(await fs.readFile(path.join(f.stage,'app-code/public/index.html'),'utf8'),'<!doctype html><title>test</title>');
});
test('changed ignore contents and unexpected dotfiles fail before changing the prepared stage',async t=>{
 for(const name of ['.dockerignore','.liaraignore','.unexpected']){
  const f=await fixture(t);await fs.writeFile(path.join(f.stage,name),'**\n');
  await assert.rejects(stageDependencyArchive(f));
  assert.equal(await fs.readFile(path.join(f.stage,'Dockerfile'),'utf8'),dockerfile);
  assert.equal(await fs.stat(path.join(f.stage,'app-code')).then(()=>true,()=>false),false);
 }
});


test('generated dependency export accepts the actual accepted100 version and rejects unreviewed text',async t=>{
 const f=await fixture(t);let script;const result=await prepareOfflineDependencies({stage:f.stage,remote:async value=>{script=value;return {compatible:false,reason:'synthetic probe'};}});assert.equal(result.used,false);
 const literal=/assert.ok\((\/.*?\/)\.test\(config.version\)\)/.exec(script)?.[1];assert.ok(literal,'generated source must retain its runtime version guard');const vm=await import('node:vm');assert.equal(vm.runInNewContext(literal+".test('0.22.100')"),true);for(const version of ['unknown','0.23.1','0x22x100'])assert.equal(vm.runInNewContext(literal+'.test('+JSON.stringify(version)+')'),false);
});

const codeHash=v=>createHash('sha256').update(v).digest('hex');
async function public024Fixture(t){
 const prefix=path.join(os.tmpdir(),'bpa-public024-'),root=await fs.mkdtemp(prefix);t.after(async()=>{assert.ok(path.resolve(root).startsWith(path.resolve(prefix)));await fs.rm(root,{recursive:true,force:true});});
 const config={version:'0.24.0'},hashes={};for(let i=0;i<40;i++){const name=i===0?'server.mjs':'public/software-'+i+'.js',body='export const publicCode='+i+';\n';await fs.mkdir(path.dirname(path.join(root,name)),{recursive:true});await fs.writeFile(path.join(root,name),body);hashes[name]=codeHash(body);}
 const receipt={version:'0.24.0',commit:'0c17b63f7812275386775fdbe6296cc01063e6a5',verified:true,backup:null,artifactHashes:hashes},text=JSON.stringify(receipt),file='0.24.0-owner-waived-0c17b63f7812.json',baseline={version:receipt.version,commit:receipt.commit,attestation:{file,sha256:codeHash(text)}};
 const receiptPath=path.join(root,'data/maintenance/release-receipts',file);await fs.mkdir(path.dirname(receiptPath),{recursive:true});await fs.writeFile(receiptPath,text);const reads=[];
 const translated=p=>{assert.ok(p.startsWith('/app/'));const relative=p.slice(5);assert.ok(!relative.split('/').includes('..'));return path.join(root,relative);};
 const options={config,baseline,lstat:p=>fs.lstat(translated(p)),readFile:async(p,...rest)=>{reads.push(p);return fs.readFile(translated(p),...rest);}};
 return {root,receipt,receiptPath,baseline,reads,options,run:overrides=>offline.verifyReviewedDependencyRuntime({...options,...overrides})};
}
test('024 public-software baseline metadata is immutable and is embedded from the recovery contract',async t=>{
 const f=await fixture(t);let script;await prepareOfflineDependencies({stage:f.stage,remote:async value=>{script=value;return {compatible:false,reason:'synthetic'};}});
 const metadata=recovery.reviewed024RuntimeAttestation;assert.ok(metadata,'the shared reviewed024 metadata must exist');assert.ok(Object.isFrozen(metadata)&&Object.isFrozen(metadata.attestation));
 assert.deepEqual(metadata,{version:'0.24.0',commit:'0c17b63f7812275386775fdbe6296cc01063e6a5',attestation:{file:'0.24.0-owner-waived-0c17b63f7812.json',sha256:'76f5fd1bb0f9a2c72bd35bf80b74bfb154189504adc3b75507676e4d2a237a5c'}});
 assert.ok(script.includes(JSON.stringify(metadata)));assert.doesNotThrow(()=>liaraMaintenanceCommand(script));assert.doesNotMatch(script,/data\/runtime\/erp\.sqlite|captureRecoveryProof|UPDATE |INSERT INTO /);
 assert.match(script,/receipt\.backup\.restored/);assert.match(script,/installedVersionsMatch:true,sqliteSharpPass:true/);assert.match(script,/lock\.packages\['node_modules\/'\+name\]\.version/);
});
test('exact024 code export verifies the named public attestation and rehashes all40 files without requiring a new waiver',async t=>{
 assert.equal(typeof offline.verifyReviewedDependencyRuntime,'function');const f=await public024Fixture(t),proof=await f.run();assert.equal(proof.verified,true);assert.equal(proof.files,40);assert.equal(proof.commit,f.baseline.commit);assert.equal(f.reads.length,41);assert.ok(f.reads.every(p=>!p.endsWith('/0.24.0.json')));
});
test('024 code export rejects unknown versions, a changed SHA, wrong commit and a changed runtime before any archive is admitted',async t=>{
 const f=await public024Fixture(t);for(const version of ['0.24.1','0.25.0','0.23.1','unknown'])await assert.rejects(f.run({config:{version}}),/DEPENDENCY_RUNTIME/);assert.equal(f.reads.length,0);
 await fs.appendFile(f.receiptPath,' ');await assert.rejects(f.run(),/DEPENDENCY_RUNTIME/);await fs.writeFile(f.receiptPath,JSON.stringify({...f.receipt,commit:'a'.repeat(40)}));
 const changedSha=codeHash(await fs.readFile(f.receiptPath));await assert.rejects(f.run({baseline:{...f.baseline,attestation:{...f.baseline.attestation,sha256:changedSha}}}),/DEPENDENCY_RUNTIME/);
 await fs.writeFile(f.receiptPath,JSON.stringify(f.receipt));await fs.writeFile(path.join(f.root,'server.mjs'),'changed public code');await assert.rejects(f.run(),/DEPENDENCY_RUNTIME/);
});
test('024 code export refuses symlink or oversized receipt and foreign/private artifact paths even with synthetic signed metadata',async t=>{
 const f=await public024Fixture(t);await assert.rejects(f.run({lstat:async()=>({isFile:()=>false,isSymbolicLink:()=>true,size:1})}),/DEPENDENCY_RUNTIME/);await fs.writeFile(f.receiptPath,Buffer.alloc(65537));await assert.rejects(f.run(),/DEPENDENCY_RUNTIME/);
 for(const name of ['../erp.sqlite','/etc/passwd','data/runtime/erp.sqlite','public/../../private-config.json','node_modules/x/.env']){const artifactHashes={...f.receipt.artifactHashes};delete artifactHashes['server.mjs'];artifactHashes[name]='a'.repeat(64);const receipt={...f.receipt,artifactHashes},text=JSON.stringify(receipt);await fs.writeFile(f.receiptPath,text);const baseline={...f.baseline,attestation:{...f.baseline.attestation,sha256:codeHash(text)}};await assert.rejects(f.run({baseline}),/DEPENDENCY_RUNTIME/);}
});
test('generated legacy022 export still requires its original restored backup before dependency compatibility checks',async t=>{
 const f=await fixture(t);let generated;await prepareOfflineDependencies({stage:f.stage,remote:async script=>{generated=script;return {compatible:false,reason:'synthetic'};}});const vm=await import('node:vm');
 for(const restored of [true,false]){const logs=[],body='export const publicCode=true;',files={'/app/private-config.json':JSON.stringify({version:'0.22.100',verifiedDependencyArchive:{originalDockerHash:'b'.repeat(64)}}),'/app/data/maintenance/release-receipts/0.22.100.json':JSON.stringify({verified:true,backup:{restored},artifactHashes:{'server.mjs':codeHash(body)}}),'/app/server.mjs':body,'/app/package.json':source.packageText,'/app/package-lock.json':source.lockText};
  const context={Buffer,process:{platform:'linux',arch:'x64',version:'v24.21.0'},console:{log:value=>logs.push(value)},require:name=>({'node:fs/promises':{readFile:async(file,encoding)=>{assert.ok(Object.hasOwn(files,file));return encoding?files[file]:Buffer.from(files[file]);}},'node:path':path,'node:crypto':{createHash},'node:assert/strict':assert}[name])},script=generated.replace("tar=await import('tar')",'tar={}');
  if(restored){await vm.runInNewContext(script,context);assert.deepEqual(JSON.parse(logs[0].slice(19)),{compatible:false,reason:'dependency-or-Node-base-changed'});}
  else{await assert.rejects(vm.runInNewContext(script,context));assert.equal(logs.length,0);}
 }
});
