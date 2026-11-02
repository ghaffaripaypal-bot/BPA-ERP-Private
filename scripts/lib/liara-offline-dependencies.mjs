import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {reviewed024RuntimeAttestation,reviewed0250RuntimeReceipt} from './liara-release-recovery.mjs';

const require=createRequire(new URL('../../deployment/node-host/package.json',import.meta.url));
const tar=require('tar');
const hash=value=>createHash('sha256').update(value).digest('hex');
const fail=message=>{throw new Error(message);};
const stageIgnoreFiles=new Set(['.dockerignore','.liaraignore']);
const reviewedIgnoreContents='node_modules\ndata\n.git\n*.zip\n';

export function dependencyFingerprint({packageText,lockText,dockerfile}) {
 return {packageHash:hash(JSON.stringify(JSON.parse(packageText))),lockHash:hash(JSON.stringify(JSON.parse(lockText))),originalDockerHash:hash(dockerfile.replaceAll('\r\n','\n'))};
}
export function officialNodeBase(dockerfile) {
 const lines=dockerfile.replaceAll('\r\n','\n').split('\n').filter(line=>/^FROM\s/.test(line));
 if(lines.length!==1)fail('One reviewed official Node base is required.');
 const base=/^FROM\s+(\S+)\s*$/.exec(lines[0])?.[1];
 if(!/^docker\.io\/library\/node@sha256:[a-f0-9]{64}$/.test(base||''))fail('The pinned official Node base changed.');
 return base;
}
export function validateDependencyEntry(entry) {
 const name=path.posix.normalize(String(entry.path||'')),base=path.posix.basename(name);
 if(path.posix.isAbsolute(name)||!(name==='node_modules'||name==='node_modules/'||name.startsWith('node_modules/')))fail('Dependency archive path escaped node_modules.');
 if(!['File','Directory','SymbolicLink'].includes(entry.type))fail('Unexpected dependency archive entry type.');
 if(base==='.env'||base.startsWith('.env.')||base==='.npmrc'||base.endsWith('.private.json'))fail('Private configuration cannot enter a dependency archive.');
 if(entry.linkpath&&(path.posix.isAbsolute(entry.linkpath)||!path.posix.normalize(path.posix.join(path.posix.dirname(name),entry.linkpath)).startsWith('node_modules/')))fail('Dependency link escaped node_modules.');
}

// This phase runs before maintenance; malformed input cannot change a live app.
export async function stageDependencyArchive({stage,archive,proof,fingerprint}) {
 for(const key of ['packageHash','lockHash','originalDockerHash'])if(proof[key]!==fingerprint[key])fail('Dependency fingerprint changed.');
 if(!proof.installedVersionsMatch||!proof.sqliteSharpPass||proof.arch!=='x64'||!/^v24\./.test(proof.node||''))fail('Verified Linux native dependencies are required.');
 if(!/^[a-f0-9]{64}$/.test(proof.archiveSha256)||hash(await fs.readFile(archive))!==proof.archiveSha256)fail('Dependency archive digest changed.');
 let count=0;await tar.t({file:archive,onentry:entry=>{validateDependencyEntry(entry);count++;}});
 if(count!==proof.entries)fail('Dependency archive entries changed.');
 const packageText=await fs.readFile(path.join(stage,'package.json'),'utf8'),lockText=await fs.readFile(path.join(stage,'package-lock.json'),'utf8'),dockerfile=await fs.readFile(path.join(stage,'Dockerfile'),'utf8');
 const current=dependencyFingerprint({packageText,lockText,dockerfile});
 for(const key of Object.keys(current))if(current[key]!==fingerprint[key])fail('Reviewed stage changed before dependency copy.');
 const base=officialNodeBase(dockerfile),entries=await fs.readdir(stage,{withFileTypes:true});
 for(const entry of entries){
  if(entry.name==='verified-node-modules.tgz')continue;
  if(entry.name==='app-code')fail('Reprepare a fresh code-only stage before retrying.');
  if(stageIgnoreFiles.has(entry.name)){
   if(!entry.isFile()||await fs.readFile(path.join(stage,entry.name),'utf8')!==reviewedIgnoreContents)fail('Reviewed staging ignore file changed.');
   continue;
  }
  if(entry.isSymbolicLink()||entry.name.startsWith('.')||entry.name.endsWith('.private.json'))fail('Unexpected private staging entry.');
  if(entry.isDirectory()&&!['public','release-migrations'].includes(entry.name))fail('Unexpected staging directory.');
  if(entry.isFile()&&entry.name!=='Dockerfile'&&!/\.(mjs|cjs|js|json)$/.test(entry.name))fail('Unexpected staging file.');
 }
 const config=JSON.parse(await fs.readFile(path.join(stage,'private-config.json'),'utf8'));
 if(Object.keys(config).some(key=>!['origin','version'].includes(key)))fail('Private code configuration contains unexpected fields.');
 config.verifiedDependencyArchive={...proof,guardedNodeModulesOnly:true};
 const appCode=path.join(stage,'app-code');await fs.mkdir(appCode);
 await fs.writeFile(path.join(stage,'private-config.json'),JSON.stringify(config),{mode:0o600});
 for(const entry of entries)if(!['Dockerfile','verified-node-modules.tgz'].includes(entry.name)&&!stageIgnoreFiles.has(entry.name))await fs.cp(path.join(stage,entry.name),path.join(appCode,entry.name),{recursive:true});
 if(path.resolve(archive)!==path.resolve(stage,'verified-node-modules.tgz'))await fs.copyFile(archive,path.join(stage,'verified-node-modules.tgz'));
 await fs.writeFile(path.join(stage,'Dockerfile'),`FROM ${base}\nWORKDIR /app\nADD --chown=node:node verified-node-modules.tgz /app/\nCOPY --chown=node:node app-code/ /app/\nRUN node --input-type=module -e "import Database from 'better-sqlite3'; const db=new Database(':memory:'); if(db.prepare('SELECT 1 AS ok').get().ok!==1)process.exit(1); db.close()" && node --input-type=module -e "import sharp from 'sharp'; await sharp({create:{width:2,height:2,channels:3,background:'white'}}).webp().toBuffer()"\nENV NODE_ENV=production PORT=3000 BPA_ENVIRONMENT=liara-copy BPA_DATA_DIR=/app/data\nUSER root\nEXPOSE 3000\nCMD ["node","start.mjs"]\n`);
 return {used:true,proof:config.verifiedDependencyArchive};
}

