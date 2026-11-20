import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

// This acceptance is confined to the owner's named 0.25.1 publication.
// It is a database backup, never a claim about the private-object store.
export function validateApiV1Backup(backup) {
  const expected = {
    scope:'database-only', independent:true, restored:true, online:true,
    siteDisabled:false, objectsIncluded:false,
    fileName:'api-v1-db-2026-11-02T08-25-01.137Z.sqlite.aesgcm',
    sha256:'e64790a4eded8c2d6f113d244d6b86d171959da5fb01d2246ea515075471cdbe',
    sqliteSha256:'2390ec1a96554cdc8389f2fbb1c412610c13637c7f5132ead72bb8ad840a4b9f',
    bytes:3358591, tables:176, rows:43926, integrity:'ok',
    foreignKeyViolations:0, allTableHashesMatch:true, schemaHashMatches:true,
  };
  if(!backup || Object.entries(expected).some(([key,value])=>backup[key]!==value))throw Error('RELEASE_0251_BACKUP');
  if(backup.createdAt!=='2026-11-02T08:25:02.325Z'||backup.verifiedAt!=='2026-11-02T08:25:07.984Z')throw Error('RELEASE_0251_BACKUP');
  if(Object.keys(backup).some(key=>![...Object.keys(expected),'createdAt','verifiedAt'].includes(key)))throw Error('RELEASE_0251_BACKUP_FIELDS');
  return backup;
}

function apiV1Digest(value){return createHash('sha256').update(value).digest('hex');}
function apiV1Snapshot(database) {
  const quote=name=>'"'+name.replaceAll('"','""')+'"';
  const schema=database.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all();
  const tables=Object.create(null);
  for(const {name} of schema.filter(row=>row.type==='table')) {
    const columns=database.prepare('PRAGMA table_xinfo('+quote(name)+')').all();
    const expressions=columns.map((column,index)=>{const q=quote(column.name);return `CASE typeof(${q}) WHEN 'text' THEN 'T'||hex(${q}) WHEN 'blob' THEN 'B'||hex(${q}) WHEN 'integer' THEN 'I'||cast(${q} AS TEXT) WHEN 'real' THEN 'R'||printf('%!.17g',${q}) ELSE 'N' END AS c${index}`;});
    const rows=database.prepare('SELECT '+expressions.join(',')+' FROM '+quote(name)).all().map(row=>columns.map((_,index)=>row['c'+index]));
    tables[name]={columns:columns.map(c=>c.name),rows};
  }
  return {schema,tables};
}
function cloneApiV1Database(database) {
  if(typeof database.serialize!=='function'||typeof database.transaction!=='function')throw Error('RELEASE_0251_DATABASE');
  const bytes=database.serialize();
  if(!Buffer.isBuffer(bytes)||bytes.length<100||bytes.subarray(0,16).toString('ascii')!=='SQLite format 3\0'||![1,2].includes(bytes[18])||![1,2].includes(bytes[19]))throw Error('RELEASE_0251_DATABASE');
  // Only the detached clone's WAL header is normalized for deserialization.
  bytes[18]=1;bytes[19]=1;
  return new database.constructor(bytes);
}
function apiV1Columns(database,{required=false}={}) {
  const columns=database.prepare('PRAGMA table_xinfo(api_access_tokens)').all();
  if(!columns.length)throw Error('RELEASE_0251_TOKEN_TABLE');
  const missing=[];
  for(const [name,defaultValue] of [['scopes',"'[]'"],['expires_at',"''"]]) {
    const column=columns.find(c=>c.name===name);
    if(!column){if(required)throw Error('RELEASE_0251_TOKEN_SCHEMA');missing.push(name);}
    else if(column.type!=='TEXT'||column.notnull!==1||column.dflt_value!==defaultValue||column.pk!==0||column.hidden!==0)throw Error('RELEASE_0251_TOKEN_SCHEMA');
  }
  return missing;
}

