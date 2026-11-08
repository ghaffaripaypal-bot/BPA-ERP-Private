import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {readBackupReceiptCatalog} from '../deployment/node-host/disk-backups.mjs';

async function fixture(t) {
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-release-receipts-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const receipt=version=>({version,verified:true,at:'2026-11-09T00:00:00.000Z',backup:{restored:true,key:'full/production/predeploy-synthetic.bpaenc',sha256:'a'.repeat(64),bytes:500,tables:1,rows:2,objects:0}});
 const write=(name,value)=>fs.writeFile(path.join(directory,name),JSON.stringify(value));
 return {directory,receipt,write};
}

test('receipt catalog accepts current and future valid semantic release versions',async t=>{
 const f=await fixture(t),versions=['0.22.98','0.23.1','0.40.15','1.2.3','10.20.30-rc.1+build.01'];
 for(const version of versions)await f.write(version+'.json',f.receipt(version));
 const rows=await readBackupReceiptCatalog(f.directory);
 assert.deepEqual(rows.map(row=>row.id).sort(),versions.map(version=>'RELEASE-'+version.replaceAll('.','_')).sort());
 assert.ok(rows.every(row=>row.downloadAvailable&&row.sha256==='a'.repeat(64)));
});

test('receipt version expansion preserves canonical names and all verification guards',async t=>{
 const f=await fixture(t);
 for(const version of ['latest','0.40','01.2.3','1.02.3','1.2.03','1.2.3-01','1.2.3-rc..1','1.2.3+','1.2.3+build_1','1.2.3.json.bak'])await f.write(version+'.json',f.receipt(version));
 assert.deepEqual(await readBackupReceiptCatalog(f.directory),[]);
 for(const change of [r=>r.version='0.40.16',r=>r.verified=false,r=>r.backup.restored=false,r=>r.backup.key='../secret',r=>r.backup.bytes=0,r=>r.backup.bytes=1.5,r=>r.backup.sha256='invalid',r=>r.at='invalid']){
  const receipt=f.receipt('0.40.15');change(receipt);await f.write('0.40.15.json',receipt);
  assert.deepEqual(await readBackupReceiptCatalog(f.directory),[]);
 }
 await f.write('0.40.15.json',f.receipt('0.40.15'));
 assert.deepEqual((await readBackupReceiptCatalog(f.directory)).map(row=>row.id),['RELEASE-0_40_15']);
});
