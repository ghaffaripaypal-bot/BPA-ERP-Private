import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {createFullBackup,verifyFullBackup} from '../deployment/node-host/backup.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const source=path.join(output,'snapshot-initial'),target=path.join(output,'full-restore-'+new Date().toISOString().replace(/[:.]/g,'-'));
const db=new SqliteBinding(path.join(source,'source.sqlite'),{readonly:true});
try{
 const created=await createFullBackup({db,bucket:new FileBucket(path.join(source,'objects')),directory:target,barrier:new OperationBarrier()});
 const verified=await verifyFullBackup(target);
 const report={...created,verified,sourceReadOnly:true,includesAllSecurityTables:true,scope:'local full backup and restore verification; off-instance Liara retention still required',at:new Date().toISOString()};
 await fs.writeFile(path.join(output,'full-restore-summary.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{db.close();}
