import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration'),snapshot=path.resolve(output,process.argv[2]||'snapshot-initial');
if(path.dirname(snapshot)!==output||!/^snapshot-[a-z0-9-]+$/.test(path.basename(snapshot)))throw Error('Named private snapshot required');
const expected=JSON.parse(await fs.readFile(path.join(snapshot,'database-manifest.private.json'),'utf8'));
const db=new SqliteBinding(path.join(snapshot,'source.sqlite'),{readonly:true}),bucket=new FileBucket(path.join(snapshot,'objects'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),references=new Set();
function visit(value){
 if(Array.isArray(value)){for(const part of value)visit(part);return;}
 if(value&&typeof value==='object'){for(const part of Object.values(value))visit(part);return;}
 if(typeof value!=='string')return;
 if(value.startsWith('r2:'))references.add(value.slice(3));
 else if(/^(?:profiles|backgrounds)\//.test(value))references.add(value);
 else if(value.startsWith('{')||value.startsWith('[')){try{visit(JSON.parse(value));}catch{ /* best-effort: failure is intentionally ignored */ }}
}
try{
 assert.equal(db.database.pragma('integrity_check',{simple:true}),'ok');assert.equal(db.database.pragma('foreign_key_check').length,0);
 const schema=db.database.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();assert.equal(sha(JSON.stringify(schema)),expected.schemaSha256);
 let total=0;
 for(const table of expected.tableManifest){
  const rows=db.database.prepare('SELECT * FROM "'+table.table.replaceAll('"','""')+'"').safeIntegers().all();total+=rows.length;
  const encoded=rows.map(row=>JSON.stringify(row,(_key,value)=>typeof value==='bigint'?{integer:value.toString()}:Buffer.isBuffer(value)?{blob:value.toString('hex')}:value)).sort();
  assert.equal(rows.length,table.rows);assert.equal(sha(encoded.join('\n')),table.sha256);for(const row of rows)visit(row);
 }
 const objects=JSON.parse(await fs.readFile(path.join(snapshot,'object-manifest.private.json'),'utf8'));let bytes=0;
 for(const item of objects){const stored=await bucket.get(item.key);assert.ok(stored);const body=Buffer.from(await stored.arrayBuffer());assert.equal(sha(body),item.sha256);assert.equal(body.length,item.size);assert.equal(stored.uploaded.toISOString(),new Date(item.sourceUploaded).toISOString());bytes+=body.length;}
 const missing=[];for(const key of references)if(!(await bucket.head(key)))missing.push(key);
 await fs.writeFile(path.join(snapshot,'missing-references.private.json'),JSON.stringify(missing,null,2));
 const report={readOnly:true,tablesVerified:expected.tableManifest.length,rowsVerified:total,objectsVerified:objects.length,objectBytes:bytes,references:references.size,missingReferences:missing.length,at:new Date().toISOString()};
 await fs.writeFile(path.join(snapshot,'verification-summary.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 assert.equal(missing.length,0,'Migration snapshot has unresolved private file references; inspect private report');
}finally{db.close();}
