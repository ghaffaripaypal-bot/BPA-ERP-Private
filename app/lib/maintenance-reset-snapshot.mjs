export async function ensureMaintenanceResetTokenSchema(d1){
 await d1.prepare(`CREATE TABLE IF NOT EXISTS maintenance_reset_tokens (
  id TEXT PRIMARY KEY NOT NULL, token_hash TEXT NOT NULL UNIQUE, requested_by_user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL, used_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  snapshot_json TEXT NOT NULL DEFAULT ''
 )`).run();
 const columns=await d1.prepare('PRAGMA table_info(maintenance_reset_tokens)').all();
 const names=new Set((columns.results||[]).map(row=>row.name));
 if(!names.has('snapshot_json')){
  await d1.prepare("ALTER TABLE maintenance_reset_tokens ADD COLUMN snapshot_json TEXT NOT NULL DEFAULT ''").run();
 }
 return d1;
}

export async function operationalFingerprint(d1, tables){
 const rows=[];
 for(const table of tables){
  const result=await d1.prepare(`SELECT COUNT(*) as total, MAX(rowid) as maxRowid FROM "${String(table).replaceAll('"','')}"`).first();
  rows.push({table, total:Number(result?.total||0), maxRowid:Number(result?.maxRowid||0)});
 }
 return rows;
}

export function serializeFingerprint(rows){
 return JSON.stringify(rows||[]);
}

export function parseFingerprint(value){
 try{
  const rows=JSON.parse(String(value||''));
  return Array.isArray(rows)?rows:[];
 }catch{
  return [];
 }
}

export function fingerprintGrew(before, after){
 const previous=new Map((before||[]).map(row=>[row.table,row]));
 return (after||[]).some(row=>{
  const prior=previous.get(row.table);
  if(!prior) return Number(row.total)>0 || Number(row.maxRowid)>0;
  return Number(row.total)>Number(prior.total) || Number(row.maxRowid)>Number(prior.maxRowid);
 });
}
