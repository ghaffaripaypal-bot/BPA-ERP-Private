import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

export const identity=Object.freeze({app:'bpa-erp-copy-20261015',origin:'https://erp.evotecmed.com',baselineVersion:'0.41.30',baselineCommit:'1f58620379177f716e4a5ef43929e7740ebcd19f',baselineRelease:'6afe86c58b09cb3d10f4a41c',baselineTag:'v428'});
// This exception is the owner's explicit instruction for this one release. It
// does not alter the daily backup jobs or authorize a production DB restore.
export const ownerBackupWaiver=Object.freeze({protocol:'bpa-manager-overview-backup-waiver-v1',owner:'Milaad',date:'2026-11-19',app:identity.app,origin:identity.origin,version:'0.41.50',baselineRelease:identity.baselineRelease,scope:'this-code-only-publication',instruction:'backup o veleshkon , 21 shekasto baresi kon , ok shod enteshar bede tamum she',dailyBackupJobsUnchanged:true,productionDatabaseRestoreAuthorized:false});
export const runtimeSourceAllowlist=Object.freeze(['app/api/manager-overview/route.ts','app/lib/manager-overview-data.d.mts','app/lib/manager-overview-data.mjs','app/lib/manager-overview-navigation.mjs','app/manager-overview.css','app/page.tsx','app/sections/ManagerOverview.tsx','app/sections/RoleWorkbench.tsx','app/components/workspaces/InjectionMaterialRequestsPanel.tsx','app/components/ProductionSupplyPanel.tsx','build/client-support-chunks.mjs','package.json']);
export const sha256=value=>createHash('sha256').update(value).digest('hex');
export const sameFileHashes=(a,b)=>Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(n=>Object.hasOwn(b,n)&&a[n]===b[n]);
const fail=code=>{throw Error('MANAGER_PUBLICATION_'+code);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export function assertProvider(provider,baselineProvider,{localLock=false,remoteLock=false,maintenance=false}={}){
 if([provider?.configFingerprint,provider?.envFingerprint,baselineProvider?.configFingerprint,baselineProvider?.envFingerprint].some(v=>!digest(v)))fail('CONFIG_ENV_FINGERPRINT_REQUIRED');
 if(provider?.project?.app!==identity.app||provider.currentRelease!==identity.baselineRelease||provider.latest?.id!==identity.baselineRelease||provider.latest.tag!==identity.baselineTag||provider.latest.state!=='READY'||provider.latest.message!=='BPA04130 '+identity.baselineCommit||provider.allRecentTerminal!==true)fail('EXACT_BASELINE');
 if(provider.configFingerprint!==baselineProvider.configFingerprint||provider.envFingerprint!==baselineProvider.envFingerprint)fail('CONFIG_ENV_DRIFT');
 if(provider.quota?.safe!==true||provider.quota.available<2||provider.germanyBuilderIncluded!==true)fail('COST_ROLLBACK_CAPACITY');
 if(localLock!==false||remoteLock!==false||maintenance!==false)fail('LOCK_OR_MAINTENANCE');
 return true;
}
export function assertSource({commit,clean,ancestor,files,sourceHashes,reviewedSourceHashes,oldPackage,newPackage,routeSource,pageSource}){
 if(!/^[a-f0-9]{40}$/.test(commit??'')||clean!==true||ancestor!==true)fail('FROZEN_SOURCE');
 if(!Array.isArray(files)||!files.length||new Set(files).size!==files.length)fail('SOURCE_FILES');
 for(const file of files){
  if(!runtimeSourceAllowlist.includes(file)&&!/^docs\/(?:operations|plans)\/[A-Za-z0-9._/-]+\.md$/.test(file)&&!/^tests\/[A-Za-z0-9._/-]+\.(?:mjs|tsx?|html)$/.test(file)&&!/^scripts\/publish-manager-overview(?:-[a-z-]+)?\.mjs$/.test(file))fail('SOURCE_SCOPE');
  if(!digest(sourceHashes[file])||sourceHashes[file]!==reviewedSourceHashes[file])fail('SOURCE_HASH');
 }
 if(!same(Object.keys(sourceHashes).sort(),[...files].sort())||!same(Object.keys(reviewedSourceHashes).sort(),[...files].sort()))fail('SOURCE_HASH_SET');
 if(oldPackage.version!==identity.baselineVersion||newPackage.version!=='0.41.50')fail('VERSION_STEP');
 if(!/\bconst\s+APP_VERSION\s*=\s*["']0\.41\.50["']/.test(pageSource??''))fail('VISIBLE_VERSION_STEP');
 const oldRest={...oldPackage},newRest={...newPackage};delete oldRest.version;delete newRest.version;
 if(!same(oldRest,newRest))fail('DEPENDENCY_OR_SCRIPT_DELTA');
 if(!/export\s+async\s+function\s+GET\b/.test(routeSource)||/export\s+(?:async\s+)?function\s+(?:POST|PUT|PATCH|DELETE)\b|export\s*\{[^}]*\b(?:POST|PUT|PATCH|DELETE)\b/.test(routeSource))fail('READ_ONLY_ROUTE');
 return true;
}
function safeName(name){
 if(typeof name!=='string'||name.startsWith('/')||name.includes('\\')||name.split('/').some(p=>!p||p==='.'||p==='..')||/(?:^|\/)(?:data|seed|node_modules|app-code|\.git|fixtures?|tests)(?:\/|$)/i.test(name)||/\.(?:sqlite3?|db|bpaenc|zip|tgz|gz|tar|pem|key|map)$/i.test(name)||/(?:^|\/)(?:\.env(?:\.|$)|[^/]*(?:credential|secret)[^/]*)/i.test(name))fail('PRIVATE_OR_UNEXPECTED_FILE');
 if(name.startsWith('public/')&&name.split('/').slice(1).some(p=>p.startsWith('.'))&&!['public/.assetsignore','public/.vite','public/.vite/manifest.json'].includes(name))fail('UNREVIEWED_PRIVATE_METADATA');
}
export async function manifest(stage){
 const files={};async function walk(rel=''){for(const e of await fs.readdir(path.join(stage,rel),{withFileTypes:true})){const name=rel?rel+'/'+e.name:e.name;safeName(name);if(e.isSymbolicLink())fail('SYMLINK');if(e.isDirectory())await walk(name);else if(e.isFile())files[name]=sha256(await fs.readFile(path.join(stage,name)));else fail('FILE_TYPE');}}
 await walk();return Object.fromEntries(Object.entries(files).sort(([a],[b])=>a.localeCompare(b)));
}
export function assertStage({baseline,actual,canonical,config,routeMethods,baselineRouteMethods,mode='publication'}){
 if(!same(Object.keys(actual).sort(),Object.keys(canonical).sort())||Object.keys(actual).some(n=>actual[n]!==canonical[n]||!digest(actual[n])))fail('CANONICAL_ARTIFACT');
 for(const name of Object.keys(actual))safeName(name);
 if(!['publication','candidate'].includes(mode))fail('MODE');
 if(!same(Object.keys(config).sort(),['origin','version'])||config.origin!==identity.origin||config.version!==(mode==='publication'?'0.41.50':identity.baselineVersion))fail('PRIVATE_CONFIG');
 const runtimeDelta=Object.keys({...baseline,...actual}).filter(n=>!n.startsWith('public/')&&baseline[n]!==actual[n]).sort();
 if(!same(runtimeDelta,mode==='publication'?['private-config.json','routes.mjs']:['routes.mjs']))fail('RUNTIME_ALLOWLIST');
 const extra=Object.keys(routeMethods).filter(n=>!Object.hasOwn(baselineRouteMethods,n));
 if(!same(extra,['/api/manager-overview'])||!same(routeMethods['/api/manager-overview'],['GET']))fail('ROUTE_ALLOWLIST');
 for(const [name,methods]of Object.entries(baselineRouteMethods))if(!same(routeMethods[name],methods))fail('EXISTING_ROUTE_CONTRACT');
 const privateMetadata=['public/.assetsignore','public/.vite/manifest.json'];
 if(privateMetadata.some(n=>!digest(actual[n])))fail('PRIVATE_METADATA_REQUIRED');
 return {runtimeDelta,files:Object.keys(actual).length,privateMetadata,manifestSha256:sha256(JSON.stringify(actual))};
}
export function assertBackups({daily,snapshot,now=Date.now()}){
 for(const proof of [daily,snapshot]){const age=now-Date.parse(proof?.at);if(proof?.independent!==true||!digest(proof.sha256)||!Number.isFinite(age)||age<0||age>90*60*1000)fail('FRESH_INDEPENDENT_BACKUP');}
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
 if(daily.restored!==true||snapshot.restored!==true||daily.backupDayTehran!==today||snapshot.integrity!=='ok'||snapshot.foreignKeyViolations!==0||snapshot.productionDatabaseRestored!==false)fail('INDEPENDENT_RESTORE');
 return true;
}
export function assertBackupWaiver(waiver){
 if(!waiver||!same(Object.keys(waiver).sort(),Object.keys(ownerBackupWaiver).sort())||Object.keys(ownerBackupWaiver).some(key=>waiver[key]!==ownerBackupWaiver[key]))fail('EXACT_OWNER_BACKUP_WAIVER_REQUIRED');
 return true;
}
export async function resolveBackupAuthorization(recipe,readBackup){
 if(recipe.backupWaiver!==undefined){
  assertBackupWaiver(recipe.backupWaiver);
  if(recipe.backupDirectory!==undefined&&recipe.backupDirectory!==null)fail('AMBIGUOUS_BACKUP_AUTHORIZATION');
  return {backup:null,backupDirectory:null,backupWaiver:recipe.backupWaiver};
 }
 if(typeof recipe.backupDirectory!=='string'||!recipe.backupDirectory)fail('BACKUP_PROOF_OR_EXACT_WAIVER_REQUIRED');
 return {backup:await readBackup(recipe.backupDirectory),backupDirectory:recipe.backupDirectory,backupWaiver:null};
}
export function assertFrozen({intent,currentSource,currentArtifact,publisherHashes,archiveSha256}){
 if(!same(intent.sourceHashes,currentSource)||!same(intent.files,currentArtifact)||!same(intent.publisherHashes,publisherHashes)||intent.archiveSha256!==archiveSha256||!digest(archiveSha256))fail('FROZEN_INTENT_DRIFT');return true;
}
export function assertEvidence({receipts,commit,runtimeSourceHashes,artifactSha256}){
 const required=['build','typecheck','release','browser'];
 if(!same(Object.keys(receipts??{}).sort(),[...required].sort())||!digest(artifactSha256)||!Object.keys(runtimeSourceHashes??{}).length)fail('EVIDENCE_SET');
 for(const kind of required){
  const r=receipts[kind];
  if(r?.kind!==kind||r.sourceCommit!==commit||!same(r.runtimeSourceHashes,runtimeSourceHashes)||r.artifactSha256!==artifactSha256||r.complete!==true||r.incomplete!==false||r.exitCode!==0||r.node!=='v24.21.0'||!digest(r.logSha256)||!Number.isFinite(Date.parse(r.at)))fail('EVIDENCE_BINDING_'+kind.toUpperCase());
 }
 const browser=receipts.browser,checks=['home','production','obstacles','month','product','search','sort','card-filter-count','source-details','back-forward','focus','keyboard','drawer-escape','loading','empty','error','partial','limited-role','local-vazir','palette'];
 if(browser.surface!=='OpenMausBot Browser'||!same([...browser.viewports??[]].sort((a,b)=>a-b),[360,390,1440])||checks.some(k=>browser.checks?.[k]!=='passed')||!Array.isArray(browser.screenshots)||!same([...new Set(browser.screenshots.map(p=>p.view))].sort(),['home','mobile','obstacles','production'])||browser.screenshots.some(p=>!digest(p.sha256)))fail('BROWSER_EVIDENCE');
 if(browser.viewportMethod==='same-origin-iframe'){
  if(browser.topViewport?.width!==1280||browser.topViewport?.height!==720||browser.limitations!=='Widths are actual iframe layout viewports; the top-level Browser viewport was 1280x720.'||!same([...(browser.measuredLayoutWidths??[])].sort((a,b)=>a-b),[360,390,1440]))fail('BROWSER_IFRAME_DISCLOSURE');
 }else if(browser.viewportMethod!=='top-level')fail('BROWSER_VIEWPORT_METHOD');
 return true;
}
export function assertRuntimeInputInventory({untracked,ignored}){
 if(!Array.isArray(untracked)||!Array.isArray(ignored)||untracked.length||ignored.some(n=>/\.(?:ts|tsx|mjs|js|css|sql|json|html)$/.test(n)))fail('UNFROZEN_RUNTIME_INPUT');return true;
}
