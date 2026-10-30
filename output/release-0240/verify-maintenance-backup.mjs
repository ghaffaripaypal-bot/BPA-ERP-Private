// Operator step: independently restore the EXACT maintenance backup before CLI deployment.
// No production database write; reads an immutable encrypted backup only.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {remote} from './remote.mjs';
import {validateBackup} from '../../scripts/lib/liara-release-intent.mjs';
import {liaraApi,liaraToken,liaraApp} from '../../scripts/lib/liara-api.mjs';
import {fileDigest,restoreEncryptedBackup} from '../../deployment/node-host/cloud-backups.mjs';
import {treeHashes} from './ops-common.mjs';
const out=path.dirname(fileURLToPath(import.meta.url));
const result=JSON.parse(await fs.readFile(path.join(out,'maintenance-backup-server.json'),'utf8'));
validateBackup(result);assert.equal(Number.isSafeInteger(result.bytes)&&result.bytes>0,true);
const size=384*1024,parts=new Array(Math.ceil(result.bytes/size));let next=0,finished=0;
async function worker(){while(next<parts.length){const index=next++,offset=index*size;
 const chunk=await remote(`(async()=>{const fs=require('node:fs/promises'),p=${JSON.stringify('/app/backup-volume/production-backups/'+result.key)},s=await fs.lstat(p);if(!s.isFile()||s.isSymbolicLink())throw Error('ARCHIVE_FILE');const f=await fs.open(p,'r');try{const buf=Buffer.alloc(${size}),r=await f.read(buf,0,buf.length,${offset});console.log('BPA_RELEASE_RESULT '+JSON.stringify({offset:${offset},bytes:(await f.stat()).size,body:buf.subarray(0,r.bytesRead).toString('base64')}));}finally{await f.close();}})()`);
 const body=Buffer.from(chunk.body,'base64');assert.equal(chunk.offset,offset);assert.equal(chunk.bytes,result.bytes);assert.equal(body.length,Math.min(size,result.bytes-offset));parts[index]=body;
 if(++finished%10===0||finished===parts.length)console.log(JSON.stringify({downloadedChunks:finished,total:parts.length}));
}}
await Promise.all([worker(),worker()]);
const directory=path.join(out,'independent-'+Date.now());await fs.mkdir(directory,{mode:0o700});
const archive=path.join(directory,'production-full.bpaenc');await fs.writeFile(archive,Buffer.concat(parts),{flag:'wx',mode:0o600});
assert.equal(await fileDigest(archive),result.sha256,'Independent full archive hash');
const {project}=await liaraApi(await liaraToken())('/v1/projects/'+liaraApp);
const encryptionKey=project.envs.find(e=>e.key==='BPA_BACKUP_ENCRYPTION_KEY')?.value;assert.ok(encryptionKey,'Existing restore key required');
const restoredDirectory=path.join(directory,'restored');
const restored=await restoreEncryptedBackup(archive,restoredDirectory,encryptionKey,result.sha256);
assert.equal(restored.ok,true);assert.equal(restored.tables,result.tables);assert.equal(restored.objects,result.objects);
const restoredFiles=await treeHashes(restoredDirectory);
const proof={...result,independentRestore:true,archive,restoredDirectory,restoredFiles,verifiedAt:new Date().toISOString()};
await fs.writeFile(path.join(out,'maintenance-backup-verified.json'),JSON.stringify(proof,null,2),{mode:0o600});
console.log(JSON.stringify({independentRestore:true,sha256:result.sha256,tables:result.tables,rows:result.rows,objects:result.objects,sourceKey:result.key}));