// Pure file adapters make the reviewed code identity independently testable.
// This is software provenance, not a backup waiver for the candidate release.
export async function verifyReviewedDependencyRuntime({config,readFile,lstat,baseline=reviewed024RuntimeAttestation}){
 const reject=()=>{throw Error('DEPENDENCY_RUNTIME');};
 if(config?.version!==baseline.version)reject();
 const descriptor=baseline.receipt||baseline.attestation;
 const file='/app/data/maintenance/release-receipts/'+descriptor.file,stat=await lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||!Number.isSafeInteger(stat.size)||stat.size<0||stat.size>65536)reject();
 const bytes=await readFile(file);if(Buffer.byteLength(bytes)>65536||hash(bytes)!==descriptor.sha256)reject();
 const receipt=JSON.parse(bytes.toString('utf8'));
 if(receipt.verified!==true||receipt.version!==baseline.version||receipt.commit!==baseline.commit||!receipt.artifactHashes||Array.isArray(receipt.artifactHashes)||Object.keys(receipt.artifactHashes).length!==(descriptor.files||40))reject();
 for(const [name,expectedHash]of Object.entries(receipt.artifactHashes)){
  const parts=name.split('/');if(name.includes('\\')||parts.some(p=>!p||p==='.'||p==='..'||p==='.env'||p.startsWith('.env.')||p==='.npmrc'||p.endsWith('.private.json'))||['data','node_modules'].includes(parts[0])||!/^[a-f0-9]{64}$/.test(expectedHash))reject();
  const artifact='/app/'+name,s=await lstat(artifact);if(!s.isFile()||s.isSymbolicLink()||hash(await readFile(artifact))!==expectedHash)reject();
 }
 for(const [name,expectedHash]of Object.entries(baseline.extraRuntimeHashes||{})){
  const s=await lstat('/app/'+name);if(!s.isFile()||s.isSymbolicLink()||hash(await readFile('/app/'+name))!==expectedHash)reject();
 }
 return {verified:true,version:receipt.version,commit:receipt.commit,files:descriptor.files||40};
}
function exportScript(expected) {
 return `(async()=>{const fs=require('node:fs/promises'),p=require('node:path'),c=require('node:crypto'),assert=require('node:assert/strict'),tar=await import('tar'),expected=${JSON.stringify(expected)},hash=v=>c.createHash('sha256').update(v).digest('hex');
 const reviewed024RuntimeAttestation=${JSON.stringify(reviewed024RuntimeAttestation)},reviewed0250RuntimeReceipt=${JSON.stringify(reviewed0250RuntimeReceipt)};${verifyReviewedDependencyRuntime.toString()};
 const config=JSON.parse(await fs.readFile('/app/private-config.json','utf8'));if(config.version===reviewed0250RuntimeReceipt.version){await verifyReviewedDependencyRuntime({config,readFile:fs.readFile,lstat:fs.lstat,baseline:reviewed0250RuntimeReceipt});}else if(config.version===reviewed024RuntimeAttestation.version){await verifyReviewedDependencyRuntime({config,readFile:fs.readFile,lstat:fs.lstat});}else{assert.ok(/^0\\.22\\.\\d+$/.test(config.version));const receipt=JSON.parse(await fs.readFile('/app/data/maintenance/release-receipts/'+config.version+'.json','utf8'));assert.ok(receipt.verified&&receipt.backup.restored);for(const[name,digest]of Object.entries(receipt.artifactHashes)){assert.ok(!name.split('/').includes('..'));assert.equal(hash(await fs.readFile('/app/'+name)),digest);}}
 const packageText=await fs.readFile('/app/package.json','utf8'),lockText=await fs.readFile('/app/package-lock.json','utf8'),originalDockerHash=config.verifiedDependencyArchive?.originalDockerHash||hash((await fs.readFile('/app/Dockerfile','utf8')).replaceAll('\\r\\n','\\n'));
 const packageHash=hash(JSON.stringify(JSON.parse(packageText))),lockHash=hash(JSON.stringify(JSON.parse(lockText)));if(packageHash!==expected.packageHash||lockHash!==expected.lockHash||originalDockerHash!==expected.originalDockerHash||process.platform!=='linux'||process.arch!=='x64'){console.log('BPA_RELEASE_RESULT '+JSON.stringify({compatible:false,reason:'dependency-or-Node-base-changed'}));return;}
 const lock=JSON.parse(lockText);for(const name of Object.keys(JSON.parse(packageText).dependencies))assert.equal(JSON.parse(await fs.readFile('/app/node_modules/'+name+'/package.json','utf8')).version,lock.packages['node_modules/'+name].version);
 const{default:Database}=await import('better-sqlite3'),db=new Database(':memory:');assert.equal(db.prepare('SELECT 1 ok').get().ok,1);db.close();const{default:sharp}=await import('sharp');await sharp({create:{width:2,height:2,channels:3,background:'white'}}).webp().toBuffer();
 const file='/tmp/bpa-erp-deps-'+c.randomUUID()+'.tgz';await tar.create({cwd:'/app',file,gzip:true,portable:true,noMtime:true,filter:name=>{const base=p.posix.basename(name);assert.ok(name==='node_modules'||name.startsWith('node_modules/'));assert.ok(base!=='.env'&&!base.startsWith('.env.')&&base!=='.npmrc'&&!base.endsWith('.private.json'));return true;}},['node_modules']);const body=await fs.readFile(file);console.log('BPA_RELEASE_RESULT '+JSON.stringify({compatible:true,file,size:body.length,archiveSha256:hash(body),node:process.version,arch:process.arch,installedVersionsMatch:true,sqliteSharpPass:true}));})()`;
}