export async function finalizeApiV1Release({intent,id,database,applyMigrations,verifyRuntime,backup=intent.backup,directory='/app',receipts='/app/data/maintenance/release-receipts',environment=process.env}) {
  if(intent.version!=='0.25.1'||environment.BPA_ENVIRONMENT!=='liara-production'||environment.BPA_PRODUCTION_ENABLED!=='0')throw Error('RELEASE_0251_ENVIRONMENT');
  validateApiV1Backup(backup);
  if(JSON.stringify(backup)!==JSON.stringify(intent.backup))throw Error('RELEASE_0251_BACKUP_CHANGED');
  if(!(await verifyRuntime(intent,{directory,environment})).matched)throw Error('RELEASE_0251_RUNTIME');
  const migration='0121-api-v1-scopes',file=path.join(directory,'release-migrations','0121_api_v1_scopes.sql');
  if(apiV1Digest(await fs.readFile(file))!=='8a8b661c573244d1eca131d4930cdd22269cde1bc1c8bf204e548d41369c9059')throw Error('RELEASE_0251_SOURCE');
  if(intent.requiredMigrations.at(-1)!==migration||intent.requiredMigrations.length!==36)throw Error('RELEASE_0251_MIGRATIONS');
  if(database.inTransaction)throw Error('RELEASE_0251_TRANSACTION');
  const started=Date.now();let reference,active=false,result;
  const integrity=db=>{if(db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('RELEASE_0251_INTEGRITY');};
  try {
    database.exec('BEGIN IMMEDIATE');active=true;integrity(database);
    const oldIds=new Set(database.prepare('SELECT id FROM host_schema_updates').all().map(row=>row.id));
    if(intent.requiredMigrations.slice(0,-1).some(key=>!oldIds.has(key))||[...oldIds].some(key=>/^\d{4}-/.test(key)&&Number(key.slice(0,4))>121))throw Error('RELEASE_0251_BASELINE');
    const missing=apiV1Columns(database);
    if(oldIds.has(migration)&&missing.length)throw Error('RELEASE_0251_MARKER_SCHEMA');
    reference=cloneApiV1Database(database);integrity(reference);
    for(const name of missing)reference.exec(name==='scopes'?"ALTER TABLE api_access_tokens ADD COLUMN scopes TEXT NOT NULL DEFAULT '[]'":"ALTER TABLE api_access_tokens ADD COLUMN expires_at TEXT NOT NULL DEFAULT ''");
    if(!oldIds.has(migration))reference.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(migration);
    const expected=apiV1Snapshot(reference);let depth=0;
    // Keep the complete migration AND preservation comparison in one transaction.
    const proxy=new Proxy(database,{get(target,key){
      if(key==='exec')return sql=>{
        if(/^\s*BEGIN(?: IMMEDIATE)?\s*;?\s*$/i.test(sql)){target.exec('SAVEPOINT api251_'+(++depth));return proxy;}
        if(/^\s*COMMIT\s*;?\s*$/i.test(sql)){if(!depth)throw Error('RELEASE_0251_TRANSACTION');target.exec('RELEASE api251_'+depth--);return proxy;}
        if(/^\s*ROLLBACK\s*;?\s*$/i.test(sql)){if(!depth)throw Error('RELEASE_0251_TRANSACTION');target.exec('ROLLBACK TO api251_'+depth);target.exec('RELEASE api251_'+depth--);return proxy;}
        target.exec(sql);return proxy;
      };
      const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
    }});
    result=await applyMigrations(proxy,{environment:environment.BPA_ENVIRONMENT,productionEnabled:environment.BPA_PRODUCTION_ENABLED,backupVerified:true});
    if(depth||JSON.stringify(result.applied)!==JSON.stringify(oldIds.has(migration)?[]:[migration]))throw Error('RELEASE_0251_MIGRATIONS');
    apiV1Columns(database,{required:true});integrity(database);
    const actual=apiV1Snapshot(database),finished=Date.now();
    if(JSON.stringify(actual.schema)!==JSON.stringify(expected.schema))throw Error('RELEASE_0251_SCHEMA_CHANGED');
    for(const [name,table] of Object.entries(expected.tables)) {
      const normalize=rows=>rows.map(value=>{
        const row=[...value];
        if(name==='host_schema_updates'&&!oldIds.has(migration)&&row[table.columns.indexOf('id')]==='T'+Buffer.from(migration).toString('hex').toUpperCase()) {
          const clock=table.columns.indexOf('applied_at'),stamp=Buffer.from(String(row[clock]).slice(1),'hex').toString('utf8'),ms=Date.parse(stamp.replace(' ','T')+'Z');
          if(clock<0||!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(stamp)||!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,19).replace('T',' ')!==stamp||ms<Math.floor(started/1000)*1000||ms>finished)throw Error('RELEASE_0251_CLOCK');
          row[clock]='generated-UTC';
        }
        return JSON.stringify(row);
      }).sort();
      if(JSON.stringify(normalize(table.rows))!==JSON.stringify(normalize(actual.tables[name]?.rows||[])))throw Error('RELEASE_0251_ROWS_CHANGED');
    }
    if(!(await verifyRuntime(intent,{directory,environment})).matched)throw Error('RELEASE_0251_RUNTIME');
    database.exec('COMMIT');active=false;
  } catch(error) {if(active)try{database.exec('ROLLBACK');}catch{ /* best-effort: failure is intentionally ignored */ }throw error;}
  finally {reference?.close();}
  await fs.mkdir(receipts,{recursive:true,mode:0o700});
  const receipt={version:intent.version,commit:intent.commit,backup,preparedBackup:intent.backup,migrations:intent.requiredMigrations,artifactHashes:intent.artifactHashes,intent:id,verified:true,preservingRows:true,at:new Date().toISOString()};
  const target=path.join(receipts,intent.version+'.json'),temporary=target+'.'+id+'.tmp';
  await fs.writeFile(temporary,JSON.stringify(receipt),{mode:0o600});await fs.rename(temporary,target);
  return {...result,verified:true,preservingRows:true,intent:id,version:intent.version,commit:intent.commit,backup:backup.fileName};
}

export function buildApiV1FinalizerModule(verifyRuntime) {
  const helpers=[validateApiV1Backup,apiV1Digest,apiV1Snapshot,cloneApiV1Database,apiV1Columns,finalizeApiV1Release];
  return "import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';\nconst digestText=value=>createHash('sha256').update(value).digest('hex');\nconst verifyRuntime="+verifyRuntime.toString()+';\n'+helpers.map(fn=>fn.toString()).join('\n')+'\nexport const finalizeRelease=options=>finalizeApiV1Release({...options,verifyRuntime});\n';
}
