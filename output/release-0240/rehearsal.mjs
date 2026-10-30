// Disposable local rehearsal only. No production credentials or network targets.
import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath,pathToFileURL}from'node:url';import {createRequire}from'node:module';import{spawn}from'node:child_process';import assert from'node:assert/strict';
import {captureSqlite,assertPreserved,assertOldCellsPreserved,projectionFrom,objectDigest}from'./preservation.mjs';
import {finalizeRelease,createIntent,releasePaths}from'../../scripts/lib/liara-release-intent.mjs';
import{randomBytes,createHash,createHmac}from'node:crypto';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../..'),read=async f=>JSON.parse(await fs.readFile(f,'utf8'));
const require=createRequire(path.join(root,'deployment/node-host/package.json')),Database=require('better-sqlite3');
const old=await read(path.join(here,'rollback-frozen.json')),descriptor=await read(path.join(here,'rehearsal-descriptor.json'));
const backup=await read('C:/Users/milad/.codex/worktrees/finance-fin02-fin15/BPA ERP/output/release-0231/backup-verified.json');
assert.equal(backup.independentRestore,true);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex'),sourceDatabase=path.join(backup.restoredDirectory,'erp.sqlite'),sourceDatabaseSha256=digest(await fs.readFile(sourceDatabase));assert.equal(digest(await fs.readFile(backup.archive)),backup.sha256);
const work=path.join(here,'rehearsal-'+Date.now());await fs.mkdir(path.join(work,'data/runtime'),{recursive:true,mode:0o700});
const gateSecret=randomBytes(32).toString('hex'),gateHash=createHash('sha256').update(randomBytes(32)).digest('hex');
await fs.copyFile(path.join(backup.restoredDirectory,'erp.sqlite'),path.join(work,'data/runtime/erp.sqlite'));
await fs.cp(path.join(backup.restoredDirectory,'objects'),path.join(work,'data/runtime/objects'),{recursive:true,errorOnExist:true});
await fs.writeFile(path.join(work,'data/runtime/initialized'),'liara-copy\n');
for(const [label,source]of[['old',path.join(old.target,'app-code')],['candidate',path.join(root,'output/liara-migration',descriptor.stage)]]){
 await fs.cp(source,path.join(work,label),{recursive:true,errorOnExist:true});
 const configPath=path.join(work,label,'private-config.json'),config=await read(configPath);await fs.writeFile(configPath,JSON.stringify({...config,gateSecret,gateHash}),{mode:0o600});
 await fs.symlink(path.join(root,'deployment/node-host/node_modules'),path.join(work,label,'node_modules'),'junction');
}
const dbPath=path.join(work,'data/runtime/erp.sqlite'),port=43124,results=[];
// This historical backup predates 0.23.1 publication: reproduce its reviewed
// 0114/0115 publisher step on this disposable copy before establishing baseline.
const initialDb=new Database(dbPath);try{const {applyPublisherReleaseMigrations}=await import(pathToFileURL(path.join(work,'old/release-migrations.mjs')));await applyPublisherReleaseMigrations(initialDb,{environment:'liara-production',productionEnabled:'0',backupVerified:true});}finally{initialDb.close();}
async function boot(label,options={}){
 const log=await fs.open(path.join(work,label+'-'+results.length+'.log'),'w');let child;
 try{
  child=spawn(process.execPath,[path.join(work,label,'server.mjs')],{cwd:root,windowsHide:true,stdio:['ignore',log.fd,log.fd],env:{...process.env,BPA_ENVIRONMENT:'liara-copy',BPA_PRODUCTION_ENABLED:'0',BPA_DATA_DIR:path.join(work,'data'),PUBLIC_ORIGIN:'http://127.0.0.1:'+port,PORT:String(port)}});
  const exit=new Promise(resolve=>child.once('exit',resolve));let ready=false;
  for(let i=0;i<150;i++){if(child.exitCode!==null)break;const content=await fs.readFile(path.join(work,label+'-'+results.length+'.log'),'utf8');if(content.includes('HOST_READY')){ready=true;break;}await new Promise(r=>setTimeout(r,200));}
  assert.equal(ready,true,'Local host startup failed: '+label);
  const value=(Date.now()+60000)+'.local-rehearsal',signature=createHmac('sha256',gateSecret).update(value).digest('base64url');
  const response=await fetch('http://127.0.0.1:'+port+'/api/auth/me',{headers:{cookie:'bpa_migration='+value+'.'+signature},signal:AbortSignal.timeout(10000)});assert.equal(response.status,401);
  child.kill('SIGTERM');await exit;
  const db=new Database(dbPath,{readonly:true,fileMustExist:true});try{const snapshot=db.transaction(()=>captureSqlite(db,options))();results.push({label,status:401,snapshot,objects:await objectDigest(path.join(work,'data/runtime/objects'))});return snapshot;}finally{db.close();}
 }finally{if(child&&child.exitCode===null)child.kill('SIGTERM');await log.close();}
}
const baseline=await boot('old'),expectedPath=path.join(work,'expected.sqlite');await fs.copyFile(dbPath,expectedPath);
const projection=projectionFrom(baseline),fullOptions={excludedMarkers:projection.excludedMarkers},requiredMarkers=['0116-audit-report-keyset','0117-monthly-plan-product'];
const expectedDb=new Database(expectedPath);let expected;
try{const {applyPublisherReleaseMigrations}=await import(pathToFileURL(path.join(work,'candidate/release-migrations.mjs'))),hashes=Object.fromEntries(await Promise.all(releasePaths.map(async name=>[name,createHash('sha256').update(await fs.readFile(path.join(work,'candidate',name))).digest('hex')]))),prepared=createIntent({version:descriptor.version,commit:descriptor.commit,hashes,backup});
await finalizeRelease({intent:prepared.intent,id:prepared.id,database:expectedDb,applyMigrations:applyPublisherReleaseMigrations,directory:path.join(work,'candidate'),receipts:path.join(work,'expected-receipts'),environment:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'}});
assertOldCellsPreserved(baseline,captureSqlite(expectedDb,projection),{requiredMarkers});expected=captureSqlite(expectedDb,fullOptions);}finally{expectedDb.close();}
const candidate=await boot('candidate',fullOptions);await fs.writeFile(path.join(work,'snapshot-diagnostic.json'),JSON.stringify({expected,candidate},null,2));
console.log(JSON.stringify({schemaEqual:expected.schemaSha256===candidate.schemaSha256,changedTables:Object.keys({...expected.tables,...candidate.tables}).filter(t=>JSON.stringify(expected.tables[t])!==JSON.stringify(candidate.tables[t])),expectedIntegrity:expected.integrity,actualIntegrity:candidate.integrity,expectedForeignKeys:expected.foreignKeys,actualForeignKeys:candidate.foreignKeys}));assertPreserved(expected,candidate);
const candidateDb=new Database(dbPath,{readonly:true});try{assertOldCellsPreserved(baseline,candidateDb.transaction(()=>captureSqlite(candidateDb,projection))(),{requiredMarkers});}finally{candidateDb.close();}
const rollback=await boot('old',fullOptions);assertPreserved(candidate,rollback);assert.deepEqual(results[0].objects,results[1].objects);assert.deepEqual(results[1].objects,results[2].objects);
assert.equal(digest(await fs.readFile(sourceDatabase)),sourceDatabaseSha256);assert.equal(digest(await fs.readFile(backup.archive)),backup.sha256);
const proof={at:new Date().toISOString(),localOnly:true,sourceBackupUntouched:true,sourceDatabaseSha256,sourceBackupSha256:backup.sha256,objectsPreserved:true,objectCount:results[0].objects.count,oldVersion:old.version,candidateVersion:descriptor.version,candidateCommit:descriptor.commit,baselineTables:Object.keys(baseline.tables).length,candidateTables:Object.keys(candidate.tables).length,startupMatchesExpected:true,rollbackPreservesAllCells:true,oldCodeAcceptsAddedSchema:true,integrity:rollback.integrity,foreignKeys:rollback.foreignKeys,work};
await fs.writeFile(path.join(here,'rehearsal-proof.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
