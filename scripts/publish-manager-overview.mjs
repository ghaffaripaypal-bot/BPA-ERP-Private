import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {identity,sha256,sameFileHashes as sameFiles,manifest,assertProvider,assertSource,assertStage,assertBackups,assertBackupWaiver,resolveBackupAuthorization,assertFrozen,assertEvidence,assertRuntimeInputInventory} from './publish-manager-overview-contract.mjs';
import {buildLiaraApplicationBundles} from './lib/liara-application-bundles.mjs';
import {dispatchManagerPublication,verifyManagerPublication} from './publish-manager-overview-execution.mjs';
import {verifyManagerArchive} from './publish-manager-overview-archive.mjs';
import {createManagerPublicationOps} from './publish-manager-overview-operations.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),evidence=path.join(root,'review/home-reports'),prior=path.resolve(root,'../erp-shortage-ui-20261118/release-review/next-ui-04128');
const baselineStage='C:/Users/milad/.codex/worktrees/bpa-purchase-approval-audience-20261118/BPA ERP/output/liara-migration/deploy-release-1795064980926',localLock='C:/Users/milad/Documents/BPA ERP/output/production-publication.lock',remoteLock='/app/data/maintenance/code-only-publication.lock';
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true}).trim(),json=async file=>JSON.parse(await fs.readFile(file,'utf8')),write=(dir,name,value)=>fs.writeFile(path.join(dir,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600}),split=s=>s.split(/\r?\n/).filter(Boolean);
const helper=async()=>import(pathToFileURL(path.join(prior,'common.mjs')));
const inputPaths=['app','db','drizzle','public','deployment/node-host','build/client-support-chunks.mjs','package.json','pnpm-lock.yaml','vite.config.ts','tsconfig.json','scripts/sync-prerendered-shell.mjs'];
async function sourceProof(){
 const untracked=split(git('ls-files','--others','--exclude-standard','--','app','db','drizzle','public','deployment/node-host'));
 const ignored=split(git('ls-files','--others','--ignored','--exclude-standard','--','app','db','drizzle','public'));
 assertRuntimeInputInventory({untracked,ignored});
 const files=[...new Set([...split(git('diff','--name-only',identity.baselineCommit)),...split(git('ls-files','--others','--exclude-standard','--','scripts/publish-manager-overview*.mjs','tests/publish-manager-overview*.mjs','docs/operations/manager-overview-publisher-20261119.md'))])].sort(),sourceHashes={},runtimeSourceHashes={};
 for(const f of files)sourceHashes[f]=sha256(await fs.readFile(path.join(root,f)));
 for(const f of split(git('ls-files','--',...inputPaths)).sort())runtimeSourceHashes[f]=sha256(await fs.readFile(path.join(root,f)));
 return {root,commit:git('rev-parse','HEAD'),clean:git('status','--porcelain','--untracked-files=no')==='',files,sourceHashes,runtimeSourceHashes};
}
async function toolsProof(){
 const own=split(git('ls-files','--cached','--others','--exclude-standard','--','scripts/publish-manager-overview*.mjs'));
 const names=[...new Set([...own,'scripts/prepare-liara-release.mjs','scripts/lib/liara-application-bundles.mjs','scripts/lib/liara-release-exec.mjs','scripts/lib/liara-publication-safety.mjs'])].sort(),proof={};for(const f of names)proof[f]=sha256(await fs.readFile(path.join(root,f)));
 const h=await helper(),external=['scripts/lib/liara-release-intent.mjs','scripts/lib/liara-api-v1-release.mjs','deployment/node-host/release-migrations.mjs','scripts/lib/liara-release-exec.mjs','scripts/lib/liara-maintenance-command.mjs','scripts/lib/liara-publication-safety.mjs','deployment/liara-tools/node_modules/@liara/cli/lib/services/upload.js','deployment/liara-tools/package-lock.json'];for(const f of external)proof['tool-host/'+f]=sha256(await fs.readFile(path.join(h.repo,f)));proof['prior/common.mjs']=sha256(await fs.readFile(path.join(prior,'common.mjs')));return proof;
}
async function locks(c){let local=false;try{await fs.lstat(localLock);local=true;}catch(e){if(e.code!=='ENOENT')throw e;}const r=await c.remote(`(async()=>{const fs=require('node:fs/promises'),r={};for(const[k,p]of Object.entries({remoteLock:${JSON.stringify(remoteLock)},maintenance:'/app/data/maintenance.json'})){try{await fs.lstat(p);r[k]=true;}catch(e){if(e.code!=='ENOENT')throw e;r[k]=false;}}console.log('BPA_RELEASE_RESULT '+JSON.stringify(r));})()`);return {localLock:local,...r};}
async function baselineProof(c){
 const file=path.join(evidence,'publisher-final-live-baseline.json'),b=await json(file);
 if(sha256(await fs.readFile(file))!=='290274428b98644e710ac431de4c5b6902a2f111c5c66e422fab27edb5faecac'||b.manifestSha256!=='e827925090d7add5279f52af25cfac3c64ff5cfb879ef36854788ddf9b601cce'||Object.keys(b.manifest).length!==238||sha256(JSON.stringify(b.manifest))!==b.manifestSha256)throw Error('PINNED_INDEPENDENT_BASELINE_REQUIRED');
 if(b.complete!==true||b.independentLiveBaseline!==true||b.provider.latest.id!==identity.baselineRelease||b.runtime.verified!==true||b.inventory.node!=='v24.21.0'||b.stageComparison.mismatch.length||b.stageComparison.extra.length||b.stageComparison.missing.length)throw Error('INDEPENDENT_BASELINE_REQUIRED');
 assertProvider(c.provider,b.provider,await locks(c));if(!sameFiles(await manifest(baselineStage),b.manifest))throw Error('BASELINE_STAGE_DRIFT');return b;
}
async function methods(stage){const {routes}=await import(pathToFileURL(path.join(stage,'routes.mjs')).href+'?manager-publication='+Date.now());return Object.fromEntries(Object.entries(routes).sort(([a],[b])=>a.localeCompare(b)).map(([n,r])=>[n,Object.keys(r).filter(k=>['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(k)).sort()]));}
async function backupProof(dir,{fresh=true}={}){
 const daily=await json(path.join(dir,'independent-daily-restore.json')),snapshot=await json(path.join(dir,'independent-online-snapshot.json'));if(fresh)assertBackups({daily,snapshot});
 for(const[file,digest]of [[path.join(daily.privateDirectory,'daily.bpaenc'),daily.sha256],[snapshot.localFile,snapshot.sha256],[snapshot.restoredFile,snapshot.restoredSha256]])if(typeof file!=='string'||sha256(await fs.readFile(file))!==digest)throw Error('INDEPENDENT_BACKUP_FILE_CHANGED');
 if(snapshot.restored!==true||snapshot.localChecks?.integrity!=='ok'||snapshot.localChecks?.foreignKeyViolations!==0)throw Error('INDEPENDENT_SNAPSHOT_RESTORE_READBACK');return {daily,snapshot};
}
function localEvidencePath(relative){if(typeof relative!=='string'||!/^review\/home-reports\/[A-Za-z0-9._/-]+$/.test(relative)||relative.split('/').includes('..'))throw Error('EVIDENCE_PATH');return path.join(root,relative);}
export const releaseSkipInventorySha256='0c3a2d7f5b46037dfe3a58ee1116b1100b66048eabda6b32c3b01c69735a7d57';
export function assertReleaseCounts(release,{approvedSkipped=0}={}){
 const fields=['tests','pass','fail','skipped','cancelled','todo'];
 if(!release||fields.some(key=>!Number.isSafeInteger(release[key])||release[key]<0)||release.tests<=0||release.pass<=0||release.pass+release.skipped!==release.tests||release.fail!==0||release.skipped!==approvedSkipped||release.cancelled!==0||release.todo!==0)throw Error('INCOMPLETE_RELEASE_GATE');
 return true;
}
// Only these 27 unchanged, unavailable private-copy cases may be conditional.
// The pinned local review file is never packaged or treated as a passing test.
export async function assertReleaseGate(release,{logBytes,inventoryBytes,readSource,exists}={}){
 assertReleaseCounts(release,{approvedSkipped:release?.skipped===27?27:0});
 if(!Buffer.isBuffer(logBytes))throw Error('RELEASE_RAW_LOG_REQUIRED');
 const log=logBytes.toString(logBytes[0]===255&&logBytes[1]===254?'utf16le':'utf8').replace(/^\uFEFF/,'');
 const summaries=[...log.matchAll(/^ℹ tests (\d+)\r?\nℹ suites \d+\r?\nℹ pass (\d+)\r?\nℹ fail (\d+)\r?\nℹ cancelled (\d+)\r?\nℹ skipped (\d+)\r?\nℹ todo (\d+)\r?\nℹ duration_ms [\d.]+/gm)],summary=summaries.at(-1);
 if(!summary||['tests','pass','fail','cancelled','skipped','todo'].some((key,i)=>release[key]!==Number(summary[i+1])))throw Error('RELEASE_RAW_SUMMARY_MISMATCH');
 const skipLines=log.split(/\r?\n/).filter(line=>line.startsWith('﹣'));
 if(release.skipped===0){if(skipLines.length||release.conditionalSkips?.length)throw Error('UNEXPECTED_CONDITIONAL_SKIP');return true;}
 if(release.skipInventorySha256!==releaseSkipInventorySha256||release.skipEvidenceBaseline!==identity.baselineCommit)throw Error('PINNED_SKIP_INVENTORY_REQUIRED');
 const bytes=inventoryBytes??await fs.readFile(path.join(evidence,'ada-final-skip-inventory.json'));
 if(sha256(bytes)!==releaseSkipInventorySha256)throw Error('PINNED_SKIP_INVENTORY_CHANGED');
 const inventory=JSON.parse(bytes),expected=inventory.expectedSkips;
 if(inventory.baseline!==identity.baselineCommit||inventory.noTestChanges!==true||inventory.forcedPortableEnvironment!==false||!Array.isArray(expected)||expected.length!==27||new Set(expected.map(item=>item.title)).size!==27)throw Error('SKIP_BASELINE_PROOF');
 if(['BPA_STATS_PORTABLE_FIXTURE','BPA_MODULE_BOOTSTRAP_SOURCE','BPA_MODULE_FIX_SOURCE','BPA_PURCHASE_CUSTODY_SOURCE'].some(key=>Boolean(process.env[key])))throw Error('FORCED_SKIP_ENVIRONMENT');
 const byTitle=new Map(expected.map(item=>[item.title,item])),seen=new Set(),actual=[];
 for(const line of skipLines){
  const match=line.match(/^﹣ (.+) \((\d+(?:\.\d+)?)ms\) # (.*)$/),item=match&&byTitle.get(match[1]);
  if(!item||match[3]!==String(item.reason||'SKIP')||seen.has(item.title))throw Error('UNKNOWN_DUPLICATE_OR_CHANGED_SKIP');
  seen.add(item.title);actual.push({title:item.title,file:item.file,reason:item.reason,logLine:line});
 }
 const order=(a,b)=>a.file.localeCompare(b.file)||a.title.localeCompare(b.title);actual.sort(order);
 if(actual.length!==27||!Array.isArray(release.conditionalSkips)||release.conditionalSkips.length!==27||actual.some((item,i)=>{const claimed=release.conditionalSkips[i];return !claimed||Object.keys(claimed).sort().join(',')!=='file,logLine,reason,title'||Object.keys(item).some(key=>claimed[key]!==item[key]);}))throw Error('EXACT_SKIP_RECORDS_REQUIRED');
 const read=readSource??(async(file,baseline)=>baseline?execFileSync('git',['show',identity.baselineCommit+':'+file],{cwd:root,windowsHide:true}):fs.readFile(path.join(root,file)));
 const available=exists??(async file=>{try{await fs.access(path.join(root,file));return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}}),checked=new Set(),resources=new Set();
 for(const item of expected){
  if(item.sameAsBaseline!==true||!item.conditionSource||item.sourceSha256!==item.baselineSha256||!Array.isArray(item.dependencies)||!Array.isArray(item.availability)||!item.availability.some(resource=>resource.exists===false))throw Error('SKIP_BASELINE_PROOF');
  for(const proof of [{file:item.file,sourceSha256:item.sourceSha256,baselineSha256:item.baselineSha256,sameAsBaseline:item.sameAsBaseline},...item.dependencies]){
   if(proof.sameAsBaseline!==true||proof.sourceSha256!==proof.baselineSha256)throw Error('SKIP_SOURCE_DRIFT');
   if(!checked.has(proof.file)){const current=await read(proof.file,false),baseline=await read(proof.file,true);if(sha256(current)!==proof.sourceSha256||sha256(baseline)!==proof.baselineSha256)throw Error('SKIP_SOURCE_DRIFT');checked.add(proof.file);}
  }
  for(const resource of item.availability)if(!resources.has(resource.path)){if(await available(resource.path)!==resource.exists)throw Error('SKIP_CONDITION_CHANGED');resources.add(resource.path);}
 }
 return true;
}
async function readEvidence(recipe,source,artifactSha256){
 const receipts={};let releaseLog;for(const kind of ['build','typecheck','release','browser']){const ref=recipe.evidence?.[kind];if(!ref||!/^[a-f0-9]{64}$/.test(ref.sha256))throw Error('EVIDENCE_REFERENCE_REQUIRED');const f=localEvidencePath(ref.path),bytes=await fs.readFile(f);if(sha256(bytes)!==ref.sha256)throw Error('REVIEW_EVIDENCE_CHANGED');const r=JSON.parse(bytes),log=await fs.readFile(localEvidencePath(r.log));if(sha256(log)!==r.logSha256)throw Error('EVIDENCE_LOG_CHANGED');if(kind==='release')releaseLog=log;if(kind==='browser')for(const picture of r.screenshots??[]){if(!/\.(?:png|jpg|jpeg)$/.test(picture.path??'')||sha256(await fs.readFile(localEvidencePath(picture.path)))!==picture.sha256)throw Error('BROWSER_SCREENSHOT_CHANGED');}receipts[kind]=r;}
 assertEvidence({receipts,commit:source.commit,runtimeSourceHashes:source.runtimeSourceHashes,artifactSha256});
 await assertReleaseGate(receipts.release,{logBytes:releaseLog});
 const dist=await manifest(path.join(root,'dist/client'));if(receipts.build.distManifestSha256!==sha256(JSON.stringify(dist)))throw Error('BUILD_DIST_BINDING');return receipts;
}
async function validateRecipe(recipe,source){
 if(recipe.app!==identity.app||recipe.origin!==identity.origin||recipe.baselineManifestSha256!=='e827925090d7add5279f52af25cfac3c64ff5cfb879ef36854788ddf9b601cce')throw Error('REVIEW_RECIPE_IDENTITY');
 if(recipe.backupWaiver!==undefined){assertBackupWaiver(recipe.backupWaiver);if(recipe.backupDirectory!==undefined&&recipe.backupDirectory!==null)throw Error('AMBIGUOUS_BACKUP_AUTHORIZATION');}
 assertSource({...source,ancestor:git('merge-base',identity.baselineCommit,source.commit)===identity.baselineCommit,reviewedSourceHashes:recipe.reviewedSourceHashes,oldPackage:JSON.parse(git('show',identity.baselineCommit+':package.json')),newPackage:await json(path.join(root,'package.json')),routeSource:await fs.readFile(path.join(root,'app/api/manager-overview/route.ts'),'utf8'),pageSource:await fs.readFile(path.join(root,'app/page.tsx'),'utf8')});
 return readEvidence(recipe,source,recipe.artifactSha256);
}
async function prepare(mode,recipeFile){
 const source=await sourceProof();let recipe,backup;
 if(mode==='publication'){recipe=await json(recipeFile);await validateRecipe(recipe,source);({backup}=await resolveBackupAuthorization(recipe,backupProof));}
 else{if((await json(path.join(root,'package.json'))).version!==identity.baselineVersion||!/\bconst\s+APP_VERSION\s*=\s*"0\.41\.30"/.test(await fs.readFile(path.join(root,'app/page.tsx'),'utf8')))throw Error('CANDIDATE_VERSION_CHANGED');const build=await json(path.join(evidence,'final-build.json'));if(build.exit!==0||build.node!=='v24.21.0')throw Error('FRESH_BUILD_REQUIRED');git('diff','--exit-code',source.commit,'--',...inputPaths);}
 const h=await helper(),c=await h.context(),baseline=await baselineProof(c),dir=await fs.mkdtemp(path.join(evidence,'publisher-final-'+mode+'-'));
 const log=await fs.open(path.join(dir,'canonical-prepare.log'),'wx');try{execFileSync(process.execPath,['scripts/prepare-liara-release.mjs'],{cwd:root,stdio:['ignore',log.fd,log.fd],windowsHide:true,timeout:240000});}finally{await log.close();}
 const a=await json(path.join(root,'output/liara-migration/code-release.json'));if(a.app!==identity.app||a.origin!==identity.origin||a.containsSeed!==false||a.commit!==source.commit||!/^deploy-release-\d+$/.test(a.stage))throw Error('ARTIFACT_IDENTITY');
 const stage=path.join(root,'output/liara-migration',a.stage),actual=await manifest(stage),canonicalDir=await fs.mkdtemp(path.join(dir,'canonical-'));await buildLiaraApplicationBundles({root,stage:canonicalDir});
 const canonical=Object.fromEntries(Object.entries(baseline.manifest).filter(([n])=>!n.startsWith('public/')));canonical['routes.mjs']=sha256(await fs.readFile(path.join(canonicalDir,'routes.mjs')));canonical['private-config.json']=sha256(JSON.stringify({origin:identity.origin,version:a.version}));if(sha256(await fs.readFile(path.join(canonicalDir,'application-jobs.mjs')))!==baseline.manifest['application-jobs.mjs'])throw Error('UNRELATED_APPLICATION_JOB_DELTA');const distManifest=await manifest(path.join(root,'dist/client'));for(const[n,d]of Object.entries(distManifest))canonical['public/'+n]=d;
 if(!sameFiles(actual,canonical))throw Error('CANONICAL_ARTIFACT_BYTES');await fs.copyFile(path.join(baselineStage,'environment.mjs'),path.join(canonicalDir,'environment.mjs'));
 const stageProof=assertStage({baseline:baseline.manifest,actual,canonical,config:await json(path.join(stage,'private-config.json')),routeMethods:await methods(canonicalDir),baselineRouteMethods:await methods(baselineStage),mode});
 if(mode==='publication'&&recipe.artifactSha256!==stageProof.manifestSha256)throw Error('REVIEWED_ARTIFACT_CHANGED');
 const latest=await sourceProof();if(!sameFiles(latest.sourceHashes,source.sourceHashes)||!sameFiles(latest.runtimeSourceHashes,source.runtimeSourceHashes))throw Error('SOURCE_CHANGED_DURING_PACKAGE');
 const tar=h.requireHost('tar');async function archive(sourceDir,file,files){await tar.c({cwd:sourceDir,file,gzip:true,portable:true,strict:true},Object.keys(files));await verifyManagerArchive({tar,file,expected:files});return sha256(await fs.readFile(file));}
 const archiveFile=path.join(dir,'source.tar.gz'),archiveSha256=await archive(stage,archiveFile,actual),rollbackArchive=path.join(dir,'rollback-code-only.tar.gz'),rollbackArchiveSha256=await archive(baselineStage,rollbackArchive,baseline.manifest);
 const intent={protocol:'bpa-manager-overview-v1',mode,publishable:mode==='publication',app:identity.app,origin:identity.origin,version:a.version,source,sourceHashes:source.sourceHashes,runtimeSourceHashes:source.runtimeSourceHashes,baseline:{...identity,manifestSha256:baseline.manifestSha256,stage:baselineStage,files:baseline.manifest,provider:baseline.provider,rollbackArchive,rollbackArchiveSha256},stage,files:actual,publisherHashes:await toolsProof(),archive:archiveFile,archiveSha256,manifestSha256:stageProof.manifestSha256,stageProof,distManifestSha256:sha256(JSON.stringify(distManifest)),evidenceReferences:recipe?.evidence??null,recipeFile:recipeFile?path.resolve(recipeFile):null,backupDirectory:recipe?.backupDirectory??null,backupWaiver:recipe?.backupWaiver??null,backup:backup?{dailySha256:backup.daily.sha256,snapshotSha256:backup.snapshot.sha256}:null,sqlMigrationsInvoked:false,productionDatabaseRestored:false,createdAt:new Date().toISOString()};
 const id=sha256(JSON.stringify(intent));await write(dir,'prepared-intent.json',{id,intent});console.log(JSON.stringify({prepared:true,mode,publishable:intent.publishable,id,directory:dir,stage,archiveSha256,rollbackArchiveSha256,files:Object.keys(actual).length,sourceCommit:source.commit,sourceClean:source.clean,dispatch:false}));
}
async function frozen(directory,id,{requireFreshBackups=true}={}){
 const {id:storedId,intent}=await json(path.join(directory,'prepared-intent.json'));if(storedId!==id||sha256(JSON.stringify(intent))!==id||intent.protocol!=='bpa-manager-overview-v1'||intent.mode!=='publication'||intent.publishable!==true||intent.version!=='0.41.31'||intent.app!==identity.app||intent.origin!==identity.origin)throw Error('EXACT_PUBLICATION_INTENT_REQUIRED');
 const source=await sourceProof();if(source.commit!==intent.source.commit||source.clean!==true||!sameFiles(source.runtimeSourceHashes,intent.runtimeSourceHashes))throw Error('EXACT_CLEAN_SOURCE_REQUIRED');assertFrozen({intent,currentSource:source.sourceHashes,currentArtifact:await manifest(intent.stage),publisherHashes:await toolsProof(),archiveSha256:sha256(await fs.readFile(intent.archive))});
 if(!sameFiles(await manifest(baselineStage),intent.baseline.files)||sha256(await fs.readFile(intent.baseline.rollbackArchive))!==intent.baseline.rollbackArchiveSha256)throw Error('ROLLBACK_ARTIFACT_CHANGED');
 const archiveTools=(await helper()).requireHost('tar');await verifyManagerArchive({tar:archiveTools,file:intent.archive,expected:intent.files});await verifyManagerArchive({tar:archiveTools,file:intent.baseline.rollbackArchive,expected:intent.baseline.files});const recipe=await json(intent.recipeFile);await validateRecipe(recipe,source);
 if(intent.backupWaiver!==null&&intent.backupWaiver!==undefined){assertBackupWaiver(intent.backupWaiver);if(!sameFiles(intent.backupWaiver,recipe.backupWaiver??{})||intent.backup!==null||intent.backupDirectory!==null)throw Error('INTENT_BACKUP_WAIVER_CHANGED');}
 else{if(recipe.backupWaiver!==undefined||recipe.backupDirectory!==intent.backupDirectory)throw Error('INTENT_BACKUP_WAIVER_CHANGED');const {backup:b}=await resolveBackupAuthorization(recipe,dir=>backupProof(dir,{fresh:requireFreshBackups}));if(b.daily.sha256!==intent.backup.dailySha256||b.snapshot.sha256!==intent.backup.snapshotSha256)throw Error('INTENT_BACKUP_CHANGED');}return intent;
}
async function execute(command,directory,id){const intent=await frozen(directory,id,{requireFreshBackups:command==='dispatch'}),helpers=await helper(),ops=createManagerPublicationOps({directory,intent,id,helpers,frozen:opts=>frozen(directory,id,opts),baselineProof});if(command==='dispatch')return dispatchManagerPublication({intent,id,ops});return verifyManagerPublication({intent,id,ops});}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
const [command,arg,id]=process.argv.slice(2);
try{
 if(command==='candidate'&&!arg&&!id)await prepare('candidate');
 else if(command==='validate-recipe'&&arg&&!id){const source=await sourceProof();await validateRecipe(await json(path.resolve(arg)),source);console.log(JSON.stringify({valid:true,externalWrites:false}));}
 else if(command==='prepare'&&arg&&!id)await prepare('publication',path.resolve(arg));
 else if(['dispatch','verify'].includes(command)&&arg&&/^[a-f0-9]{64}$/.test(id??''))console.log(JSON.stringify(await execute(command,path.resolve(arg),id)));
 else throw Error('USAGE_CANDIDATE_OR_PREPARE_RECIPE_OR_DISPATCH_REVIEWED_DIRECTORY_ID_OR_VERIFY_DIRECTORY_ID');
}catch(e){console.error(JSON.stringify({failed:true,error:/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'MANAGER_PUBLICATION_FAILED',rawErrorSuppressed:true,dispatchStateMayBeUncertain:command==='dispatch',automaticRetry:false}));process.exitCode=1;}
}
