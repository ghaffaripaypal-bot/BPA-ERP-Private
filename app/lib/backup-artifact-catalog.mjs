// Metadata is persisted independently of archive stores. GET never repairs/backfills it.
export const BACKUP_ARTIFACT_SCHEMA=`CREATE TABLE IF NOT EXISTS full_backup_artifacts(
 id TEXT PRIMARY KEY NOT NULL,run_id TEXT NOT NULL DEFAULT '',kind TEXT NOT NULL CHECK(kind IN ('daily','predeployment','manual')),
 object_key TEXT NOT NULL UNIQUE,bytes INTEGER NOT NULL CHECK(bytes>0),sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 created_at TEXT NOT NULL,table_count INTEGER NOT NULL CHECK(table_count>=0),record_count INTEGER NOT NULL CHECK(record_count>=0),object_count INTEGER NOT NULL CHECK(object_count>=0)
)`;
export const DAILY_FULL_BACKUP_LIMIT = 2;
const keyPattern=/^full\/(?:production|copy)\/(daily|predeploy|manual)-[a-zA-Z0-9._-]+\.bpaenc$/;
const artifactColumns='id,run_id AS runId,kind,object_key AS fileName,bytes,created_at AS createdAt,table_count AS tableCount,record_count AS recordCount,object_count AS objectCount';
export async function recordVerifiedBackupArtifact(db,item){
 const kind={daily:'daily',predeployment:'predeploy',manual:'manual'}[item?.kind];
 if(!kind||!keyPattern.test(item.key||'')||!item.key.split('/').pop().startsWith(kind+'-')||!Number.isSafeInteger(item.bytes)||item.bytes<=0||!/^[a-f0-9]{64}$/.test(item.sha256||'')||!/^\d{4}-\d\d-\d\dT/.test(item.createdAt||'')||!Number.isFinite(Date.parse(item.createdAt))||![item.tableCount,item.recordCount,item.objectCount].every(v=>Number.isSafeInteger(v)&&v>=0)||!/^[a-zA-Z0-9_-]{1,120}$/.test(item.id||''))throw Error('BACKUP_ARTIFACT_INVALID');
 await db.prepare(BACKUP_ARTIFACT_SCHEMA).run();
 const values=[item.id,item.runId||'',item.kind,item.key,item.bytes,item.sha256,item.createdAt,item.tableCount,item.recordCount,item.objectCount];
 await db.prepare('INSERT OR IGNORE INTO full_backup_artifacts(id,run_id,kind,object_key,bytes,sha256,created_at,table_count,record_count,object_count) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(...values).run();
 const row=await db.prepare('SELECT id,run_id,kind,object_key,bytes,sha256,created_at,table_count,record_count,object_count FROM full_backup_artifacts WHERE id=?').bind(item.id).first();
 if(!row||JSON.stringify(Object.values(row))!==JSON.stringify(values))throw Error('BACKUP_ARTIFACT_CONFLICT');
}
export async function listFullBackupArtifacts(db){
 const tables=(await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('full_backup_runs','full_backup_artifacts')").all()).results.map(r=>r.name);
 let artifacts=[];
 if(tables.includes('full_backup_artifacts'))artifacts=(await db.prepare(`SELECT ${artifactColumns} FROM full_backup_artifacts ORDER BY created_at DESC,id DESC LIMIT 100`).all()).results.map(r=>({...r,downloadAvailable:keyPattern.test(r.fileName)}));
 if(tables.includes('full_backup_runs')){
  const runs=(await db.prepare('SELECT id,kind,status,started_at AS createdAt,bytes,table_count AS tableCount,record_count AS recordCount,object_count AS objectCount FROM full_backup_runs ORDER BY started_at DESC,id DESC LIMIT 100').all()).results;
  artifacts.push(...runs.filter(r=>!artifacts.some(a=>a.runId===r.id)).map(r=>({...r,fileName:'',downloadAvailable:false})));
 }
 return artifacts.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id)).slice(0,100);
}
export async function listVerifiedLiaraDailyArchives(db){
 const table=await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='full_backup_artifacts'").first();
 if(!table)return [];
 const {results}=await db.prepare(`SELECT ${artifactColumns} FROM full_backup_artifacts
  WHERE kind='daily' AND object_key GLOB 'full/production/daily-*.bpaenc'`).all();
 return results.filter(row=>keyPattern.test(row.fileName)).map(row=>({...row,downloadAvailable:true}));
}

export async function findFullBackupDownload(db,id){
 if(!/^[a-zA-Z0-9_-]{1,120}$/.test(id||''))return null;
 const table=await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='full_backup_artifacts'").first();if(!table)return null;
 const row=await db.prepare('SELECT object_key AS key,bytes,sha256 FROM full_backup_artifacts WHERE id=?').bind(id).first();
 return row&&keyPattern.test(row.key)?row:null;
}
export async function listSuccessfulDailyBackupReceipts(db){
 const table=await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='full_backup_artifacts'").first();
 if(!table)return [];
 const {results}=await db.prepare(`SELECT a.object_key AS key,a.bytes,a.sha256 FROM full_backup_artifacts a
  JOIN full_backup_runs r ON r.id=a.run_id AND r.kind='daily' AND r.status='succeeded' AND r.bytes=a.bytes AND r.sha256=a.sha256
  JOIN full_backup_destinations d ON d.run_id=r.id AND d.destination='primary' AND d.status='verified' AND d.bytes=a.bytes AND d.sha256=a.sha256
  WHERE a.kind='daily' AND a.object_key GLOB 'full/production/daily-*.bpaenc'
  ORDER BY a.created_at DESC,a.object_key DESC`).all();
 return results;
}
