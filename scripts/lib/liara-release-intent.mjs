import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {releaseMigrations} from '../../deployment/node-host/release-migrations.mjs';
import {validateApiV1Backup} from './liara-api-v1-release.mjs';

export const releasePaths=Object.freeze(['server.mjs','jobs.mjs','drive-backups.mjs','routes.mjs','application-jobs.mjs','private-config.json','public/index.html','release-migrations.mjs',...releaseMigrations.map(m=>'release-migrations/'+m.file),'release-0250-finalizer.mjs','files.mjs','http.mjs','release-0251-finalizer.mjs']);
export const requiredMigrations=Object.freeze(releaseMigrations.map(m=>m.id));
// Accepted historical intents never inherit migrations from a newer registry.
const historical0240=Object.freeze(['0086-bom-revision-locks','0087-cleanroom-vahedi-custody','0088-assembly-opening','0089-component-processing','0090-assembly-flow','0091-production-supply','0092-injection-supply','0093-injection-draft-access','0094-sterile-case-documents','0095-ready-product-packaging','0096-ready-product-bom-products','0097-production-record-modes','0098-optional-production-consumption','0099-full-backup-runs','0100-finance-transaction-cancellations','0101-purchase-shortage-sources','0102-purchase-receipts','0103-qc-informational-processing','0104-bom-display-labels','0105-physical-packaging-stages','0106-purchase-cleanroom-custody','0107-password-policy-rollout','0108-purchase-stage-reminders','0109-session-management','0110-finance-counterparties','0111-bank-reconciliation','0112-purchase-shortage-coverage','0113-handle-box-master','0114-leave-entitlement','0115-manual-attendance','0116-audit-report-keyset','0117-monthly-plan-product']);
const historical0250=Object.freeze([...historical0240,'0118-bom-revision-source-columns','0119-bom-pdf-replacement','0120-injection-output-stock']);
function intentContract(version){
 if(version==='0.25.0')return {migrations:[...historical0250],paths:['server.mjs','jobs.mjs','drive-backups.mjs','routes.mjs','application-jobs.mjs','private-config.json','public/index.html','release-migrations.mjs',...historical0250.map(id=>'release-migrations/'+id.replaceAll('-','_')+'.sql'),'release-0250-finalizer.mjs']};
 if(!['0.24.0','0.23.1'].includes(version))return {paths:releasePaths,migrations:requiredMigrations};
 const migrations=version==='0.24.0'?[...historical0240]:historical0240.slice(0,-2);
 return {migrations,paths:['server.mjs','jobs.mjs','drive-backups.mjs','routes.mjs','application-jobs.mjs','private-config.json','public/index.html','release-migrations.mjs',...migrations.map(id=>'release-migrations/'+id.replaceAll('-','_')+'.sql')]};
}
export const intentDirectory='/app/data/maintenance/prepared-releases';
export const digestText=value=>createHash('sha256').update(value).digest('hex');
export function validateBackup(backup){
 if(backup?.restored!==true||!/^full\/production\/predeploy-[A-Za-z0-9.-]+\.bpaenc$/.test(backup.key||'')||!/^[a-f0-9]{64}$/.test(backup.sha256||''))throw Error('INTENT_BACKUP');
 return backup;
}

