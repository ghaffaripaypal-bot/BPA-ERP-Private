import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import Database from 'better-sqlite3';
import {SqliteBinding} from './sqlite.mjs';
import {FileBucket} from './files.mjs';
const sha=value=>createHash('sha256').update(value).digest('hex');
const schemaHash=db=>sha(JSON.stringify(db.database.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all()));
// V1 hashes sorted JSON strings using JavaScript UTF-16 order, with a newline
// only between rows. Preserve the exact historical bytes when spilling to disk.
function tableManifest(db,name){
 const rows=db.database.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"').safeIntegers().iterate();
 const buffered=[],hash=createHash('sha256');let bytes=0,count=0,seen=0,sorter,insert;
 const store=encoded=>insert.run(Buffer.from(encoded,'utf16le').swap16(),seen++);
 const feed=encoded=>{if(count++)hash.update('\n');hash.update(encoded);};
 try{
  for(const row of rows){
   const encoded=JSON.stringify(row,(_key,value)=>typeof value==='bigint'?{integer:value.toString()}:Buffer.isBuffer(value)?{blob:value.toString('hex')}:value);
   bytes+=encoded.length*2;
   if(!sorter&&bytes>1024*1024){
    sorter=new Database(''); // SQLite private temporary database, removed on close.
    sorter.pragma('cache_size=-2048');
    sorter.exec('CREATE TABLE ordered(k BLOB NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY(k,seq)) WITHOUT ROWID; BEGIN');
    insert=sorter.prepare('INSERT INTO ordered(k,seq) VALUES(?,?)');
    for(const value of buffered)store(value);
    buffered.length=0;
   }
   if(sorter)store(encoded);else buffered.push(encoded);
  }
  if(sorter){
   sorter.exec('COMMIT');
   for(const {k} of sorter.prepare('SELECT k FROM ordered ORDER BY k,seq').iterate())feed(k.swap16().toString('utf16le'));
  }else for(const value of buffered.sort())feed(value);
  return {table:name,rows:count,sha256:hash.digest('hex')};
 }finally{sorter?.close();}
}
function databaseManifest(db){
 if(db.database.pragma('integrity_check',{simple:true})!=='ok'||db.database.pragma('foreign_key_check').length)throw Error('BACKUP_DATABASE_INVALID');
 const tables=db.database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
 return tables.map(({name})=>tableManifest(db,name));
}
export async function createFullBackup({db,bucket,directory,barrier}){
 if(!barrier?.exclusive)throw Error('BACKUP_WRITE_BARRIER_REQUIRED');
 await fs.mkdir(directory,{mode:0o700});
 return barrier.exclusive(async()=>{
  // No API operation overlaps the database and private-object snapshots.
  await db.snapshot(path.join(directory,'erp.sqlite'));
  const restored=new SqliteBinding(path.join(directory,'erp.sqlite'),{readonly:true});let tables,schema;
  try{tables=databaseManifest(restored);schema=schemaHash(restored);}finally{restored.close();}
  const target=new FileBucket(path.join(directory,'objects'));await target.init();const objects=[];let cursor;
  do{
   const page=await bucket.list({limit:1000,cursor,include:['httpMetadata','customMetadata']});
   for(const item of page.objects){
    const object=bucket.openBody?await bucket.openBody(item.key):await bucket.get(item.key);if(!object)throw Error('BACKUP_OBJECT_MISSING');
    let stored;
    try{stored=await target.put(item.key,object.body||await object.arrayBuffer(),{httpMetadata:object.httpMetadata,customMetadata:object.customMetadata,importedUploaded:object.uploaded});}
    finally{if(object.body&&!object.body.locked)await object.body.cancel();}
    objects.push({key:item.key,size:stored.size,sha256:stored.etag,uploaded:object.uploaded.toISOString(),httpMetadata:object.httpMetadata,customMetadata:object.customMetadata});
   }
   cursor=page.truncated?page.cursor:undefined;
  }while(cursor);
  const manifest={format:'bpa-independent-full-v1',at:new Date().toISOString(),schemaSha256:schema,tables,objects};
  await fs.writeFile(path.join(directory,'manifest.private.json'),JSON.stringify(manifest),{mode:0o600});
  await verifyFullBackup(directory);
  return {tables:tables.length,rows:tables.reduce((sum,item)=>sum+item.rows,0),objects:objects.length,bytes:objects.reduce((sum,item)=>sum+item.size,0)};
 });
}
export async function verifyFullBackup(directory){
 const manifest=JSON.parse(await fs.readFile(path.join(directory,'manifest.private.json'),'utf8'));
 if(manifest.format!=='bpa-independent-full-v1')throw Error('BACKUP_FORMAT_INVALID');
 const db=new SqliteBinding(path.join(directory,'erp.sqlite'),{readonly:true});
 try{if(schemaHash(db)!==manifest.schemaSha256||JSON.stringify(databaseManifest(db))!==JSON.stringify(manifest.tables))throw Error('BACKUP_DATABASE_HASH_MISMATCH');}finally{db.close();}
 const bucket=new FileBucket(path.join(directory,'objects'));
 for(const item of manifest.objects){
  const object=await bucket.openBody(item.key);if(!object)throw Error('BACKUP_OBJECT_MISSING');
  const digest=createHash('sha256');let size=0;
  for await(const chunk of Readable.fromWeb(object.body)){digest.update(chunk);size+=chunk.length;}
  if(size!==item.size||digest.digest('hex')!==item.sha256||object.uploaded.toISOString()!==item.uploaded||JSON.stringify(object.customMetadata)!==JSON.stringify(item.customMetadata)||JSON.stringify(object.httpMetadata)!==JSON.stringify(item.httpMetadata))throw Error('BACKUP_OBJECT_HASH_MISMATCH');
 }
 return {ok:true,tables:manifest.tables.length,objects:manifest.objects.length};
}
