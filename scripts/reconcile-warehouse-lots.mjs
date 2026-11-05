import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,realpathSync,lstatSync} from 'node:fs';
import {isAbsolute,resolve,dirname,basename,join} from 'node:path';
import {createHash} from 'node:crypto';
import {readLotTraceSnapshot,reconcileWarehouseLotReferences} from '../app/lib/warehouse-lot-reconciliation.mjs';

// This tool can only READ an existing offline database. It has no apply mode.
try{
 const values=new Map(),args=process.argv.slice(2),valueKeys=new Set(['--db','--plan-out']);
 for(let i=0;i<args.length;i++){const key=args[i];if(key==='--apply'||key==='--disposable-copy'||key==='--actor-id')throw Error('READ_ONLY_TOOL_NO_APPLY');if(!valueKeys.has(key)||values.has(key)||!args[i+1]||args[i+1].startsWith('--'))throw Error('ARGUMENT_INVALID');values.set(key,args[++i]);}
 const dbPath=values.get('--db');if(!dbPath||!isAbsolute(dbPath))throw Error('ABSOLUTE_DB_PATH_REQUIRED');
 const source=realpathSync(dbPath),output=values.get('--plan-out');
 if(output){
  // The output may not exist yet: resolve its existing parent to cover a directory
  // symlink/junction, then protect the database AND SQLite companion filenames.
  const destination=join(realpathSync(dirname(resolve(output))),basename(output)).toLowerCase();
  const protectedNames=[source,resolve(dbPath)].flatMap(file=>['','-wal','-shm','-journal'].map(suffix=>(file+suffix).toLowerCase()));
  if(protectedNames.includes(destination))throw Error('MANIFEST_OUTPUT_SOURCE_OR_COMPANION_COLLISION');
  try{lstatSync(output);throw Error('MANIFEST_OUTPUT_ALREADY_EXISTS');}catch(error){if(error.code!=='ENOENT')throw error;}
 }
 const byteSha256=createHash('sha256').update(readFileSync(source)).digest('hex'),db=new DatabaseSync(source,{readOnly:true});let report;
 try{db.exec('BEGIN');report=reconcileWarehouseLotReferences(readLotTraceSnapshot(db));db.exec('COMMIT');}finally{db.close();}
 if(output)writeFileSync(output,JSON.stringify(report,null,2),{flag:'wx'});
 process.stdout.write(JSON.stringify({mode:'read-only-reconciliation',sourceByteSha256:byteSha256,sourceSha256:report.sourceSha256,reportSha256:report.reportSha256,disposition:report.disposition,...report.summary,writesPerformed:0,accountingDelta:0})+'\n');
}catch(error){process.stderr.write((error instanceof Error?error.message:'RECONCILIATION_FAILED')+'\n');process.exitCode=1;}
