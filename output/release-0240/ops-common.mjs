import fs from 'node:fs/promises';import path from 'node:path';import {createHash}from'node:crypto';import{createRequire}from'node:module';import{fileURLToPath,pathToFileURL}from'node:url';
import assert from'node:assert/strict';
import {captureSqlite,objectDigest,logicalObjectDigest,projectionFrom,assertOldCellsPreserved}from'./preservation.mjs';
import{createIntent,finalizeRelease,releasePaths}from'../../scripts/lib/liara-release-intent.mjs';
export const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../..'),read=async file=>JSON.parse(await fs.readFile(path.resolve(here,file),'utf8')),write=async(file,value)=>fs.writeFile(path.resolve(here,file),JSON.stringify(value,null,2),{mode:0o600}),sha=b=>createHash('sha256').update(b).digest('hex');
export async function treeHashes(directory){const hashes={};async function walk(rel=''){for(const e of(await fs.readdir(path.join(directory,rel),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const n=rel?rel+'/'+e.name:e.name;assert.equal(e.isSymbolicLink(),false);if(e.isDirectory())await walk(n);else{assert.equal(e.isFile(),true);hashes[n]=sha(await fs.readFile(path.join(directory,n)));}}}await walk();return hashes;}
export function probeScript({version,enabled,projection=null,receiptSha256=null}){
 assert.ok(['0.23.1','0.24.0'].includes(version));assert.ok(['0','1'].includes(enabled));
 return `(async()=>{const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),assert=require('node:assert/strict');
 const captureSqlite=${captureSqlite.toString()},objectDigest=${objectDigest.toString()},logicalObjectDigest=${logicalObjectDigest.toString()},expected=${JSON.stringify({version,enabled,projection,receiptSha256})};
 assert.equal(process.env.BPA_ENVIRONMENT,'liara-production');assert.equal(process.env.BPA_PRODUCTION_ENABLED,expected.enabled);
 const config=JSON.parse(await fs.readFile('/app/private-config.json','utf8'));assert.equal(config.version,expected.version);
 if(expected.receiptSha256)assert.equal(createHash('sha256').update(await fs.readFile('/app/data/maintenance/release-receipts/0.23.1.json')).digest('hex'),expected.receiptSha256);
 const before=await objectDigest('/app/data/runtime/objects'),logicalBefore=await logicalObjectDigest('/app/data/runtime/objects'),{default:Database}=await import('better-sqlite3'),db=new Database('/app/data/runtime/erp.sqlite',{readonly:true,fileMustExist:true});let result;
 try{db.pragma('query_only=ON');result=db.transaction(()=>({full:captureSqlite(db,{excludedMarkers:expected.projection?.excludedMarkers||[]}),projected:expected.projection?captureSqlite(db,expected.projection):null}))();}finally{db.close();}
 const logicalObjects=await logicalObjectDigest('/app/data/runtime/objects'),objects=await objectDigest('/app/data/runtime/objects');assert.deepEqual(objects,before);assert.deepEqual(logicalObjects,logicalBefore);console.log('BPA_RELEASE_RESULT '+JSON.stringify({verified:true,version:config.version,enabled:expected.enabled,...result,objects,logicalObjects}));})()`;
}
export async function prepareExpected({backup,intentBackup=backup,stage,descriptor}){
 assert.equal(backup.independentRestore,true);assert.equal(sha(await fs.readFile(backup.archive)),backup.sha256);
 assert.ok(backup.restoredFiles&&Object.keys(backup.restoredFiles).length>0);assert.deepEqual(await treeHashes(backup.restoredDirectory),backup.restoredFiles,'Independent restored output changed');
 const require=createRequire(path.join(root,'deployment/node-host/package.json')),Database=require('better-sqlite3');
 const source=path.join(backup.restoredDirectory,'erp.sqlite'),file=path.join(here,'expected-'+Date.now()+'.sqlite');await fs.copyFile(source,file);
 const sourceHash=sha(await fs.readFile(source)),db=new Database(file,{fileMustExist:true});let baseline,expected,projection;
 assert.equal(intentBackup.key,backup.key);assert.equal(intentBackup.sha256,backup.sha256);
 const hashes=Object.fromEntries(await Promise.all(releasePaths.map(async n=>[n,sha(await fs.readFile(path.join(stage,n)))]))),prepared=createIntent({version:descriptor.version,commit:descriptor.commit,hashes,backup:intentBackup});
 try{
  baseline=db.transaction(()=>captureSqlite(db))();projection=projectionFrom(baseline);
  const {applyPublisherReleaseMigrations}=await import(pathToFileURL(path.join(stage,'release-migrations.mjs')));
  const result=await finalizeRelease({intent:prepared.intent,id:prepared.id,database:db,applyMigrations:applyPublisherReleaseMigrations,directory:stage,receipts:path.join(here,'expected-receipts'),environment:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'}});assert.equal(result.verified,true);
  assertOldCellsPreserved(baseline,captureSqlite(db,projection),{requiredMarkers:['0116-audit-report-keyset','0117-monthly-plan-product']});
  expected=captureSqlite(db,{excludedMarkers:projection.excludedMarkers});
 }finally{db.close();}
 assert.equal(sha(await fs.readFile(source)),sourceHash);
 assert.deepEqual(await treeHashes(backup.restoredDirectory),backup.restoredFiles);
 const compactProjection={columnsByTable:{production_plans:baseline.tables.production_plans.columns},excludedMarkers:projection.excludedMarkers};
 return {baseline,expected,projection:compactProjection,backupLogicalObjects:await logicalObjectDigest(path.join(backup.restoredDirectory,'objects')),prepared};
}
