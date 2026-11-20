// Consistent online capture. A real observed source version and object manifest
// are required. No separate-process lock is presented as an application barrier.
export async function captureOnlineSnapshot({hostUrl,sourceDatabase,sourceObjects,target},observe=async()=>{}){
 const fs=await import('node:fs/promises');
 const {join}=await import('node:path');
 const {createHash}=await import('node:crypto');
 const {SqliteBinding}=await import(new URL('sqlite.mjs',hostUrl));
 const {FileBucket}=await import(new URL('files.mjs',hostUrl));
 const {verifyFullBackup}=await import(new URL('backup.mjs',hostUrl));
 const hash=value=>createHash('sha256').update(value).digest('hex');
 const source=new SqliteBinding(sourceDatabase,{readonly:true});
 const origin=new FileBucket(sourceObjects);
 const output=new FileBucket(join(target,'objects'));
 const version=()=>source.database.pragma('data_version',{simple:true});
 const schemaSQL="SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name";
 const tableSQL="SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name";
 const snapshotTables=db=>db.prepare(tableSQL).all().map(({name})=>{
  const rows=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"').safeIntegers().all();
  const encoded=rows.map(row=>JSON.stringify(row,(_key,value)=>typeof value==='bigint'?{integer:value.toString()}:Buffer.isBuffer(value)?{blob:value.toString('hex')}:value)).sort();
  return {table:name,rows:rows.length,sha256:hash(encoded.join('\n'))};
 });
 async function objects(targetBucket) {
  let cursor;
  const records=[],versions=[];
  do{
   const page=await origin.list({limit:1000,cursor,include:['httpMetadata','customMetadata']});
   for(const listed of page.objects){
    const found=await origin.get(listed.key);
    if(!found||listed.version!==found.version)throw Error('SOURCE_OBJECT_CHANGED');
    const bytes=Buffer.from(await found.arrayBuffer());
    if(bytes.length!==found.size||hash(bytes)!==found.etag||typeof found.version!=='string'||!found.version)throw Error('SOURCE_OBJECT_INVALID');
    const info={key:listed.key,size:bytes.length,sha256:found.etag,uploaded:found.uploaded.toISOString(),httpMetadata:found.httpMetadata,customMetadata:found.customMetadata};
    if(targetBucket)await targetBucket.put(listed.key,bytes,{httpMetadata:found.httpMetadata,customMetadata:found.customMetadata,importedUploaded:found.uploaded});
    records.push(info);versions.push(found.version);
   }
   cursor=page.truncated?page.cursor:undefined;
  }while(cursor);
  return {records,versions};
 }
 try{
  await fs.mkdir(target,{mode:0o700});
  const atStart=version(),before=await objects();
  await observe('before-snapshot');
  const snapshotFile=join(target,'erp.sqlite');
  await source.snapshot(snapshotFile);
  const captured=await objects(output);
  // An empty private-object bucket is valid and still needs its restore layout.
  await output.init();
  const snapshot=new SqliteBinding(snapshotFile,{readonly:true});
  let tables,schemaSha256;
  try{
   tables=snapshotTables(snapshot.database);
   schemaSha256=hash(JSON.stringify(snapshot.database.prepare(schemaSQL).all()));
   if(snapshot.database.pragma('integrity_check',{simple:true})!=='ok'||snapshot.database.pragma('foreign_key_check').length!==0)throw Error('SNAPSHOT_DATABASE_INVALID');
  }finally{snapshot.close();}
  const live=source.database.transaction(()=>({tables:snapshotTables(source.database),schemaSha256:hash(JSON.stringify(source.database.prepare(schemaSQL).all()))}))();
  await observe('after-copy');
  const after=await objects(),atEnd=version();
  if(atStart!==atEnd||schemaSha256!==live.schemaSha256||JSON.stringify(tables)!==JSON.stringify(live.tables))throw Error('SOURCE_DATABASE_CHANGED');
  if(JSON.stringify(before)!==JSON.stringify(captured)||JSON.stringify(captured)!==JSON.stringify(after))throw Error('SOURCE_OBJECTS_CHANGED');
  const at=new Date().toISOString();
  const manifest={format:'bpa-independent-full-v1',at,schemaSha256,tables,objects:captured.records};
  const serial=JSON.stringify(manifest);await fs.writeFile(join(target,'manifest.private.json'),serial,{flag:'wx',mode:0o600});
  const validated=await verifyFullBackup(target);
  if(validated.ok!==true||validated.tables!==tables.length||validated.objects!==captured.records.length)throw Error('NATIVE_SNAPSHOT_VERIFICATION_FAILED');
  return {at,dataVersion:atStart,stable:true,integrity:'ok',fk:0,schemaSha256,manifestSha256:hash(serial),objectManifestSha256:hash(JSON.stringify(captured.records)),tables:tables.length,rows:tables.reduce((sum,row)=>sum+row.rows,0),objects:captured.records.length};
 }finally{source.close();}
}
