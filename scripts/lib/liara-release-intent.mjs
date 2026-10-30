import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {releaseMigrations} from '../../deployment/node-host/release-migrations.mjs';

export const releasePaths=Object.freeze(['server.mjs','jobs.mjs','drive-backups.mjs','routes.mjs','application-jobs.mjs','private-config.json','public/index.html','release-migrations.mjs',...releaseMigrations.map(m=>'release-migrations/'+m.file)]);
export const requiredMigrations=Object.freeze(releaseMigrations.map(m=>m.id));
export const intentDirectory='/app/data/maintenance/prepared-releases';
export const digestText=value=>createHash('sha256').update(value).digest('hex');
export function validateBackup(backup){
 if(backup?.restored!==true||!/^full\/production\/predeploy-[A-Za-z0-9.-]+\.bpaenc$/.test(backup.key||'')||!/^[a-f0-9]{64}$/.test(backup.sha256||''))throw Error('INTENT_BACKUP');
 return backup;
}

// Only exact owner-reviewed releases extend the older release family.
export function reviewedReleaseVersion(version){return /^0\.22\.\d+$/.test(version||'')||version==='0.23.1'||version==='0.24.0';}
export function validateIntent(text,id){
 if(typeof text!=='string'||Buffer.byteLength(text)>65536||!/^[a-f0-9]{64}$/.test(id)||digestText(text)!==id)throw Error('INTENT_DIGEST');
 let intent;try{intent=JSON.parse(text);}catch{throw Error('INTENT_JSON');}
 if(intent?.protocol!==1||intent.app!=='bpa-erp-copy-20261015'||!reviewedReleaseVersion(intent.version)||!/^[a-f0-9]{40}$/.test(intent.commit||''))throw Error('INTENT_IDENTITY');
 if(JSON.stringify(Object.keys(intent).sort())!==JSON.stringify(['protocol','app','version','commit','artifactHashes','backup','requiredMigrations'].sort()))throw Error('INTENT_FIELDS');
 if(!intent.artifactHashes||JSON.stringify(Object.keys(intent.artifactHashes).sort())!==JSON.stringify([...releasePaths].sort())||Object.values(intent.artifactHashes).some(v=>!/^[a-f0-9]{64}$/.test(v)))throw Error('INTENT_PATHS');
 if(JSON.stringify(intent.requiredMigrations)!==JSON.stringify(requiredMigrations))throw Error('INTENT_MIGRATIONS');
 validateBackup(intent.backup);
 return intent;
}
export function createIntent({version,commit,hashes,backup}){
 const intent={protocol:1,app:'bpa-erp-copy-20261015',version,commit,artifactHashes:Object.fromEntries(releasePaths.map(n=>[n,hashes[n]])),backup,requiredMigrations:[...requiredMigrations]};
 const text=JSON.stringify(intent),id=digestText(text);validateIntent(text,id);return {id,text,intent};
}
export async function snapshotStage(stage){
 const copied=await fs.lstat(path.join(stage,'app-code')).then(s=>{if(!s.isDirectory()||s.isSymbolicLink())throw Error('STAGE_COPY_INVALID');return true;},e=>{if(e.code==='ENOENT')return false;throw e;}),hashes={};
 for(const name of releasePaths){
  const original=path.join(stage,name);if(!(await fs.lstat(original)).isFile())throw Error('STAGE_FILE_INVALID');
  const digest=digestText(await fs.readFile(original));hashes[name]=digest;
  if(copied){const copy=path.join(stage,'app-code',name);if(!(await fs.lstat(copy)).isFile()||digestText(await fs.readFile(copy))!==digest)throw Error('STAGE_COPY_DIVERGED');}
 }
 const files={};
 const walk=async(relative='')=>{for(const entry of (await fs.readdir(path.join(stage,relative),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const name=relative?relative+'/'+entry.name:entry.name;if(entry.isSymbolicLink())throw Error('STAGE_FILE_INVALID');if(entry.isDirectory())await walk(name);else if(entry.isFile())files[name]=digestText(await fs.readFile(path.join(stage,name)));else throw Error('STAGE_FILE_INVALID');}};
 await walk();return {copied,hashes,contextDigest:digestText(JSON.stringify(files))};
}
export async function assertStageFrozen(stage,snapshot){
 if(JSON.stringify(await snapshotStage(stage))!==JSON.stringify(snapshot))throw Error('STAGE_CHANGED');
}
export async function persistIntent(directory,prepared){
 validateIntent(prepared.text,prepared.id);
 await fs.mkdir(directory,{recursive:true,mode:0o700});
 const stat=await fs.lstat(directory);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('INTENT_DIRECTORY');
 await fs.chmod(directory,0o700);
 const file=path.join(directory,prepared.id+'.json');let handle;
 try{handle=await fs.open(file,'wx',0o600);await handle.writeFile(prepared.text);await handle.sync();}
 catch(error){if(error.code!=='EEXIST')throw error;const existing=await fs.lstat(file);if(!existing.isFile()||existing.isSymbolicLink()||await fs.readFile(file,'utf8')!==prepared.text)throw Error('INTENT_CONFLICT');await fs.chmod(file,0o600);}
 finally{if(handle)await handle.close();}
 return {id:prepared.id,persisted:true};
}
export async function loadIntent(directory,id){
 if(!/^[a-f0-9]{64}$/.test(id))throw Error('INTENT_DIGEST');
 const parent=await fs.lstat(directory);if(!parent.isDirectory()||parent.isSymbolicLink()||(process.platform==='linux'&&(parent.mode&0o077)!==0))throw Error('INTENT_DIRECTORY');
 const file=path.join(directory,id+'.json'),stat=await fs.lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536||(process.platform==='linux'&&(stat.mode&0o077)!==0))throw Error('INTENT_FILE');
 const text=await fs.readFile(file,'utf8');return validateIntent(text,id);
}
export async function verifyRuntime(intent,{directory='/app',environment=process.env}={}){
 if(environment.BPA_ENVIRONMENT!=='liara-production'||environment.BPA_PRODUCTION_ENABLED!=='0')return {matched:false,reason:'maintenance-environment'};
 for(const [name,expected]of Object.entries(intent.artifactHashes)){
  let actual;try{const file=path.join(directory,name);if(!(await fs.lstat(file)).isFile())return {matched:false,reason:'invalid-file',file:name};actual=digestText(await fs.readFile(file));}
  catch(error){return {matched:false,reason:error.code==='ENOENT'?'missing-file':'file-read',file:name};}
  if(actual!==expected)return {matched:false,reason:'hash-mismatch',file:name,expected,actual};
 }
 let config;try{config=JSON.parse(await fs.readFile(path.join(directory,'private-config.json'),'utf8'));}catch{return {matched:false,reason:'version-mismatch'};}
 if(config.version!==intent.version)return {matched:false,reason:'version-mismatch'};
 return {matched:true,reason:'matched'};
}
// Raw row values stay in memory. 0231 retains its original additive policy;
// 0240 permits only the reviewed indexes and exact nullable117 ALTER. Existing
// marker rows are never exempt, and preexisting new shapes must be compatible.
export async function finalizeRelease({intent,id,database,applyMigrations,backup=intent.backup,directory='/app',receipts='/app/data/maintenance/release-receipts',environment=process.env}){
 validateBackup(backup);
 const match=await verifyRuntime(intent,{directory,environment});if(!match.matched)return match;
 const integrity=()=>{if(database.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||database.prepare('PRAGMA foreign_key_check').all().length)throw Error('SQL_INTEGRITY');};
 integrity();
 const reports=intent.version==='0.24.0',preserving=intent.version==='0.23.1'||reports,allowedMarkers=reports?['0116-audit-report-keyset','0117-monthly-plan-product']:['0114-leave-entitlement','0115-manual-attendance'];
 const oldMarkerIds=preserving?new Set(database.prepare('SELECT id FROM host_schema_updates').all().map(row=>row.id)):null;
 const newMarkers=reports?allowedMarkers.filter(id=>!oldMarkerIds.has(id)).map(id=>Buffer.from(id).toString('hex').toUpperCase()):null;
 const quote=name=>'"'+name.replaceAll('"','""')+'"',schemaError=()=>{throw Error('RELEASE_0240_SCHEMA_CHANGED');};
 const indexes={idx_audit_report_created_id:'created_at DESC,id DESC',idx_audit_report_area_created_id:'area,created_at DESC,id DESC',idx_audit_report_user_created_id:'created_by_name,created_at DESC,id DESC'};
 const productClause='product_id TEXT REFERENCES products(id) ON DELETE RESTRICT';
 const planColumns=reports?database.prepare('PRAGMA table_xinfo(production_plans)').all().map(c=>c.name):null;
 const schemaShape=complete=>{
  const normalize=sql=>sql?.replace(/\s+/g,' ').replace(/\s*([(),])\s*/g,'$1').trim().toLowerCase();
  for(const [name,columns]of Object.entries(indexes)){
   const index=database.prepare('SELECT type,tbl_name,sql FROM sqlite_schema WHERE name=?').get(name);
   if(index){if(index.type!=='index'||index.tbl_name!=='audit_events'||normalize(index.sql)!==normalize('CREATE INDEX '+name+' ON audit_events('+columns+')'))schemaError();}
   else if(complete||oldMarkerIds.has(allowedMarkers[0]))schemaError();
  }
  const columns=database.prepare('PRAGMA table_xinfo(production_plans)').all(),column=columns.find(c=>c.name==='product_id');
  if(!columns.length)schemaError();
  if(column){
   const foreign=database.prepare('PRAGMA foreign_key_list(production_plans)').all().filter(f=>f.from==='product_id');
   const sql=database.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='production_plans'").get()?.sql;
   if(column.type!=='TEXT'||column.notnull!==0||column.dflt_value!==null||column.pk!==0||column.hidden!==0||foreign.length!==1||foreign[0].seq!==0||foreign[0].table!=='products'||foreign[0].to!=='id'||foreign[0].on_delete!=='RESTRICT'||foreign[0].on_update!=='NO ACTION'||foreign[0].match!=='NONE'||!normalize(sql).endsWith(','+normalize(productClause)+')'))schemaError();
  }else if(complete||oldMarkerIds.has(allowedMarkers[1]))schemaError();
 };
 if(reports)schemaShape(false);
 const capture=()=>database.transaction(()=>{
  const schema=database.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all();
  const tables=reports?Object.create(null):{};for(const {name}of schema.filter(row=>row.type==='table')){
   const columns=reports?(name==='production_plans'?planColumns:database.prepare('SELECT * FROM '+quote(name)+' LIMIT 0').columns().map(c=>c.name)):null;
   const projection=reports?columns.map(c=>{c=quote(c);return 'CASE typeof('+c+") WHEN 'text' THEN hex("+c+') ELSE '+c+' END';}).join(','):'*';
   const statement=database.prepare('SELECT '+projection+' FROM '+quote(name)).safeIntegers(true).raw(true),idColumn=reports?columns.indexOf('id'):statement.columns().findIndex(column=>column.name==='id');
   const rows=statement.all().filter(row=>name!=='host_schema_updates'||(reports?!newMarkers.includes(row[idColumn]):!allowedMarkers.includes(row[idColumn])||oldMarkerIds.has(row[idColumn]))).map(row=>JSON.stringify(row.map(value=>typeof value==='bigint'?['integer',value.toString()]:ArrayBuffer.isView(value)?['blob',Array.from(value)]:reports&&typeof value==='number'?['real',Object.is(value,-0)?'-0':String(value)]:[typeof value,value]))).sort();
   tables[name]={count:rows.length,sha256:digestText(JSON.stringify(rows))};
  }return {schema,tables};
 })();
 const before=preserving?capture():null;
 const result=await applyMigrations(database,{environment:environment.BPA_ENVIRONMENT,productionEnabled:environment.BPA_PRODUCTION_ENABLED,backupVerified:backup.restored});
 for(const migration of intent.requiredMigrations)if(!database.prepare('SELECT 1 FROM host_schema_updates WHERE id=?').get(migration))throw Error('MIGRATION_MISSING');
 integrity();
 if(reports){schemaShape(true);if(!planColumns.includes('product_id')&&database.prepare('SELECT 1 FROM production_plans WHERE product_id IS NOT NULL LIMIT 1').get())throw Error('RELEASE_0240_ROWS_CHANGED');}
 if(preserving){const after=capture(),schema=new Map(after.schema.map(row=>[row.type+'\0'+row.name,JSON.stringify(row)]));
  const expected=row=>reports&&row.type==='table'&&row.name==='production_plans'&&!planColumns.includes('product_id')?{...row,sql:row.sql.replace(/\)\s*$/,', '+productClause+')')}:row;
  if(before.schema.some(row=>schema.get(row.type+'\0'+row.name)!==JSON.stringify(expected(row))))throw Error(reports?'RELEASE_0240_SCHEMA_CHANGED':'RELEASE_0231_SCHEMA_CHANGED');
  if(reports){const old=new Set(before.schema.map(row=>row.type+'\0'+row.name));if(after.schema.some(row=>!old.has(row.type+'\0'+row.name)&&!(row.type==='index'&&Object.hasOwn(indexes,row.name))))schemaError();}
  for(const [name,proof]of Object.entries(before.tables))if(JSON.stringify(after.tables[name])!==JSON.stringify(proof))throw Error(reports?'RELEASE_0240_ROWS_CHANGED':'RELEASE_0231_ROWS_CHANGED');
 }
 const again=await verifyRuntime(intent,{directory,environment});if(!again.matched)return again;
 await fs.mkdir(receipts,{recursive:true,mode:0o700});await fs.writeFile(path.join(receipts,intent.version+'.json'),JSON.stringify({version:intent.version,commit:intent.commit,backup,preparedBackup:intent.backup,migrations:intent.requiredMigrations,artifactHashes:intent.artifactHashes,intent:id,verified:true,at:new Date().toISOString()}),{mode:0o600});
 return {...result,...(preserving?{preservingRows:true}:{}),verified:true,intent:id,version:intent.version,commit:intent.commit,backup:backup.key};
}

