import test from 'node:test';import assert from 'node:assert/strict';
import {assertSafePublication,assertMaintenancePublisherAllowed} from '../scripts/lib/liara-publication-safety.mjs';
test('online publication fails before maintenance for unavailable rolling strategy or missing quota evidence',()=>{
 const good={project:{status:'ACTIVE',scale:1,zeroDowntime:true},maxDaily:20,releases:[{createdAt:'2026-10-28T00:01:00Z'}],now:new Date('2026-10-28T01:00:00Z'),publicationMode:'online'};
 assert.equal(assertSafePublication(good).safe,true);assert.throws(()=>assertSafePublication({...good,project:{...good.project,zeroDowntime:false}}),/ONLINE_PUBLICATION_UNAVAILABLE/);assert.throws(()=>assertSafePublication({...good,maxDaily:undefined}),/QUOTA_UNKNOWN/);assert.throws(()=>assertSafePublication({...good,releases:Array.from({length:20},()=>good.releases[0])}),/QUOTA_EXHAUSTED/);assert.throws(()=>assertSafePublication({...good,publicationMode:'maintenance'}),/MAINTENANCE_NOT_AUTHORIZED/);
});

test('owner online-only policy blocks old publisher before remote mutations',()=>{assert.throws(()=>assertMaintenancePublisherAllowed({publicationPolicy:'online-only'}),/ONLINE_ONLY_PUBLICATION_REQUIRED/);});

test('actual maintenance publisher exits on online-only policy before opening any remote session',async()=>{
 const{spawnSync}=await import('node:child_process');const program="import fs from 'node:fs/promises';const read=fs.readFile;fs.readFile=async function(file,...args){const text=await read.call(this,file,...args);if(String(file).replaceAll('\\\\','/').endsWith('/deployment/active-platform.json'))return JSON.stringify({...JSON.parse(text),publicationPolicy:'online-only'});return text;};await import('./scripts/publish-liara-release.mjs');";const result=spawnSync(process.execPath,['--input-type=module','--eval',program],{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,LIARA_API_TOKEN:''}});assert.notEqual(result.status,0);assert.match(result.stderr,/ONLINE_ONLY_PUBLICATION_REQUIRED/);assert.doesNotMatch(result.stdout,/maintenanceRequested|preparedIntent|exec/);
});