export async function prepareOfflineDependencies({stage,remote,log=()=>{}}) {
 const fingerprint=dependencyFingerprint({packageText:await fs.readFile(path.join(stage,'package.json'),'utf8'),lockText:await fs.readFile(path.join(stage,'package-lock.json'),'utf8'),dockerfile:await fs.readFile(path.join(stage,'Dockerfile'),'utf8')});
 const metadata=await remote(exportScript(fingerprint));
 if(!metadata.compatible){log({dependencyArchiveReused:false,reason:metadata.reason});return {used:false};}
 if(!/^\/tmp\/bpa-erp-deps-[a-f0-9-]+\.tgz$/.test(metadata.file)||!Number.isSafeInteger(metadata.size)||metadata.size<=0||metadata.size>160*1024*1024)fail('Invalid dependency archive metadata.');
 const archive=path.join(stage,'verified-node-modules.tgz');let handle;
 try{
  handle=await fs.open(archive,'wx',0o600);
  for(let start=0;start<metadata.size;start+=512*1024){
   const length=Math.min(512*1024,metadata.size-start),part=await remote(`(async()=>{const h=await require('node:fs/promises').open(${JSON.stringify(metadata.file)},'r');try{const b=Buffer.alloc(${length}),r=await h.read(b,0,b.length,${start});console.log('BPA_RELEASE_RESULT '+JSON.stringify({length:r.bytesRead,data:b.toString('base64')}));}finally{await h.close();}})()`),bytes=Buffer.from(part.data,'base64');
   if(part.length!==length||bytes.length!==length)fail('Incomplete dependency archive download.');await handle.write(bytes);
  }
  await handle.close();handle=null;
  let entries=0;await tar.t({file:archive,onentry:e=>{validateDependencyEntry(e);entries++;}});
  const proof={...fingerprint,archiveSha256:metadata.archiveSha256,entries,node:metadata.node,arch:metadata.arch,installedVersionsMatch:metadata.installedVersionsMatch,sqliteSharpPass:metadata.sqliteSharpPass};
  const result=await stageDependencyArchive({stage,archive,proof,fingerprint});
  log({dependencyArchiveReused:true,bytes:metadata.size,archiveSha256:proof.archiveSha256,entries});return result;
 }finally{
  if(handle)await handle.close();
  await remote(`(async()=>{await require('node:fs/promises').unlink(${JSON.stringify(metadata.file)});console.log('BPA_RELEASE_RESULT '+JSON.stringify({temporaryArchiveRemoved:true}));})()`).catch(()=>log({temporaryDependencyArchiveCleanupFailed:true}));
 }
}
