import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';
// One owner-approved publication with exactly the reviewed BASE14 schema 0122.
export const release0280=Object.freeze({version:'0.28.0',oldVersion:'0.27.0',oldCommit:'7c2a9ab5c038733a57e147ff2f898a5b30a0f77d',oldReceiptSha256:'f1003a8cf871b8d3132ba1ddb9c632ef9bd9c8064cfe5c5d4efed5cafd76fabd',backupSha256:'0b5e6c4df01ac15dbbc7684969337ef9cb2f010c424a093e0518749af1717153'});
export function accepted0280Backup(restore,owner,now=new Date()){
 const required={sha256:release0280.backupSha256,backupKey:'full/production/daily-2026-11-03T21-00-48.850Z.bpaenc',independent:true,restored:true,tables:176,rows:47839,objects:154,bytes:30113539,integrity:'ok',foreignKeyViolations:0,freshForThisRelease:false};
 if(!restore||Object.entries(required).some(([key,value])=>restore[key]!==value)||owner?.version!==release0280.version||owner.sha256!==required.sha256||owner.acceptedExistingDailyBackup!==true||owner.freshBackupRequired!==false)throw Error('RELEASE_0280_ACCEPTED_BACKUP');
 const day=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);if(owner.timeZone!=='Asia/Tehran'||owner.acceptedDay!==day(now)||!Number.isFinite(Date.parse(restore.sourceCreatedAt))||day(new Date(restore.sourceCreatedAt))!==owner.acceptedDay)throw Error('RELEASE_0280_BACKUP_DAY');
 return {...restore,key:restore.backupKey,ownerAcceptedForRelease:release0280.version};
}
export function assert0280Release({oldVersion,oldCommit,version,approvedAncestors,schemaDelta,hostDelta,dependencyDelta,migrationsComplete}){
 if(oldVersion!==release0280.oldVersion||oldCommit!==release0280.oldCommit||version!==release0280.version||approvedAncestors!==true||migrationsComplete!==true||JSON.stringify(schemaDelta)!==JSON.stringify(['drizzle/0122_access_operations.sql'])||JSON.stringify(hostDelta)!==JSON.stringify(['deployment/node-host/release-migrations.mjs','deployment/node-host/release-migrations/0122_access_operations.sql'])||!Array.isArray(dependencyDelta)||dependencyDelta.length)throw Error('RELEASE_0280_NOT_SCOPED');return true;
}
// No backup execution, environment changes, historical finalizers or automatic recovery.
export async function run0280Publication({preflight,freeze,prepareSchema,dispatch,verify,receipt}){await preflight();await freeze();await prepareSchema();await dispatch();await verify();await receipt();}

// expected is built only from canonical reviewed source plus the current build.
export async function assert0280Stage({stage,expected}){
 const actual={},digest=b=>createHash('sha256').update(b).digest('hex');
 async function walk(relative=''){for(const entry of await fs.readdir(path.join(stage,relative),{withFileTypes:true})){const name=relative?relative+'/'+entry.name:entry.name,parts=name.split('/');if(/(?:ac06|migrate-legacy-purchases|purchase-legacy-migration)/i.test(name))throw Error('RELEASE_0280_AC06_OPERATOR_CONTEXT');if(entry.isSymbolicLink()||parts.some(p=>['seed','data','node_modules','app-code','.git'].includes(p.toLowerCase()))||/\.(?:sqlite(?:3)?|db|bpaenc|zip|tgz|gz|tar|pem|key)$/i.test(name)||/(?:^|\/)(?:\.env(?:\.|$)|[^/]*(?:credential|secret)[^/]*)/i.test(name))throw Error('RELEASE_0280_FORBIDDEN_CONTEXT');if(entry.isDirectory())await walk(name);else if(entry.isFile()){const bytes=await fs.readFile(path.join(stage,name));if(/\.mjs$/.test(name)&&/\b(?:applyPurchaseMigration|createPurchaseMigrationDryRun|planPurchaseLegacyMigration)\s*(?:\(|=)/.test(bytes.toString('utf8')))throw Error('RELEASE_0280_AC06_EXECUTABLE_CONTEXT');actual[name]=digest(bytes);}else throw Error('RELEASE_0280_CONTEXT_TYPE');}}
 await walk();if(JSON.stringify(Object.keys(actual).sort())!==JSON.stringify(Object.keys(expected).sort())||Object.entries(expected).some(([file,sha])=>!/^([a-f0-9]{64})$/.test(sha)||actual[file]!==sha))throw Error('RELEASE_0280_CONTEXT_BYTES');
 const config=JSON.parse(await fs.readFile(path.join(stage,'private-config.json'),'utf8'));if(JSON.stringify(Object.keys(config).sort())!==JSON.stringify(['origin','version'])||config.origin!=='https://erp.evotecmed.com'||config.version!=='0.28.0')throw Error('RELEASE_0280_CONTEXT_CONFIG');return {files:Object.keys(actual).length,sha256:digest(JSON.stringify(Object.entries(actual).sort(([a],[b])=>a.localeCompare(b))))};
}