// Only exact owner-reviewed releases extend the older release family.
export function reviewedReleaseVersion(version){return /^0\.22\.\d+$/.test(version||'')||version==='0.23.1'||version==='0.24.0'||version==='0.25.0'||version==='0.25.1';}
export function validateIntent(text,id){
 if(typeof text!=='string'||Buffer.byteLength(text)>65536||!/^[a-f0-9]{64}$/.test(id)||digestText(text)!==id)throw Error('INTENT_DIGEST');
 let intent;try{intent=JSON.parse(text);}catch{throw Error('INTENT_JSON');}
 if(intent?.protocol!==1||intent.app!=='bpa-erp-copy-20261015'||!reviewedReleaseVersion(intent.version)||!/^[a-f0-9]{40}$/.test(intent.commit||''))throw Error('INTENT_IDENTITY');
 if(JSON.stringify(Object.keys(intent).sort())!==JSON.stringify(['protocol','app','version','commit','artifactHashes','backup','requiredMigrations'].sort()))throw Error('INTENT_FIELDS');
 const contract=intentContract(intent.version);
 if(!intent.artifactHashes||JSON.stringify(Object.keys(intent.artifactHashes).sort())!==JSON.stringify([...contract.paths].sort())||Object.values(intent.artifactHashes).some(v=>!/^[a-f0-9]{64}$/.test(v)))throw Error('INTENT_PATHS');
 if(JSON.stringify(intent.requiredMigrations)!==JSON.stringify(contract.migrations))throw Error('INTENT_MIGRATIONS');
 if(intent.version==='0.25.1')validateApiV1Backup(intent.backup);else validateBackup(intent.backup);
 return intent;
}
export function createIntent({version,commit,hashes,backup}){
 const contract=intentContract(version),intent={protocol:1,app:'bpa-erp-copy-20261015',version,commit,artifactHashes:Object.fromEntries(contract.paths.map(n=>[n,hashes[n]])),backup,requiredMigrations:[...contract.migrations]};
 const text=JSON.stringify(intent),id=digestText(text);validateIntent(text,id);return {id,text,intent};
}
export async function snapshotStage(stage){
 const copied=await fs.lstat(path.join(stage,'app-code')).then(s=>{if(!s.isDirectory()||s.isSymbolicLink())throw Error('STAGE_COPY_INVALID');return true;},e=>{if(e.code==='ENOENT')return false;throw e;}),hashes={};
 const version=JSON.parse(await fs.readFile(path.join(stage,'private-config.json'),'utf8')).version;
 for(const name of intentContract(version).paths){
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
// The reference uses only these reviewed transformation bytes, not the candidate
// registry or candidate callback. Every other cell and schema object is compared.
function clone025Production(database){
 if(typeof database.serialize!=='function'||typeof database.transaction!=='function')throw Error('RELEASE_0250_DATABASE');
 const bytes=database.serialize();
 if(!Buffer.isBuffer(bytes)||bytes.length<100||bytes.subarray(0,16).toString('ascii')!=='SQLite format 3\0'||![1,2].includes(bytes[18])||![1,2].includes(bytes[19]))throw Error('RELEASE_0250_DATABASE');
 // sqlite.org/c3ref/deserialize.html: WAL snapshots must use rollback-format
 // header flags for deserialization. Only this detached in-memory buffer is
 // changed; the original file/connection retains WAL without a checkpoint.
 bytes[18]=1;bytes[19]=1;const copy=new database.constructor(bytes);
 try{if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||copy.prepare('PRAGMA foreign_key_check').all().length)throw Error('RELEASE_0250_DATABASE');return copy;}catch(error){copy.close();throw error;}
}
function clone025Database(database,schema,columns,quote){
 if(typeof database.serialize==='function'&&typeof database.transaction==='function')return clone025Production(database);
 const copy=new database.constructor(':memory:'),objects=schema(database);copy.exec('PRAGMA foreign_keys=OFF');
 for(const o of objects.filter(o=>o.type==='table'&&!o.name.startsWith('sqlite_')))copy.exec(o.sql);
 for(const {name}of objects.filter(o=>o.type==='table')){
  const cols=columns(database,name).filter(c=>c.hidden===0),projection=cols.map(c=>{const q=quote(c.name);return `CASE typeof(${q}) WHEN 'text' THEN 'CAST(X'''||hex(${q})||''' AS TEXT)' WHEN 'blob' THEN 'X'''||hex(${q})||'''' WHEN 'integer' THEN cast(${q} AS TEXT) WHEN 'real' THEN CASE WHEN ${q}>1.7976931348623157e308 THEN '9e999' WHEN ${q} < -1.7976931348623157e308 THEN '-9e999' ELSE printf('%!.17g',${q}) END ELSE 'NULL' END`;});
  if(name==='sqlite_sequence')copy.exec('DELETE FROM sqlite_sequence');
  for(const r of database.prepare('SELECT '+projection.join("||','||")+' AS cells FROM '+quote(name)).all())copy.exec('INSERT INTO '+quote(name)+'('+cols.map(c=>quote(c.name)).join(',')+') VALUES('+r.cells+')');
 }
 for(const o of objects.filter(o=>o.type!=='table'&&o.sql))copy.exec(o.sql);
 copy.exec('PRAGMA foreign_keys=ON');return copy;
}
async function preserve0250({intent,id,receipts,database,applyMigrations,directory,environment,backup}){
 const reviewed=[
  ['0118-bom-revision-source-columns','0118_bom_revision_source_columns.sql','bbbe1127ccdfdcb0248a9f7a6d8990ddb1a798d42854f501400affa554953559'],
  ['0119-bom-pdf-replacement','0119_bom_pdf_replacement.sql','45aa48643e653e276026762db5f8c84cf1d65092f00fd3a921874a6aa9de251e'],
  ['0120-injection-output-stock','0120_injection_output_stock.sql','93f746ac97724c6368809ccdbbde6ebc4a0b2ce974f43f4729a2a141bedb9eae'],
 ];
 const fail=kind=>{throw Error('RELEASE_0250_'+kind);},quote=s=>'"'+s.replaceAll('"','""')+'"';
 if(JSON.stringify(intent.requiredMigrations.slice(-3))!==JSON.stringify(reviewed.map(r=>r[0])))fail('MIGRATIONS');
 const sources=[];for(const [,file,sha]of reviewed){const bytes=await fs.readFile(path.join(directory,'release-migrations',file));if(digestText(bytes)!==sha)fail('SOURCE');sources.push(bytes.toString('utf8'));}
 const forbidden=[['bom_pdf_replacement_runs','bom_pdf_retired_revisions','bom_pdf_retired_no_reactivation','bom_pdf_retired_no_delete'],['injection_output_receipts','injection_output_handoffs','injection_output_receipt_identity','injection_output_receipt_no_delete','injection_output_handoff_no_update','injection_output_handoff_no_delete']];
 const schema=db=>db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all();
 const columns=(db,name)=>db.prepare('PRAGMA table_xinfo('+quote(name)+')').all();
 const postconditions=db=>{
  if(!db.prepare("SELECT 1 FROM bom_pdf_replacement_runs WHERE id='owner-pdf-20261031' AND status='complete'").get())fail('PRODUCT_BASIS');
  if(!db.prepare(`SELECT 1 FROM warehouses i JOIN warehouses c ON c.code='WH-CLEAN' JOIN factory_users u ON u.id=c.keeper_user_id
   WHERE i.code='WH-INJECTION' AND i.is_active=1 AND c.is_active=1 AND i.keeper_user_id=c.keeper_user_id AND u.id='usr-vahedi' AND u.is_active=1
   AND NOT EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=i.id AND a.user_id='usr-arefnia' AND (a.can_view<>1 OR a.can_record<>0 OR a.can_edit<>0 OR a.can_approve<>0))
   AND (NOT EXISTS(SELECT 1 FROM factory_users WHERE id='usr-arefnia' AND is_active=1) OR (
    EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=i.id AND a.user_id='usr-arefnia' AND a.can_view=1)
    AND EXISTS(SELECT 1 FROM user_permission_overrides o WHERE o.user_id='usr-arefnia' AND o.view_id='warehouse' AND o.can_view=1 AND o.can_record=0 AND o.can_edit=0 AND o.can_approve=0)))`).get())fail('CUSTODY');
 };
 const snapshot=db=>{
  const objects=schema(db),tables=Object.create(null);
  for(const {name}of objects.filter(o=>o.type==='table')){
   const cols=columns(db,name),pk=cols.map((c,i)=>[c.pk,i]).filter(([p])=>p).sort((a,b)=>a[0]-b[0]).map(([,i])=>i);
   const expressions=cols.map((c,i)=>{const q=quote(c.name);return `CASE typeof(${q}) WHEN 'text' THEN 'T'||hex(${q}) WHEN 'blob' THEN 'B'||hex(${q}) WHEN 'integer' THEN 'I'||cast(${q} AS TEXT) WHEN 'real' THEN 'R'||printf('%!.17g',${q}) ELSE 'N' END AS c${i}`;});
   const rows=db.prepare('SELECT '+expressions.join(',')+' FROM '+quote(name)).all().map(r=>cols.map((_,i)=>r['c'+i]));
   tables[name]={cols:cols.map(c=>c.name),pk,rows};
  }return {schema:objects,tables};
 };
 if(database.inTransaction||database.isTransaction)fail('TRANSACTION');
 const started=Date.now();let reference,active=false;
 try{
  database.exec('BEGIN IMMEDIATE');active=true;
  const oldIds=new Set(database.prepare('SELECT id FROM host_schema_updates').all().map(r=>r.id));
  if(intent.requiredMigrations.some(id=>!reviewed.some(r=>r[0]===id)&&!oldIds.has(id))||[...oldIds].some(id=>/^\d{4}-/.test(id)&&Number(id.slice(0,4))>117&&!reviewed.some(r=>r[0]===id)))fail('BASELINE');
  // Publisher-only markers cannot silently skip the owner transformations.
  // A replay must identify the successful receipt from this exact intent;
  // startup's additive118 is independently shape-checked below.
  if(reviewed.slice(1).some(([migration])=>oldIds.has(migration))){
   if(!reviewed.every(([migration])=>oldIds.has(migration)))fail('REPLAY');
   try{const file=path.join(receipts,'0.25.0.json'),stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)fail('REPLAY');const prior=JSON.parse(await fs.readFile(file,'utf8'));validateBackup(prior.backup);
    if(prior.verified!==true||prior.intent!==id||prior.version!==intent.version||prior.commit!==intent.commit||JSON.stringify(prior.artifactHashes)!==JSON.stringify(intent.artifactHashes)||JSON.stringify(prior.migrations)!==JSON.stringify(intent.requiredMigrations)||JSON.stringify(prior.preparedBackup)!==JSON.stringify(intent.backup))fail('REPLAY');
   }catch{fail('REPLAY');}
  }
  for(let i=0;i<forbidden.length;i++)if(!oldIds.has(reviewed[i+1][0])&&forbidden[i].some(name=>database.prepare('SELECT 1 FROM sqlite_schema WHERE name=?').get(name)))fail('PREEXISTING_SCHEMA');
  reference=clone025Database(database,schema,columns,quote);const before=snapshot(reference);
  for(const [table,name]of [['bom_revisions','bom_name'],['bom_lines','catalog_item_id']]){const c=columns(reference,table).find(c=>c.name===name);if((c&&(c.type!=='TEXT'||c.notnull!==1||c.dflt_value!=="''"||c.pk!==0||c.hidden!==0))||!c&&oldIds.has(reviewed[0][0]))fail('SCHEMA');}
  for(let i=0;i<reviewed.length;i++){
   if(oldIds.has(reviewed[i][0]))continue;
   let sql=sources[i];
   if(i===0)for(const [table,name]of [['bom_revisions','bom_name'],['bom_lines','catalog_item_id']]){
    const c=columns(reference,table).find(c=>c.name===name);
    if(c){if(c.type!=='TEXT'||c.notnull!==1||c.dflt_value!=="''"||c.pk!==0||c.hidden!==0)fail('SCHEMA');sql=sql.replace(new RegExp(`ALTER TABLE ${table} ADD COLUMN ${name}[^;]+;`),'');}
   }
   reference.exec(sql);
   reference.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(reviewed[i][0]);
  }
  // Receipt/markers attest a past run. Replays must still satisfy the current
  // product and custody/read-only postconditions, including when SQL is skipped.
  postconditions(reference);
  const expected=snapshot(reference);let depth=0;
  // Publisher migrations retain their own failure boundary within this one
  // outer transaction. A failed preservation check rolls back the whole batch.
  const proxy=new Proxy(database,{get(target,key){if(key==='exec')return sql=>{
   if(/^\s*BEGIN(?: IMMEDIATE)?\s*;?\s*$/i.test(sql)){depth++;target.exec('SAVEPOINT release025_'+depth);return proxy;}
   if(/^\s*COMMIT\s*;?\s*$/i.test(sql)){if(!depth)fail('TRANSACTION');target.exec('RELEASE release025_'+depth--);return proxy;}
   if(/^\s*ROLLBACK\s*;?\s*$/i.test(sql)){if(!depth)fail('TRANSACTION');target.exec('ROLLBACK TO release025_'+depth);target.exec('RELEASE release025_'+depth--);return proxy;}
   target.exec(sql);return proxy;
  };const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
  const result=await applyMigrations(proxy,{environment:environment.BPA_ENVIRONMENT,productionEnabled:environment.BPA_PRODUCTION_ENABLED,backupVerified:backup.restored});
  if(depth)fail('TRANSACTION');
  const actual=snapshot(database),finished=Date.now();
  if(JSON.stringify(actual.schema)!==JSON.stringify(expected.schema))fail('SCHEMA');
  const clocks={host_schema_updates:'applied_at',audit_events:'created_at',products:'created_at',bom_revisions:'created_at',bom_pdf_replacement_runs:'created_at',warehouses:'created_at',warehouse_user_access:'updated_at',user_permission_overrides:'updated_at',access_subject_versions:'updated_at'};
  for(const [name,table]of Object.entries(expected.tables)){
   const key=r=>JSON.stringify((table.pk.length?table.pk:table.cols.map((_,i)=>i)).map(i=>r[i]));
   const original=new Map((before.tables[name]?.rows||[]).map(r=>[key(r),r])),allowed=new Set(),clock=table.cols.indexOf(clocks[name]);
   if(clock>=0)for(const row of table.rows){const old=original.get(key(row));if(!old||['user_permission_overrides','access_subject_versions'].includes(name)&&row.some((v,i)=>i!==clock&&v!==old[i]))allowed.add(key(row));}
   const normalized=rows=>rows.map(row=>{
    row=[...row];if(clock>=0&&allowed.has(key(row))){const value=row[clock];if(typeof value!=='string'||!value.startsWith('T'))fail('CLOCK');const stamp=Buffer.from(value.slice(1),'hex').toString('utf8'),ms=Date.parse(stamp.replace(' ','T')+'Z');if(!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(stamp)||!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,19).replace('T',' ')!==stamp||ms<Math.floor(started/1000)*1000||ms>finished)fail('CLOCK');row[clock]='generated-UTC';}
    return JSON.stringify(row);
   }).sort();
   if(JSON.stringify(normalized(table.rows))!==JSON.stringify(normalized(actual.tables[name]?.rows||[])))fail('ROWS');
  }
  for(const id of intent.requiredMigrations)if(!database.prepare('SELECT 1 FROM host_schema_updates WHERE id=?').get(id))fail('MIGRATIONS');
  if(database.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||database.prepare('PRAGMA foreign_key_check').all().length)fail('INTEGRITY');
  const again=await verifyRuntime(intent,{directory,environment});if(!again.matched)fail('RUNTIME');
  postconditions(database);
  database.exec('COMMIT');active=false;return {...result,preservingRows:true};
 }catch(error){if(active)try{database.exec('ROLLBACK');}catch{ /* best-effort: failure is intentionally ignored */ }throw error;}
 finally{reference?.close();}
}
async function finalize025Release({intent,id,database,applyMigrations,backup=intent.backup,directory='/app',receipts='/app/data/maintenance/release-receipts',environment=process.env}){
 if(intent.version!=='0.25.0')throw Error('RELEASE_0250_VERSION');
 validateBackup(backup);const match=await verifyRuntime(intent,{directory,environment});if(!match.matched)return match;
 if(database.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||database.prepare('PRAGMA foreign_key_check').all().length)throw Error('SQL_INTEGRITY');
 const result=await preserve0250({intent,id,receipts,database,applyMigrations,directory,environment,backup});
 await fs.mkdir(receipts,{recursive:true,mode:0o700});await fs.writeFile(path.join(receipts,intent.version+'.json'),JSON.stringify({version:intent.version,commit:intent.commit,backup,preparedBackup:intent.backup,migrations:intent.requiredMigrations,artifactHashes:intent.artifactHashes,intent:id,verified:true,at:new Date().toISOString()}),{mode:0o600});
 return {...result,verified:true,intent:id,version:intent.version,commit:intent.commit,backup:backup.key};
}
// Raw row values stay in memory. 0231 retains its original additive policy;
// 0240 permits only the reviewed indexes and exact nullable117 ALTER. Existing
// marker rows are never exempt, and preexisting new shapes must be compatible.
export async function finalizeRelease({intent,id,database,applyMigrations,backup=intent.backup,directory='/app',receipts='/app/data/maintenance/release-receipts',environment=process.env}){
 validateBackup(backup);
 const match=await verifyRuntime(intent,{directory,environment});if(!match.matched)return match;
 const integrity=()=>{if(database.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||database.prepare('PRAGMA foreign_key_check').all().length)throw Error('SQL_INTEGRITY');};
 integrity();
 if(intent.version==='0.25.0')return finalize025Release({intent,id,database,applyMigrations,backup,directory,receipts,environment});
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
export function build0250FinalizerModule(){
 return "import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';\nconst digestText="+digestText.toString()+';\n'+[validateBackup,verifyRuntime,clone025Production,clone025Database,preserve0250,finalize025Release].map(f=>f.toString()).join('\n')+'\nexport {finalize025Release as finalizeRelease};\n';
}
function remoteLibrary(functions=[validateBackup,validateIntent,loadIntent,verifyRuntime,finalizeRelease],version,historical){
 const migrationIds="releasePaths.filter(p=>p.startsWith('release-migrations/')).map(p=>p.slice(19,-4).replaceAll('_','-'))";
 // Share the verified filename metadata on the wire. Refuse serialization if a
 // future migration breaks the current exact id/filename correspondence.
 if(!historical&&JSON.stringify(releasePaths.filter(p=>p.startsWith('release-migrations/')).map(p=>p.slice(19,-4).replaceAll('_','-')))!==JSON.stringify(requiredMigrations))throw Error('SERIALIZED_MIGRATIONS');
 const contract=version?`const pinnedVersion=${JSON.stringify(version)};function intentContract(version){if(version!==pinnedVersion)throw Error('INTENT_IDENTITY');return {paths:releasePaths,migrations:requiredMigrations};}`:`const historical0240=${JSON.stringify(historical0240)},historical0250=${JSON.stringify(historical0250)};${intentContract.toString()}`;
 functions=[validateApiV1Backup,...functions.filter(fn=>fn!==validateApiV1Backup)];
 const require=createRequire(import.meta.url),esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
 const names=functions.map(f=>f.name),body=functions.map(f=>f===finalizeRelease?f.toString().replace("if(intent.version==='0.25.0')return finalize025Release({intent,id,database,applyMigrations,backup,directory,receipts,environment});",''):f.toString()).join('\n');
 const compact=esbuild.transformSync('const Bpa0250=(()=>{'+body+'\nreturn {'+names.join(',')+'};})()',{minify:true,target:'node22'}).code;
 return `const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');const releasePaths=${JSON.stringify(historical?historical.paths:releasePaths)},requiredMigrations=${historical?JSON.stringify(historical.migrations):migrationIds},intentDirectory=${JSON.stringify(intentDirectory)};const digestText=${digestText.toString()},reviewedReleaseVersion=${reviewedReleaseVersion.toString()};${contract}${compact};const {${names.join(',')}}=Bpa0250;`;
}
function privateScript(body,functions,version,historical){return `(async()=>{${remoteLibrary(functions,version,historical)}if(process.env.BPA_ENVIRONMENT!=='liara-production'||process.env.BPA_PRODUCTION_ENABLED!=='0')return console.log('BPA_RELEASE_RESULT '+JSON.stringify({matched:false,reason:'maintenance-environment'}));if(process.getuid()===0){process.setgroups([]);process.setgid(1000);process.setuid(1000);}${body}})().catch(()=>{console.log('BPA_RELEASE_RESULT '+JSON.stringify({matched:false,reason:'intent-or-operation-failed'}));process.exitCode=1;});`;}
// Persistence validates the same complete intent/backup contract, but never runs
// runtime verification or finalization. Omit only those unused serialized helpers
// so added migration hashes cannot overflow the unchanged authenticated budget.
export function persistIntentScript(prepared){
 const version=prepared.intent?.version??(()=>{try{return JSON.parse(prepared.text)?.version;}catch{return undefined;}})();
 const script=privateScript(`const result=await persistIntent(intentDirectory,${JSON.stringify({id:prepared.id,text:prepared.text})});console.log('BPA_RELEASE_RESULT '+JSON.stringify(result));`,[validateBackup,validateIntent,persistIntent],version==='0.25.1'?'0.25.1':undefined,version==='0.25.1'?undefined:intentContract(version));
 const require=createRequire(import.meta.url),esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
 // Compact the complete wire operation with the standard build tool. Intent
 // string contents and every validator remain intact; the7000-byte gate stays.
 return esbuild.transformSync(script,{minify:true,target:'node22',charset:'utf8'}).code;
}
export function verifyIntentScript(id){if(!/^[a-f0-9]{64}$/.test(id))throw Error('INTENT_DIGEST');return privateScript(`const intent=await loadIntent(intentDirectory,${JSON.stringify(id)});const result=await verifyRuntime(intent);console.log('BPA_RELEASE_RESULT '+JSON.stringify({...result,intent:${JSON.stringify(id)},version:intent.version,commit:intent.commit}));`,[validateBackup,validateIntent,loadIntent,verifyRuntime]);}
export function finalizeIntentScript(id,{resumeBackup,version}={}){
 if(!/^[a-f0-9]{64}$/.test(id))throw Error('INTENT_DIGEST');
 if(resumeBackup){if(version==='0.25.1')validateApiV1Backup(resumeBackup);else validateBackup(resumeBackup);}
 if(version!==undefined&&!['0.23.1','0.24.0','0.25.0','0.25.1'].includes(version))throw Error('FINALIZER_VERSION');
 const modern=['0.25.0','0.25.1'].includes(version),legacyPinned=['0.23.1','0.24.0'].includes(version);
 return privateScript(`const id=${JSON.stringify(id)},intent=await loadIntent(intentDirectory,id),match=await verifyRuntime(intent);if(!match.matched)return console.log('BPA_RELEASE_RESULT '+JSON.stringify(match));
 if(${modern||legacyPinned?"intent.version!=="+JSON.stringify(version):"['0.25.0','0.25.1'].includes(intent.version)"})throw Error('FINALIZER_VERSION');
 ${modern?"const {finalizeRelease}=await import('/app/release-"+(version==='0.25.1'?'0251':'0250')+"-finalizer.mjs');":''}
 const {SqliteBinding}=await import('/app/sqlite.mjs'),{applyPublisherReleaseMigrations}=await import('/app/release-migrations.mjs'),db=new SqliteBinding('/app/data/runtime/erp.sqlite');
 try{const result=await finalizeRelease({intent,id,database:db.database,applyMigrations:applyPublisherReleaseMigrations${resumeBackup?',backup:'+JSON.stringify(resumeBackup):''}});console.log('BPA_RELEASE_RESULT '+JSON.stringify(result));}finally{db.close();}`,modern?[validateBackup,validateIntent,loadIntent,verifyRuntime]:undefined,undefined,legacyPinned?intentContract(version):undefined);
}
