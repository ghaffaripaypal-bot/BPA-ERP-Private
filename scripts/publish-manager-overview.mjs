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
// Ada's technical acceptance scope for this exact manager publication. The
// failed/incomplete full run remains an immutable, separately labelled annex.
export const manager031Profile=Object.freeze({id:'manager-home-reports050',app:identity.app,origin:identity.origin,version:'0.41.50',baselineCommit:identity.baselineCommit,baselineRelease:identity.baselineRelease,applicationCommit:'2af83e3f869003b27443e15cb48540b93a420ea0',runtimeSha256:'e36bc34a2b5cfec260fcb7c27d38596745bdaf13fcbac749f26e3c3c3b867902',targetRuntimeSha256:'055ed1bc1b6f3a0ac9bd2c6a4f58b80a70ca6ee2b0409dceb1064efed28cc30a',focusedReceiptSha256:'e543dd12180357b2529eac2acd4642fd5c8d4887d58d7bdaba8c273c17e5c4ab',focusedLogSha256:'7038461bc08815e89d5d40ddeda0d6fa612585df150648f2a78aa699e8995b6b',fullReceiptSha256:'38b88f8396a67f617aa1e90531b646b7d85c732772715b02aca085c4c3256308',fullLogSha256:'91ffcda296e0adcfbfb2001915f0672f05ab11c0bf62d8f0d52ea446633879dc',snapshotSha256:'d6a744bfd8a3d0f8d4c67d9ea4f6817cbfec53175de4801bff390e152404b74d'});
export const manager031TestFiles=Object.freeze(['tests/alert-home-loading.test.mjs','tests/api-v1-phase1.test.mjs','tests/assembly-module-runtime-api.test.mjs','tests/audit-plan-warnings.test.mjs','tests/backup-restore-atomic.test.mjs','tests/base14-api.test.mjs','tests/cleanroom-request-list-api.test.mjs','tests/client-support-chunks.test.mjs','tests/display-clock-integration.test.mjs','tests/fin07-boundaries.test.mjs','tests/flow-handoff-ui.test.mjs','tests/form-draft-operations.test.mjs','tests/form-draft-production.test.mjs','tests/full-backup-integration.test.mjs','tests/leave-privacy-api.test.mjs','tests/manager-overview-data.test.mjs','tests/manager-overview-navigation.test.mjs','tests/manager-overview-node-host.test.mjs','tests/manager-overview-permission-state.test.mjs','tests/manager-suite-fixture.test.mjs','tests/material-needs-projection.test.mjs','tests/production-supply-api.test.mjs','tests/production-supply-priority.test.mjs','tests/production-supply.test.mjs','tests/publish-manager-overview-execution.test.mjs','tests/publish-manager-overview.test.mjs','tests/report-plan-scope-client.test.mjs','tests/report-plan-scope.test.mjs','tests/supply-return-draft-lifecycle.test.mjs']);
const manager031DeltaFiles=['app/page.tsx','package.json','scripts/publish-manager-overview-archive.mjs','scripts/publish-manager-overview-contract.mjs','scripts/publish-manager-overview-execution.mjs','scripts/publish-manager-overview-operations.mjs','scripts/publish-manager-overview.mjs','tests/publish-manager-overview-execution.test.mjs','tests/publish-manager-overview.test.mjs'];
export function assertVersionOnlyDelta({baselinePackage,packageBytes,baselinePage,pageBytes,baselineRuntimeSourceHashes,runtimeSourceHashes}){
 if(![baselinePackage,packageBytes,baselinePage,pageBytes].every(Buffer.isBuffer))throw Error('VERSION_ONLY_BYTES_REQUIRED');
 const oldPackage=JSON.parse(baselinePackage),nextPackage=JSON.parse(packageBytes);
 if(oldPackage.version!=='0.41.31'||nextPackage.version!=='0.41.50')throw Error('EXACT_VERSION_ONLY_TARGET');
 delete oldPackage.version;delete nextPackage.version;if(JSON.stringify(oldPackage)!==JSON.stringify(nextPackage))throw Error('VERSION_ONLY_PACKAGE_DELTA');
 const from='const APP_VERSION = "0.41.31"',to='const APP_VERSION = "0.41.50"',oldPage=baselinePage.toString('utf8');
 if(oldPage.split(from).length!==2||!Buffer.from(oldPage.replace(from,to)).equals(pageBytes))throw Error('VERSION_ONLY_PAGE_DELTA');
 if(sha256(JSON.stringify(baselineRuntimeSourceHashes))!==manager031Profile.runtimeSha256||JSON.stringify(Object.keys(runtimeSourceHashes).sort())!==JSON.stringify(Object.keys(baselineRuntimeSourceHashes).sort()))throw Error('VERSION_ONLY_RUNTIME_SET');
 for(const file of Object.keys(runtimeSourceHashes)){const old=baselineRuntimeSourceHashes[file],current=runtimeSourceHashes[file];if(file==='app/page.tsx'){if(old!==sha256(baselinePage)||current!==sha256(pageBytes))throw Error('VERSION_ONLY_PAGE_HASH');}else if(file==='package.json'){if(old!==sha256(baselinePackage)||current!==sha256(packageBytes))throw Error('VERSION_ONLY_PACKAGE_HASH');}else if(current!==old)throw Error('VERSION_ONLY_UNRELATED_RUNTIME');}
 return {versionOnly:true,applicationCommit:manager031Profile.applicationCommit,fromVersion:'0.41.31',version:'0.41.50',baselineRuntimeSha256:manager031Profile.runtimeSha256,runtimeSha256:sha256(JSON.stringify(runtimeSourceHashes))};
}
function assertScopedRawPass(receipt,bytes){
 assertReleaseCounts(receipt);
 if(!Buffer.isBuffer(bytes)||sha256(bytes)!==receipt.logSha256)throw Error('SCOPED_LOG_CHANGED');
 const log=bytes.toString('utf8'),summary=[...log.matchAll(/^ℹ tests (\d+)\r?\nℹ suites \d+\r?\nℹ pass (\d+)\r?\nℹ fail (\d+)\r?\nℹ cancelled (\d+)\r?\nℹ skipped (\d+)\r?\nℹ todo (\d+)\r?\nℹ duration_ms [\d.]+/gm)].at(-1);
 if(!summary||['tests','pass','fail','cancelled','skipped','todo'].some((key,i)=>receipt[key]!==Number(summary[i+1]))||/^﹣/m.test(log))throw Error('SCOPED_RAW_RESULT_MISMATCH');
}
export function assertManager031Gate({profile,source,focused,fullSuite,publisher,focusedLog,fullLog,publisherLog,publisherSourceHashes}){
 const p=manager031Profile;
 if(profile!==p.id||source?.app!==p.app||source.origin!==p.origin||source.version!==p.version||source.baselineCommit!==p.baselineCommit||source.baselineRelease!==p.baselineRelease)throw Error('MANAGER031_SCOPE_IDENTITY');
 const runtimeSha256=sha256(JSON.stringify(source.runtimeSourceHashes)),versionProof=source.versionOnlyDelta;
 if(!/^[a-f0-9]{40}$/.test(source.commit??'')||source.clean!==true||runtimeSha256!==p.targetRuntimeSha256||versionProof?.versionOnly!==true||versionProof.applicationCommit!==p.applicationCommit||versionProof.fromVersion!=='0.41.31'||versionProof.version!==p.version||versionProof.baselineRuntimeSha256!==p.runtimeSha256||versionProof.runtimeSha256!==runtimeSha256||!Array.isArray(source.changedSinceApplication)||source.changedSinceApplication.some(f=>!manager031DeltaFiles.includes(f))||!['app/page.tsx','package.json','scripts/publish-manager-overview.mjs','tests/publish-manager-overview-execution.test.mjs'].every(f=>source.changedSinceApplication.includes(f)))throw Error('MANAGER031_SOURCE_PROVENANCE');
 if(focused?.kind!=='focused-candidate-tests'||focused.purpose!=='LIMITED_SCOPE_CANDIDATE_EVIDENCE_NOT_FULL_RELEASE_GATE'||focused.sourceCommit!==p.applicationCommit||focused.node!=='v24.21.0'||focused.complete!==true||focused.incomplete!==false||focused.exitCode!==0||focused.sourceStable!==true||focused.fullReleaseGatePass!==false||focused.tests!==446||focused.pass!==446||focused.logSha256!==p.focusedLogSha256)throw Error('MANAGER031_FOCUSED_REQUIRED');
 if(focused.testFileCount!==29||JSON.stringify(focused.testFiles)!==JSON.stringify(manager031TestFiles)||focused.coveredOriginalFailures21!==true||focused.originalCoverage?.length!==21||focused.originalCoverage.some(c=>c.allFilesIncluded!==true||c.allFileTestsPassed!==true||!c.files?.length||c.files.some(f=>!manager031TestFiles.includes(f))))throw Error('MANAGER031_COVERAGE_REQUIRED');
 assertScopedRawPass(focused,focusedLog);
 if(fullSuite?.sourceCommit!==p.applicationCommit||fullSuite.sourceStable!==true||fullSuite.exitCode!==1||fullSuite.timedOut!==true||fullSuite.complete!==false||fullSuite.incomplete!==true||fullSuite.passed!==false||fullSuite.unitFileCount!==507||['tests','pass','fail','skipped','cancelled','todo'].some(key=>fullSuite[key]!==null)||fullSuite.logSha256!==p.fullLogSha256||!Buffer.isBuffer(fullLog)||sha256(fullLog)!==p.fullLogSha256)throw Error('MANAGER031_RED_FULL_ANNEX_REQUIRED');
 if(publisher?.kind!=='manager-publisher-validation'||publisher.sourceCommit!==source.commit||publisher.node!=='v24.21.0'||publisher.complete!==true||publisher.incomplete!==false||publisher.exitCode!==0||publisher.runtimeSha256!==runtimeSha256||JSON.stringify(publisher.testFiles)!==JSON.stringify(['tests/publish-manager-overview-execution.test.mjs','tests/publish-manager-overview.test.mjs'])||!sameFiles(publisher.publisherSourceHashes??{},publisherSourceHashes))throw Error('MANAGER031_PUBLISHER_DELTA_REQUIRED');
 assertScopedRawPass(publisher,publisherLog);
 return {profile:p.id,applicationSourceCommit:p.applicationCommit,publishedSourceCommit:source.commit,focused:'passed',publisherDelta:'passed',fullSuite:'failed-incomplete',allTestsPass:false};
}
async function readManager031Evidence(recipe,source,artifactSha256){
 const receipts={},logs={};for(const kind of ['build','typecheck','focused','browser','fullSuite','publisherValidation']){const ref=recipe.evidence?.[kind];if(!ref||!/^[a-f0-9]{64}$/.test(ref.sha256??''))throw Error('SCOPED_EVIDENCE_REFERENCE');const bytes=await fs.readFile(localEvidencePath(ref.path));if(sha256(bytes)!==ref.sha256)throw Error('SCOPED_EVIDENCE_CHANGED');const r=JSON.parse(bytes),log=await fs.readFile(localEvidencePath(r.log));if(sha256(log)!==r.logSha256)throw Error('SCOPED_EVIDENCE_LOG_CHANGED');receipts[kind]=r;logs[kind]=log;}
 const p=manager031Profile,snapshotBytes=await fs.readFile(localEvidencePath(recipe.evidence.applicationSnapshot?.path));if(recipe.evidence.focused.sha256!==p.focusedReceiptSha256||recipe.evidence.fullSuite.sha256!==p.fullReceiptSha256||recipe.evidence.applicationSnapshot?.sha256!==p.snapshotSha256||sha256(snapshotBytes)!==p.snapshotSha256)throw Error('MANAGER031_PINNED_PROVENANCE');
 const snapshot=JSON.parse(snapshotBytes),baselineRuntimeSourceHashes=Object.fromEntries(Object.keys(source.runtimeSourceHashes).map(f=>[f,snapshot[f]])),versionOnlyDelta=assertVersionOnlyDelta({baselinePackage:execFileSync('git',['show',p.applicationCommit+':package.json'],{cwd:root,windowsHide:true}),packageBytes:await fs.readFile(path.join(root,'package.json')),baselinePage:execFileSync('git',['show',p.applicationCommit+':app/page.tsx'],{cwd:root,windowsHide:true}),pageBytes:await fs.readFile(path.join(root,'app/page.tsx')),baselineRuntimeSourceHashes,runtimeSourceHashes:source.runtimeSourceHashes});
 const publisherSourceHashes={};for(const file of manager031DeltaFiles)publisherSourceHashes[file]=sha256(await fs.readFile(path.join(root,file)));
 const result=assertManager031Gate({profile:recipe.validationProfile,source:{...source,versionOnlyDelta,app:recipe.app,origin:recipe.origin,version:(await json(path.join(root,'package.json'))).version,baselineCommit:identity.baselineCommit,baselineRelease:identity.baselineRelease,changedSinceApplication:split(git('diff','--name-only',p.applicationCommit,source.commit)).sort()},focused:receipts.focused,fullSuite:receipts.fullSuite,publisher:receipts.publisherValidation,focusedLog:logs.focused,fullLog:logs.fullSuite,publisherLog:logs.publisherValidation,publisherSourceHashes});
 for(const kind of ['build','typecheck','browser']){const r=receipts[kind];if(r.kind!==kind||r.sourceCommit!==source.commit||!sameFiles(r.runtimeSourceHashes??{},source.runtimeSourceHashes)||r.artifactSha256!==artifactSha256||r.complete!==true||r.incomplete!==false||r.exitCode!==0||r.node!=='v24.21.0'||!Number.isFinite(Date.parse(r.at)))throw Error('SCOPED_BINDING_'+kind.toUpperCase());}
 const b=receipts.browser,checks=['home','production','obstacles','month','product','search','sort','card-filter-count','source-details','back-forward','focus','keyboard','drawer-escape','loading','empty','error','partial','limited-role','local-vazir','palette'];
 if(b.surface!=='OpenMausBot Browser'||JSON.stringify([...b.viewports??[]].sort((a,b)=>a-b))!=='[360,390,1440]'||checks.some(c=>b.checks?.[c]!=='passed')||!Array.isArray(b.screenshots)||JSON.stringify([...new Set(b.screenshots.map(p=>p.view))].sort())!=='["home","mobile","obstacles","production"]')throw Error('SCOPED_BROWSER_EVIDENCE');
 if(b.viewportMethod==='same-origin-iframe'){if(b.topViewport?.width!==1280||b.topViewport?.height!==720||b.limitations!=='Widths are actual iframe layout viewports; the top-level Browser viewport was 1280x720.'||JSON.stringify([...(b.measuredLayoutWidths??[])].sort((a,b)=>a-b))!=='[360,390,1440]')throw Error('SCOPED_BROWSER_IFRAME');}else if(b.viewportMethod!=='top-level')throw Error('SCOPED_BROWSER_VIEWPORT');
 for(const picture of b.screenshots)if(!/\.(?:png|jpg|jpeg)$/.test(picture.path??'')||sha256(await fs.readFile(localEvidencePath(picture.path)))!==picture.sha256)throw Error('SCOPED_BROWSER_SCREENSHOT');
 if(receipts.build.distManifestSha256!==sha256(JSON.stringify(await manifest(path.join(root,'dist/client')))))throw Error('BUILD_DIST_BINDING');
 return {...receipts,validationSummary:result};
}
async function readEvidence(recipe,source,artifactSha256){
 if(recipe.validationProfile!==undefined){if(recipe.validationProfile!==manager031Profile.id)throw Error('UNKNOWN_VALIDATION_PROFILE');return readManager031Evidence(recipe,source,artifactSha256);}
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
 const source=await sourceProof();let recipe,backup,validationSummary=null;
 if(mode==='publication'){recipe=await json(recipeFile);validationSummary=(await validateRecipe(recipe,source)).validationSummary??null;({backup}=await resolveBackupAuthorization(recipe,backupProof));}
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
 const intent={protocol:'bpa-manager-overview-v1',mode,publishable:mode==='publication',app:identity.app,origin:identity.origin,version:a.version,source,sourceHashes:source.sourceHashes,runtimeSourceHashes:source.runtimeSourceHashes,baseline:{...identity,manifestSha256:baseline.manifestSha256,stage:baselineStage,files:baseline.manifest,provider:baseline.provider,rollbackArchive,rollbackArchiveSha256},stage,files:actual,publisherHashes:await toolsProof(),archive:archiveFile,archiveSha256,manifestSha256:stageProof.manifestSha256,stageProof,distManifestSha256:sha256(JSON.stringify(distManifest)),validationProfile:recipe?.validationProfile??null,validationSummary,evidenceReferences:recipe?.evidence??null,recipeFile:recipeFile?path.resolve(recipeFile):null,backupDirectory:recipe?.backupDirectory??null,backupWaiver:recipe?.backupWaiver??null,backup:backup?{dailySha256:backup.daily.sha256,snapshotSha256:backup.snapshot.sha256}:null,sqlMigrationsInvoked:false,productionDatabaseRestored:false,createdAt:new Date().toISOString()};
 const id=sha256(JSON.stringify(intent));await write(dir,'prepared-intent.json',{id,intent});console.log(JSON.stringify({prepared:true,mode,publishable:intent.publishable,id,directory:dir,stage,archiveSha256,rollbackArchiveSha256,files:Object.keys(actual).length,sourceCommit:source.commit,sourceClean:source.clean,dispatch:false}));
}
async function frozen(directory,id,{requireFreshBackups=true}={}){
 const {id:storedId,intent}=await json(path.join(directory,'prepared-intent.json'));if(storedId!==id||sha256(JSON.stringify(intent))!==id||intent.protocol!=='bpa-manager-overview-v1'||intent.mode!=='publication'||intent.publishable!==true||intent.version!=='0.41.50'||intent.app!==identity.app||intent.origin!==identity.origin)throw Error('EXACT_PUBLICATION_INTENT_REQUIRED');
 const source=await sourceProof();if(source.commit!==intent.source.commit||source.clean!==true||!sameFiles(source.runtimeSourceHashes,intent.runtimeSourceHashes))throw Error('EXACT_CLEAN_SOURCE_REQUIRED');assertFrozen({intent,currentSource:source.sourceHashes,currentArtifact:await manifest(intent.stage),publisherHashes:await toolsProof(),archiveSha256:sha256(await fs.readFile(intent.archive))});
 if(!sameFiles(await manifest(baselineStage),intent.baseline.files)||sha256(await fs.readFile(intent.baseline.rollbackArchive))!==intent.baseline.rollbackArchiveSha256)throw Error('ROLLBACK_ARTIFACT_CHANGED');
 const archiveTools=(await helper()).requireHost('tar');await verifyManagerArchive({tar:archiveTools,file:intent.archive,expected:intent.files});await verifyManagerArchive({tar:archiveTools,file:intent.baseline.rollbackArchive,expected:intent.baseline.files});const recipe=await json(intent.recipeFile),checked=await validateRecipe(recipe,source);if(intent.validationProfile!==(recipe.validationProfile??null)||JSON.stringify(intent.evidenceReferences)!==JSON.stringify(recipe.evidence)||JSON.stringify(intent.validationSummary)!==JSON.stringify(checked.validationSummary??null))throw Error('FROZEN_VALIDATION_SCOPE_CHANGED');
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