// Serialized from the same helpers tested above; never imports new code from an unverified image.
function remoteLibrary(functions=[validateBackup,validateIntent,loadIntent,verifyRuntime,finalizeRelease]){
 const migrationIds="releasePaths.filter(p=>p.startsWith('release-migrations/')).map(p=>p.slice(19,-4).replaceAll('_','-'))";
 // Share the verified filename metadata on the wire. Refuse serialization if a
 // future migration breaks the current exact id/filename correspondence.
 if(JSON.stringify(releasePaths.filter(p=>p.startsWith('release-migrations/')).map(p=>p.slice(19,-4).replaceAll('_','-')))!==JSON.stringify(requiredMigrations))throw Error('SERIALIZED_MIGRATIONS');
 return `const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');const releasePaths=${JSON.stringify(releasePaths)},requiredMigrations=${migrationIds},intentDirectory=${JSON.stringify(intentDirectory)};const digestText=${digestText.toString()},reviewedReleaseVersion=${reviewedReleaseVersion.toString()};${functions.map(f=>f.toString()).join('\n')}`;
}
function privateScript(body,functions){return `(async()=>{${remoteLibrary(functions)}if(process.env.BPA_ENVIRONMENT!=='liara-production'||process.env.BPA_PRODUCTION_ENABLED!=='0')return console.log('BPA_RELEASE_RESULT '+JSON.stringify({matched:false,reason:'maintenance-environment'}));if(process.getuid()===0){process.setgroups([]);process.setgid(1000);process.setuid(1000);}${body}})().catch(()=>{console.log('BPA_RELEASE_RESULT '+JSON.stringify({matched:false,reason:'intent-or-operation-failed'}));process.exitCode=1;});`;}
// Persistence validates the same complete intent/backup contract, but never runs
// runtime verification or finalization. Omit only those unused serialized helpers
// so added migration hashes cannot overflow the unchanged authenticated budget.
export function persistIntentScript(prepared){return privateScript(`const result=await persistIntent(intentDirectory,${JSON.stringify({id:prepared.id,text:prepared.text})});console.log('BPA_RELEASE_RESULT '+JSON.stringify(result));`,[validateBackup,validateIntent,persistIntent]);}
export function verifyIntentScript(id){if(!/^[a-f0-9]{64}$/.test(id))throw Error('INTENT_DIGEST');return privateScript(`const intent=await loadIntent(intentDirectory,${JSON.stringify(id)});const result=await verifyRuntime(intent);console.log('BPA_RELEASE_RESULT '+JSON.stringify({...result,intent:${JSON.stringify(id)},version:intent.version,commit:intent.commit}));`,[validateBackup,validateIntent,loadIntent,verifyRuntime]);}
export function finalizeIntentScript(id,{resumeBackup}={}){
 if(!/^[a-f0-9]{64}$/.test(id))throw Error('INTENT_DIGEST');
 if(resumeBackup)validateBackup(resumeBackup);
 return privateScript(`const id=${JSON.stringify(id)},intent=await loadIntent(intentDirectory,id),match=await verifyRuntime(intent);if(!match.matched)return console.log('BPA_RELEASE_RESULT '+JSON.stringify(match));
 const {SqliteBinding}=await import('/app/sqlite.mjs'),{applyPublisherReleaseMigrations}=await import('/app/release-migrations.mjs'),db=new SqliteBinding('/app/data/runtime/erp.sqlite');
 try{const result=await finalizeRelease({intent,id,database:db.database,applyMigrations:applyPublisherReleaseMigrations${resumeBackup?',backup:'+JSON.stringify(resumeBackup):''}});console.log('BPA_RELEASE_RESULT '+JSON.stringify(result));}finally{db.close();}`);
}
