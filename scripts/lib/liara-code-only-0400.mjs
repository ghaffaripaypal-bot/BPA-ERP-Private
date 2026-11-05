import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';
import {releasePaths,snapshotStage} from './liara-release-intent.mjs';
export {smoke0310Host as smoke0400Host} from './liara-code-only-0310.mjs';
export const release0400Paths=Object.freeze([...releasePaths,'event-wire-time.mjs','report-time.mjs']);
export async function snapshot0400Stage(stage){const s=await snapshotStage(stage);for(const name of ['event-wire-time.mjs','report-time.mjs']){const stat=await fs.lstat(path.join(stage,name));if(!stat.isFile()||stat.isSymbolicLink())throw Error('RELEASE_0400_HELPER_TYPE');s.hashes[name]=createHash('sha256').update(await fs.readFile(path.join(stage,name))).digest('hex');}return s;}
export async function assert0400Frozen(stage,snapshot){if(JSON.stringify(await snapshot0400Stage(stage))!==JSON.stringify(snapshot))throw Error('RELEASE_0400_STAGE_CHANGED');}

// One owner-approved publication with exactly the reviewed BASE14 schema 0123.
export const release0400=Object.freeze({version:'0.40.0',oldVersion:'0.31.0',oldCommit:'1c5230a2ba52c2ed72cdfa8aa4d68742171b7a21',oldReceiptSha256:'5a554adc2880f1bb84dd4d10a31742f99bacc761453b774a541bf7c363eb1d0f',backupSha256:'53b7ca1a066420151c4596120e00a2fad15040786e50a778b4d204e91182f9b4'});
export function accepted0400Backup(restore,owner,now=new Date()){
 const required={sha256:release0400.backupSha256,backupKey:'full/production/daily-2026-11-04T21-00-41.879Z.bpaenc',independent:true,restored:true,tables:177,rows:50040,objects:154,bytes:30818717,integrity:'ok',foreignKeyViolations:0,freshForThisRelease:false};
 if(!restore||Object.entries(required).some(([key,value])=>restore[key]!==value)||owner?.version!==release0400.version||owner.sha256!==required.sha256||owner.acceptedExistingDailyBackup!==true||owner.freshBackupRequired!==false)throw Error('RELEASE_0400_ACCEPTED_BACKUP');
 const day=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);if(owner.timeZone!=='Asia/Tehran'||owner.acceptedDay!==day(now)||!Number.isFinite(Date.parse(restore.sourceCreatedAt))||day(new Date(restore.sourceCreatedAt))!==owner.acceptedDay)throw Error('RELEASE_0400_BACKUP_DAY');
 return {...restore,key:restore.backupKey,ownerAcceptedForRelease:release0400.version};
}
export function assert0400Release({oldVersion,oldCommit,version,approvedAncestors,schemaDelta,hostDelta,dependencyDelta,migrationsComplete}){
 if(oldVersion!==release0400.oldVersion||oldCommit!==release0400.oldCommit||version!==release0400.version||approvedAncestors!==true||migrationsComplete!==true||JSON.stringify(schemaDelta)!==JSON.stringify(['drizzle/0123_assembly_module_definitions.sql'])||JSON.stringify(hostDelta)!==JSON.stringify(['deployment/node-host/release-migrations.mjs','deployment/node-host/release-migrations/0123_assembly_module_definitions.sql'])||!Array.isArray(dependencyDelta)||dependencyDelta.length)throw Error('RELEASE_0400_NOT_SCOPED');return true;
}
// No backup execution, environment changes, historical finalizers or automatic recovery.
export async function run0400Publication({preflight,freeze,prepareSchema,dispatch,verify,receipt}){await preflight();await freeze();await prepareSchema();await dispatch();await verify();await receipt();}

// expected is built only from canonical reviewed source plus the current build.
export async function assert0400Stage({stage,expected}){
 const actual={},digest=b=>createHash('sha256').update(b).digest('hex');
 async function walk(relative=''){for(const entry of await fs.readdir(path.join(stage,relative),{withFileTypes:true})){const name=relative?relative+'/'+entry.name:entry.name,parts=name.split('/');if(/(?:ac06|migrate-legacy-purchases|purchase-legacy-migration)/i.test(name))throw Error('RELEASE_0400_AC06_OPERATOR_CONTEXT');if(entry.isSymbolicLink()||parts.some(p=>['seed','data','node_modules','app-code','.git'].includes(p.toLowerCase()))||/\.(?:sqlite(?:3)?|db|bpaenc|zip|tgz|gz|tar|pem|key)$/i.test(name)||/(?:^|\/)(?:\.env(?:\.|$)|[^/]*(?:credential|secret)[^/]*)/i.test(name))throw Error('RELEASE_0400_FORBIDDEN_CONTEXT');if(entry.isDirectory())await walk(name);else if(entry.isFile()){const bytes=await fs.readFile(path.join(stage,name));if(/\.mjs$/.test(name)&&/\b(?:applyPurchaseMigration|createPurchaseMigrationDryRun|planPurchaseLegacyMigration)\s*(?:\(|=)/.test(bytes.toString('utf8')))throw Error('RELEASE_0400_AC06_EXECUTABLE_CONTEXT');actual[name]=digest(bytes);}else throw Error('RELEASE_0400_CONTEXT_TYPE');}}
 await walk();if(JSON.stringify(Object.keys(actual).sort())!==JSON.stringify(Object.keys(expected).sort())||Object.entries(expected).some(([file,sha])=>!/^([a-f0-9]{64})$/.test(sha)||actual[file]!==sha))throw Error('RELEASE_0400_CONTEXT_BYTES');
 const config=JSON.parse(await fs.readFile(path.join(stage,'private-config.json'),'utf8'));if(JSON.stringify(Object.keys(config).sort())!==JSON.stringify(['origin','version'])||config.origin!=='https://erp.evotecmed.com'||config.version!=='0.40.0')throw Error('RELEASE_0400_CONTEXT_CONFIG');return {files:Object.keys(actual).length,sha256:digest(JSON.stringify(Object.entries(actual).sort(([a],[b])=>a.localeCompare(b))))};
}
