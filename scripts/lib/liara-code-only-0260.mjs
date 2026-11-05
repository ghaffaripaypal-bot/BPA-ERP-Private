import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';
// One owner-approved code-only publication. Historical publishers remain unchanged.
export const release0260=Object.freeze({version:'0.26.0',oldVersion:'0.25.2',oldCommit:'33c3d3654bc7085e20c03189da8e1f71e0612b66',oldReceiptSha256:'70f7f790dfefa3073aacd5825fff4749c5abb13d833c4c414ca48b026ee97da2',backupSha256:'910d4f0245ad6d6c7daa8d6459da3434e9d90d607170635f8cc0bcadb695598b'});
export function accepted0260Backup(restore,owner,now=new Date()){
 const required={sha256:release0260.backupSha256,backupKey:'full/production/daily-2026-11-02T21-00-23.907Z.bpaenc',independent:true,restored:true,tables:176,rows:45110,objects:153,bytes:28738246,integrity:'ok',foreignKeyViolations:0,freshForThisRelease:false};
 if(!restore||Object.entries(required).some(([key,value])=>restore[key]!==value)||owner?.version!==release0260.version||owner.sha256!==required.sha256||owner.acceptedExistingDailyBackup!==true||owner.freshBackupRequired!==false)throw Error('RELEASE_0260_ACCEPTED_BACKUP');
 const day=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);if(owner.timeZone!=='Asia/Tehran'||owner.acceptedDay!==day(now)||!Number.isFinite(Date.parse(restore.sourceCreatedAt))||day(new Date(restore.sourceCreatedAt))!==owner.acceptedDay)throw Error('RELEASE_0260_BACKUP_DAY');
 return {...restore,key:restore.backupKey,ownerAcceptedForRelease:release0260.version};
}
export function assert0260CodeOnly({oldVersion,oldCommit,version,approvedAncestors,schemaDelta,hostDelta,dependencyDelta,migrationsComplete}){
 if(oldVersion!==release0260.oldVersion||oldCommit!==release0260.oldCommit||version!==release0260.version||approvedAncestors!==true||migrationsComplete!==true||[schemaDelta,hostDelta,dependencyDelta].some(delta=>!Array.isArray(delta)||delta.length))throw Error('RELEASE_0260_NOT_CODE_ONLY');return true;
}
// No backup execution, maintenance mutation, SQL finalization or automatic recovery.
export async function run0260Publication({preflight,freeze,dispatch,verify,receipt}){await preflight();await freeze();await dispatch();await verify();await receipt();}

// expected is built only from canonical reviewed source plus the current build.
export async function assert0260Stage({stage,expected}){
 const actual={},digest=b=>createHash('sha256').update(b).digest('hex');
 async function walk(relative=''){for(const entry of await fs.readdir(path.join(stage,relative),{withFileTypes:true})){const name=relative?relative+'/'+entry.name:entry.name,parts=name.split('/');if(entry.isSymbolicLink()||parts.some(p=>['seed','data','node_modules','app-code','.git'].includes(p.toLowerCase()))||/\.(?:sqlite(?:3)?|db|bpaenc|zip|tgz|gz|tar|pem|key)$/i.test(name)||/(?:^|\/)(?:\.env(?:\.|$)|[^/]*(?:credential|secret)[^/]*)/i.test(name))throw Error('RELEASE_0260_FORBIDDEN_CONTEXT');if(entry.isDirectory())await walk(name);else if(entry.isFile())actual[name]=digest(await fs.readFile(path.join(stage,name)));else throw Error('RELEASE_0260_CONTEXT_TYPE');}}
 await walk();if(JSON.stringify(Object.keys(actual).sort())!==JSON.stringify(Object.keys(expected).sort())||Object.entries(expected).some(([file,sha])=>!/^([a-f0-9]{64})$/.test(sha)||actual[file]!==sha))throw Error('RELEASE_0260_CONTEXT_BYTES');
 const config=JSON.parse(await fs.readFile(path.join(stage,'private-config.json'),'utf8'));if(JSON.stringify(Object.keys(config).sort())!==JSON.stringify(['origin','version'])||config.origin!=='https://erp.evotecmed.com'||config.version!=='0.26.0')throw Error('RELEASE_0260_CONTEXT_CONFIG');return {files:Object.keys(actual).length,sha256:digest(JSON.stringify(Object.entries(actual).sort(([a],[b])=>a.localeCompare(b))))};
}
