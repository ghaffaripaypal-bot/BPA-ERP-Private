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
 assert.equal(await store.size(key),receipt.bytes);
 assert.equal(await store.size('full/production/not-found.bpaenc'),null);
 await assert.rejects(store.size('full/production/../escape.bpaenc'),/KEY_INVALID/);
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

test('accepted predeployment receipts are listed from local metadata without opening the backup store',async()=>{const{readBackupReceiptCatalog}=await import('../deployment/node-host/disk-backups.mjs');const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-receipt-catalog-'));try{const receipt={version:'0.22.98',verified:true,at:'2026-10-28T10:00:00Z',backup:{restored:true,key:'full/production/predeploy-copy.bpaenc',sha256:'a'.repeat(64),bytes:500,tables:154,rows:34922,objects:24}};await fs.writeFile(path.join(dir,'0.22.98.json'),JSON.stringify(receipt));await fs.writeFile(path.join(dir,'0.22.97.json'),JSON.stringify({...receipt,version:'0.22.97',verified:false}));const rows=await readBackupReceiptCatalog(dir);assert.equal(rows.length,1);assert.equal(rows[0].kind,'predeployment');assert.equal(rows[0].bytes,500);assert.equal(rows[0].downloadAvailable,true);}finally{await fs.rm(dir,{recursive:true,force:true});}});


test('accepted0231 receipt remains downloadable while unverified and unrelated release metadata stay excluded',async()=>{
 const {readBackupReceiptCatalog}=await import('../deployment/node-host/disk-backups.mjs'),dir=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-receipt-0231-'));
 try{const receipt={version:'0.23.1',verified:true,at:'2026-10-29T15:00:00Z',backup:{restored:true,key:'full/production/predeploy-copy.bpaenc',sha256:'a'.repeat(64),bytes:500,tables:168,rows:36377,objects:24}};
 for(const version of ['0.23.1','0.22.100','0.23.2','0.24.1'])await fs.writeFile(path.join(dir,version+'.json'),JSON.stringify({...receipt,version,verified:['0.23.1','0.22.100'].includes(version)}));
 let rows=await readBackupReceiptCatalog(dir);assert.deepEqual(rows.map(r=>r.id).sort(),['RELEASE-0_22_100','RELEASE-0_23_1']);assert.equal(rows.find(r=>r.id==='RELEASE-0_23_1').downloadAvailable,true);
 for(const change of [r=>r.verified=false,r=>r.backup.restored=false,r=>r.version='0.23.2',r=>r.backup.sha256='invalid']){const invalid=structuredClone(receipt);change(invalid);await fs.writeFile(path.join(dir,'0.23.1.json'),JSON.stringify(invalid));rows=await readBackupReceiptCatalog(dir);assert.deepEqual(rows.map(r=>r.id),['RELEASE-0_22_100']);}
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
