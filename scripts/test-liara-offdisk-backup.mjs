// Real copied data -> encrypted private Liara backup -> download -> fresh independent restore.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {createFullBackup,verifyFullBackup} from '../deployment/node-host/backup.mjs';
import {packEncryptedBackup,restoreEncryptedBackup,LiaraBackupStore} from '../deployment/node-host/cloud-backups.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const config=JSON.parse(await fs.readFile(path.join(output,'backup-settings.private.json'),'utf8'));
const store=new LiaraBackupStore(config),work=path.join(output,'offdisk-test-'+Date.now());await fs.mkdir(work,{mode:0o700});
const db=new SqliteBinding(path.join(output,'snapshot-initial/source.sqlite'),{readonly:true}),bucket=new FileBucket(path.join(output,'snapshot-initial/objects'));
let summary;
try{summary=await createFullBackup({db,bucket,barrier:new OperationBarrier(),directory:path.join(work,'source-backup')});}finally{db.close();}
const archive=path.join(work,'full.bpaenc');await packEncryptedBackup(path.join(work,'source-backup'),archive,config.encryptionKey);
const key='full/copy/acceptance-'+new Date().toISOString().replaceAll(':','-')+'.bpaenc';
const uploaded=await store.upload(archive,key),downloaded=path.join(work,'downloaded.bpaenc');await store.download(key,downloaded);
const restored=await restoreEncryptedBackup(downloaded,path.join(work,'restored'),config.encryptionKey,uploaded.sha256);
await verifyFullBackup(path.join(work,'restored'));
const publicUrl=new URL(config.endpoint);publicUrl.pathname='/'+config.bucket+'/'+key;
const anonymous=await fetch(publicUrl,{signal:AbortSignal.timeout(20000)});await anonymous.arrayBuffer();
if(![403,404].includes(anonymous.status))throw Error('Private backup must reject anonymous downloads');
const report={encryptedOffDiskRestoreAccepted:restored.ok,provider:'Liara private object storage',sourceReadOnly:true,productionMutated:false,anonymousStatus:anonymous.status,...summary,archiveBytes:uploaded.bytes,archiveSha256:uploaded.sha256,at:new Date().toISOString()};
await fs.writeFile(path.join(output,'offdisk-backup-acceptance.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
