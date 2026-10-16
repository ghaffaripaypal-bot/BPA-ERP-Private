import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
let SeparateDiskBackupStore,requireSeparateMount;
try{({SeparateDiskBackupStore,requireSeparateMount}=await import('../deployment/node-host/disk-backups.mjs'));}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}

test('backup requires a distinct mounted volume, including when volumes share a filesystem device',{skip:!requireSeparateMount&&'Install node-host dependencies'},async()=>{
 const mounts=`1 0 0:1 / / rw - overlay overlay rw\n2 1 0:2 /volume-one ${path.resolve('/app/data')} rw - ceph ceph rw\n3 1 0:2 /volume-two ${path.resolve('/app/backup-volume')} rw - ceph ceph rw`;
 assert.equal((await requireSeparateMount('/app/data','/app/backup-volume',mounts)).separateMounts,true);
 await assert.rejects(requireSeparateMount('/app/data','/app/backup-volume',mounts.replace('/volume-two','/volume-one')),/SEPARATE_VOLUME_REQUIRED/);
 await assert.rejects(requireSeparateMount('/app/data','/not-mounted',mounts),/SEPARATE_VOLUME_REQUIRED/);
});

test('second disk verifies downloaded bytes, detects corruption, refuses overwrite and preserves protected snapshots during retention',{skip:!SeparateDiskBackupStore&&'Install node-host dependencies'},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-disk-backup-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const file=path.join(root,'encrypted.bpaenc');await fs.writeFile(file,'synthetic encrypted test bytes');
 const store=new SeparateDiskBackupStore(path.join(root,'backups'));
 assert.throws(()=>store.target('full/production/../escape.bpaenc'),/KEY_INVALID/);
 for(let day=1;day<=9;day++)await store.upload(file,`full/production/daily-2026-10-${String(day).padStart(2,'0')}T21-00-00.000Z.bpaenc`);
 const key='full/production/precutover-protected.bpaenc',receipt=await store.upload(file,key);
 await assert.rejects(store.upload(file,key),{code:'EEXIST'});
 const downloaded=path.join(root,'download.bpaenc');assert.equal((await store.download(key,downloaded)).sha256,receipt.sha256);
 assert.deepEqual(await fs.readFile(file),await fs.readFile(downloaded));
 assert.equal((await store.retain('full/production/',7)).deleted,2);
 assert.equal((await fs.stat(store.target(key))).isFile(),true);
 for(let day=1;day<=4;day++)await store.upload(file,`full/production/predeploy-2026-10-0${day}T21-00-00.000Z.bpaenc`);
 assert.equal((await store.retainPredeployment(3)).deleted,1);
 assert.equal((await fs.stat(store.target(key))).isFile(),true);
 await fs.appendFile(store.target(key),'corruption');
 await assert.rejects(store.download(key,path.join(root,'bad.bpaenc')),/HASH_MISMATCH/);
});
