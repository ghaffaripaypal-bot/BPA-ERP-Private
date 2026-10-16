// Keep a complete encrypted, independently restored final source backup locally.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {createFullBackup} from '../deployment/node-host/backup.mjs';
import {packEncryptedBackup,restoreEncryptedBackup} from '../deployment/node-host/cloud-backups.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const freeze=JSON.parse(await fs.readFile(path.join(output,'source-freeze.json'),'utf8'));
const stable=JSON.parse(await fs.readFile(path.join(output,'source-stable.json'),'utf8'));
const verified=JSON.parse(await fs.readFile(path.join(output,'snapshot-final/verification-summary.json'),'utf8'));
if(freeze.sourceFrozen!==true||stable.sourceStableAfterDrain!==true||stable.sourceFrozenAt!==freeze.sourceFrozenAt||verified.missingReferences!==0)throw Error('Verified frozen source required');
const directory=path.join(output,'final-local-backup-'+Date.now());await fs.mkdir(directory,{mode:0o700});
const db=new SqliteBinding(path.join(output,'snapshot-final/source.sqlite'),{readonly:true}),bucket=new FileBucket(path.join(output,'snapshot-final/objects'));
let summary;
try{summary=await createFullBackup({db,bucket,directory:path.join(directory,'snapshot'),barrier:new OperationBarrier()});}finally{db.close();}
const settings=JSON.parse(await fs.readFile(path.join(output,'backup-settings.private.json'),'utf8'));
const archive=path.join(directory,'production-precutover.bpaenc'),packed=await packEncryptedBackup(path.join(directory,'snapshot'),archive,settings.encryptionKey);
const restored=await restoreEncryptedBackup(archive,path.join(directory,'verified-restore'),settings.encryptionKey,packed.sha256);
if(summary.tables!==verified.tablesVerified||summary.rows!==verified.rowsVerified||summary.objects!==verified.objectsVerified||!restored.ok)throw Error('Final backup differs from accepted source');
const result={finalSourceBackupAccepted:true,sourceFrozenAt:freeze.sourceFrozenAt,localDirectory:path.basename(directory),...summary,...packed,restored:true,at:new Date().toISOString()};
await fs.writeFile(path.join(output,'final-local-backup.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
