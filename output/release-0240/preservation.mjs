import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
// Self-contained: same function is serialized into a read-only production probe.
// No raw cells leave the process; TEXT is encoded from SQLite bytes, not JS decoding.
export function captureSqlite(db,{excludedMarkers=[],columnsByTable=null}={}){
 const hash=value=>createHash('sha256').update(value).digest('hex'),quote=name=>'"'+name.replaceAll('"','""')+'"';
 const schema=db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all();
 const tables=Object.create(null),excluded=excludedMarkers.map(s=>Buffer.from(s).toString('hex').toUpperCase());
 for(const {name} of schema.filter(r=>r.type==='table')){
  const columns=columnsByTable&&Object.hasOwn(columnsByTable,name)?columnsByTable[name]:db.prepare('SELECT * FROM '+quote(name)+' LIMIT 0').columns().map(c=>c.name);
  const projection=columns.map(c=>{c=quote(c);return 'CASE typeof('+c+") WHEN 'text' THEN hex("+c+') ELSE '+c+' END';}).join(',');
  const id=columns.indexOf('id');
  const rows=db.prepare('SELECT '+projection+' FROM '+quote(name)).safeIntegers(true).raw(true).all()
   .filter(row=>name!=='host_schema_updates'||!excluded.includes(row[id]))
   .map(row=>JSON.stringify(row.map(v=>typeof v==='bigint'?['integer',String(v)]:ArrayBuffer.isView(v)?['blob',Array.from(v)]:typeof v==='number'?['real',Object.is(v,-0)?'-0':String(v)]:[typeof v,v]))).sort();
  tables[name]={columns,count:rows.length,sha256:hash(JSON.stringify(rows))};
 }
 const markerIds=schema.some(r=>r.type==='table'&&r.name==='host_schema_updates')?db.prepare('SELECT id FROM host_schema_updates ORDER BY id').all().map(r=>r.id):[];
 return {schemaSha256:hash(JSON.stringify(schema)),tables,markerIds,integrity:db.pragma('integrity_check',{simple:true}),foreignKeys:db.pragma('foreign_key_check').length};
}
export function assertPreserved(expected,actual){
 if(expected.integrity!=='ok'||actual.integrity!=='ok'||expected.foreignKeys!==0||actual.foreignKeys!==0||expected.schemaSha256!==actual.schemaSha256||JSON.stringify(expected.tables)!==JSON.stringify(actual.tables))throw Error('PRESERVATION_MISMATCH');
 return true;
}
export function projectionFrom(baseline){return {columnsByTable:Object.fromEntries(Object.entries(baseline.tables).map(([name,p])=>[name,p.columns])),excludedMarkers:['0116-audit-report-keyset','0117-monthly-plan-product'].filter(id=>!baseline.markerIds.includes(id))};}
export function assertOldCellsPreserved(baseline,actual,{requiredMarkers=[]}={}){
 if(actual.integrity!=='ok'||actual.foreignKeys!==0||JSON.stringify(baseline.tables)!==JSON.stringify(actual.tables))throw Error('PRESERVATION_OLD_CELLS');
 if(requiredMarkers.some(id=>!actual.markerIds.includes(id)))throw Error('REQUIRED_MARKER_MISSING');return true;
}
export async function objectDigest(directory){
 const entries=[];async function walk(relative=''){
  for(const e of(await fs.readdir(path.join(directory,relative),{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
   if(e.isSymbolicLink())throw Error('OBJECT_SYMLINK');const name=relative?relative+'/'+e.name:e.name;
   if(e.isDirectory())await walk(name);else if(e.isFile())entries.push([name,createHash('sha256').update(await fs.readFile(path.join(directory,name))).digest('hex')]);else throw Error('OBJECT_KIND');
  }
 }await walk();return {count:entries.length,sha256:createHash('sha256').update(JSON.stringify(entries)).digest('hex')};
}
// Self-contained readonly logical backup identity; never invokes FileBucket.list/init.
export async function logicalObjectDigest(directory){
 const hash=value=>createHash('sha256').update(value).digest('hex'),validDirectory=async file=>{const s=await fs.lstat(file);if(!s.isDirectory()||s.isSymbolicLink())throw Error('LOGICAL_OBJECT_DIRECTORY');},validFile=async file=>{const s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink())throw Error('LOGICAL_OBJECT_FILE');return s;},canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
 await validDirectory(directory);const refs=path.join(directory,'refs'),blobs=path.join(directory,'blobs');await validDirectory(refs);await validDirectory(blobs);
 for(const name of await fs.readdir(blobs)){if(!/^[-a-z0-9]+$/.test(name))throw Error('LOGICAL_OBJECT_BLOB_NAME');await validFile(path.join(blobs,name));}
 const entries=[],keys=new Set();let bytes=0;
 for(const name of(await fs.readdir(refs)).sort()){
  const file=path.join(refs,name);await validFile(file);
  if(/^[a-f0-9]{64}\.[-a-z0-9]+\.tmp$/.test(name))continue;
  if(!/^[a-f0-9]{64}\.json$/.test(name))throw Error('LOGICAL_OBJECT_REF_NAME');
  const data=JSON.parse(await fs.readFile(file,'utf8'));
  if(typeof data.key!=='string'||!data.key||Buffer.byteLength(data.key)>1024||data.key.includes('\0')||name!==hash(data.key)+'.json'||keys.has(data.key))throw Error('LOGICAL_OBJECT_REF_KEY');keys.add(data.key);
  if(typeof data.blob!=='string'||!/^[-a-z0-9]+$/.test(data.blob)||!Number.isSafeInteger(data.size)||data.size<0||!/^[a-f0-9]{64}$/.test(data.etag||''))throw Error('LOGICAL_OBJECT_METADATA');
  const bodyFile=path.join(blobs,data.blob),stat=await validFile(bodyFile),body=await fs.readFile(bodyFile),bodySha256=hash(body);
  if(stat.size!==data.size||body.length!==data.size||bodySha256!==data.etag)throw Error('LOGICAL_OBJECT_CONTENT');
  if(typeof data.uploaded!=='string'||!Number.isFinite(Date.parse(data.uploaded)))throw Error('LOGICAL_OBJECT_UPLOADED');
  for(const key of ['httpMetadata','customMetadata'])if(!data[key]||typeof data[key]!=='object'||Array.isArray(data[key]))throw Error('LOGICAL_OBJECT_METADATA');
  entries.push([data.key,bodySha256,data.size,data.etag,new Date(data.uploaded).toISOString(),canonical(data.httpMetadata),canonical(data.customMetadata)]);bytes+=data.size;
 }
 entries.sort(([a],[b])=>a<b?-1:a>b?1:0);return{count:entries.length,bytes,sha256:hash(JSON.stringify(entries))};
}
