// Complete private D1 export -> standalone SQLite; never drops source records.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../deployment/node-host/package.json',import.meta.url));
const Database=require('better-sqlite3');
const root=fileURLToPath(new URL('../',import.meta.url));
const directory=path.resolve(root,process.argv[2]||'output/liara-migration/snapshot-initial');
if(!directory.startsWith(path.join(root,'output/liara-migration')+path.sep))throw Error('Private migration directory required');
const file=path.join(directory,'source-full.sql'),target=path.join(directory,'source.sqlite');
if(fs.existsSync(target))throw Error('Preserve the existing snapshot; do not overwrite');
const input=fs.readFileSync(file),db=new Database(target);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
try{
 const sql=input.toString('utf8');
 // D1 exports have no enclosing transaction; keep one atomic, fast import.
 // Trigger bodies also have BEGIN lines; they are not enclosing transactions.
 if(/^\s*(?:BEGIN(?:\s+(?:DEFERRED|IMMEDIATE|EXCLUSIVE))?(?:\s+TRANSACTION)?|COMMIT)\s*;/im.test(sql))db.exec(sql);
 else db.transaction(()=>db.exec(sql)).immediate();
 const integrity=db.pragma('integrity_check',{simple:true});if(integrity!=='ok')throw Error('Database integrity check failed');
 const fk=db.pragma('foreign_key_check');
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
 const manifest=[];
 for(const name of tables){
  const rows=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"').safeIntegers().all();
  const encoded=rows.map(row=>JSON.stringify(row,(_key,value)=>typeof value==='bigint'?{integer:value.toString()}:Buffer.isBuffer(value)?{blob:value.toString('hex')}:value)).sort();
  manifest.push({table:name,rows:rows.length,sha256:sha(encoded.join('\n'))});
 }
 const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
 const report={sourceSqlSha256:sha(input),snapshotAt:new Date().toISOString(),integrity,foreignKeyViolations:fk.length,tables:manifest.length,rows:manifest.reduce((n,t)=>n+t.rows,0),schemaSha256:sha(JSON.stringify(schema)),tableManifest:manifest};
 fs.writeFileSync(path.join(directory,'database-manifest.private.json'),JSON.stringify(report,null,2));
 fs.writeFileSync(path.join(directory,'database-summary.json'),JSON.stringify({...report,tableManifest:undefined},null,2));
 console.log(JSON.stringify({integrity,tables:report.tables,rows:report.rows,foreignKeyViolations:fk.length,sourceSqlBytes:input.length}));
}finally{db.close();}
