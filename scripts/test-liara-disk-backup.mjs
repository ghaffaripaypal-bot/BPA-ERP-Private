// No paid storage: exercise the two existing volumes, then restore an encrypted
// copy downloaded through the authenticated official exec channel on this PC.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {restoreEncryptedBackup,fileDigest} from '../deployment/node-host/cloud-backups.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const execute=file=>new Promise((resolve,reject)=>{const child=spawn(process.execPath,[path.join(root,'scripts/liara-copy-exec.mjs'),file],{cwd:root,stdio:'inherit',windowsHide:true});child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(Error('Private backup acceptance exec failed')));});
const script=path.join(output,'remote-backup-acceptance.private.cjs');
await fs.writeFile(script,`(async()=>{
 const fs=require('node:fs/promises'),path=require('node:path'),{randomBytes}=require('node:crypto');
 const {SqliteBinding}=await import('/app/sqlite.mjs'),{FileBucket}=await import('/app/files.mjs'),{OperationBarrier}=await import('/app/barrier.mjs');
 const {createFullBackup}=await import('/app/backup.mjs'),{packEncryptedBackup,restoreEncryptedBackup}=await import('/app/cloud-backups.mjs');
 const {requireSeparateMount,SeparateDiskBackupStore}=await import('/app/disk-backups.mjs');
 await requireSeparateMount('/app/data','/app/secondary');
 const keyFile='/app/data/migration-backup-key.private.json';let encryptionKey;
 try{({encryptionKey}=JSON.parse(await fs.readFile(keyFile,'utf8')));}catch(error){if(error.code!=='ENOENT')throw error;encryptionKey=randomBytes(32).toString('base64');await fs.writeFile(keyFile,JSON.stringify({encryptionKey}),{flag:'wx',mode:0o600});}
 const work='/app/secondary/backup-acceptance-'+Date.now();await fs.mkdir(work,{mode:0o700});
 const db=new SqliteBinding('/app/data/runtime/erp.sqlite',{readonly:true}),bucket=new FileBucket('/app/data/runtime/objects');let summary;
 try{summary=await createFullBackup({db,bucket,barrier:new OperationBarrier(),directory:path.join(work,'snapshot')});}finally{db.close();}
 const archive=path.join(work,'full.bpaenc');await packEncryptedBackup(path.join(work,'snapshot'),archive,encryptionKey);
 const store=new SeparateDiskBackupStore('/app/secondary/backup-acceptance-archives'),key='full/copy/acceptance-'+Date.now()+'.bpaenc',receipt=await store.upload(archive,key);
 const downloaded=path.join(work,'downloaded.bpaenc');await store.download(key,downloaded);
 const restored=await restoreEncryptedBackup(downloaded,path.join(work,'restored'),encryptionKey,receipt.sha256);
 console.log('BPA_COPY_RESULT '+JSON.stringify({encryptedOffDiskRestoreAccepted:restored.ok,separateMounts:true,...summary,...receipt,encryptionKey,remoteArchive:store.target(key)}));
})().catch(error=>{console.error('BPA_COPY_FAILURE '+error.message);process.exitCode=1;});`,{mode:0o600});
await execute(script);
const raw=await fs.readFile(script.replace(/\.cjs$/,'.result.txt'),'utf8');
const result=JSON.parse(raw.match(/BPA_COPY_RESULT (\{[^\r\n]+\})/)?.[1]||'null');
if(!result?.encryptedOffDiskRestoreAccepted||!result.separateMounts||!/^\/app\/secondary\/backup-acceptance-archives\/full\/copy\/acceptance-[0-9]+\.bpaenc$/.test(result.remoteArchive)||!/^\w{64}$/.test(result.sha256))throw Error('Complete remote restore acceptance required');
await fs.writeFile(path.join(output,'backup-settings.private.json'),JSON.stringify({mode:'separate-disk',encryptionKey:result.encryptionKey}),{mode:0o600});
const downloadScript=path.join(output,'remote-backup-download.private.cjs');
await fs.writeFile(downloadScript,`(async()=>{const fs=require('node:fs');const file=${JSON.stringify(result.remoteArchive)};let index=0;for await(const chunk of fs.createReadStream(file,{highWaterMark:48*1024})){if(!process.stdout.write('BPA_BACKUP_CHUNK '+(index++)+' '+chunk.toString('base64')+'\\n'))await new Promise(resolve=>process.stdout.once('drain',resolve));}console.log('BPA_COPY_RESULT '+JSON.stringify({chunks:index}));})().catch(error=>{console.error('BPA_COPY_FAILURE '+error.message);process.exitCode=1;});`,{mode:0o600});
await execute(downloadScript);
const content=await fs.readFile(downloadScript.replace(/\.cjs$/,'.result.txt'),'utf8'),matches=[...content.matchAll(/BPA_BACKUP_CHUNK (\d+) ([A-Za-z0-9+/=]+)/g)];
const completion=JSON.parse(content.match(/BPA_COPY_RESULT (\{[^\r\n]+\})/)?.[1]||'null');
if(!completion||completion.chunks!==matches.length||matches.some((item,index)=>Number(item[1])!==index))throw Error('Downloaded backup chunks are incomplete');
const local=path.join(output,'offinstance-local-'+Date.now());await fs.mkdir(local,{mode:0o700});
const archive=path.join(local,'full.bpaenc');await fs.writeFile(archive,Buffer.concat(matches.map(item=>Buffer.from(item[2],'base64'))),{flag:'wx',mode:0o600});
if(await fileDigest(archive)!==result.sha256)throw Error('Downloaded off-instance backup hash mismatch');
const restored=await restoreEncryptedBackup(archive,path.join(local,'restored'),result.encryptionKey,result.sha256);
const {encryptionKey,remoteArchive,...safe}=result;
const report={...safe,offInstanceLocalCopyAccepted:restored.ok,provider:'Existing Liara disks plus private local Windows copy',automaticOffInstanceBackup:false,addedPaidService:false,productionMutated:false,localDirectory:path.basename(local),at:new Date().toISOString()};
await fs.writeFile(path.join(output,'offdisk-backup-acceptance.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
