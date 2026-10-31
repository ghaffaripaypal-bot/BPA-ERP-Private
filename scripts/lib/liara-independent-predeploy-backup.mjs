import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileDigest,restoreEncryptedBackup} from '../../deployment/node-host/cloud-backups.mjs';

const chunkSize=384*1024;
const fail=code=>{throw Error('INDEPENDENT_BACKUP_'+code);};
const count=value=>Number.isSafeInteger(value)&&value>=0;
function metadata(value){
 if(!value||value.restored!==true||typeof value.key!=='string'||!/^full\/production\/predeploy-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z\.bpaenc$/.test(value.key))fail('METADATA_INVALID');
 const iso=value.key.slice('full/production/predeploy-'.length,-'.bpaenc'.length).replace(/T(\d{2})-(\d{2})-(\d{2})/,'T$1:$2:$3'),date=new Date(iso);
 if(!Number.isFinite(date.getTime())||date.toISOString()!==iso||typeof value.sha256!=='string'||!/^[a-f0-9]{64}$/.test(value.sha256)||!count(value.bytes)||value.bytes<=0||value.bytes>4*1024**3||!count(value.tables)||value.tables===0||!count(value.rows)||!count(value.objects))fail('METADATA_INVALID');
 return {key:value.key,sha256:value.sha256,bytes:value.bytes,tables:value.tables,rows:value.rows,objects:value.objects};
}
function chunkScript(backup,offset,length){
 // createReleaseRemote quotes the entire script. All embedded values here are
 // independently validated identities or bounded integer offsets, never secrets.
 return `(async()=>{const fs=require('node:fs/promises'),key=${JSON.stringify(backup.key)},file=${JSON.stringify('/app/backup-volume/production-backups/'+backup.key)},offset=${offset},length=${length},handle=await fs.open(file,'r');try{const stat=await handle.stat();if(!stat.isFile()||stat.size!==${backup.bytes})throw Error('BACKUP_CHUNK_SOURCE_CHANGED');const buffer=Buffer.alloc(length);let bytes=0;while(bytes<length){const read=await handle.read(buffer,bytes,length-bytes,offset+bytes);if(!read.bytesRead)throw Error('BACKUP_CHUNK_INCOMPLETE');bytes+=read.bytesRead;}console.log('BPA_RELEASE_RESULT '+JSON.stringify({key,offset,totalBytes:stat.size,bytes,body:buffer.toString('base64')}));}finally{await handle.close();}})().catch(()=>{process.exitCode=1;});`;
}
function decodeChunk(result,backup,offset,length){
 if(!result||result.key!==backup.key||result.offset!==offset||result.totalBytes!==backup.bytes||result.bytes!==length||typeof result.body!=='string'||result.body.length!==Math.ceil(length/3)*4||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(result.body))fail('CHUNK_INVALID');
 const bytes=Buffer.from(result.body,'base64');if(bytes.length!==length||bytes.toString('base64')!==result.body)fail('CHUNK_INVALID');return bytes;
}

/** Read an already verified predeploy archive; no remote backup creation, writes or site changes. */
export async function downloadAndVerifyPredeployBackup({backup,remote,encryptionKey,directory}){
 const expected=metadata(backup);
 if(typeof remote!=='function'||typeof directory!=='string'||!directory.trim())fail('INPUT_INVALID');
 if(typeof encryptionKey!=='string'||Buffer.from(encryptionKey,'base64').length!==32||Buffer.from(encryptionKey,'base64').toString('base64')!==encryptionKey)fail('ENCRYPTION_KEY_INVALID');
 const base=path.resolve(directory);await fs.mkdir(base,{recursive:true,mode:0o700});
 const working=await fs.mkdtemp(path.join(base,'independent-predeploy-'));await fs.chmod(working,0o700);
 const archive=path.join(working,'production-full.bpaenc'),restoredDirectory=path.join(working,'restored'),logFile=path.join(working,'independent-proof.json');
 const handle=await fs.open(archive,'wx',0o600);let next=0,failure=null;
 const worker=async()=>{
  while(!failure){const offset=next*chunkSize;if(offset>=expected.bytes)return;next++;const length=Math.min(chunkSize,expected.bytes-offset);
   try{let result;try{result=await remote(chunkScript(expected,offset,length));}catch{fail('TRANSFER_FAILED');}
    const bytes=decodeChunk(result,expected,offset,length);let written=0;
    while(written<length){const result=await handle.write(bytes,written,length-written,offset+written);if(!result.bytesWritten)fail('WRITE_INCOMPLETE');written+=result.bytesWritten;}
   }catch(error){failure??=error;return;}
  }
 };
 // Each worker holds only its own bounded chunk. Wait for both in-flight reads
 // before closing the file, including when the other worker rejects a chunk.
 try{await Promise.all([worker(),worker()]);if(failure)throw failure;await handle.sync();}finally{await handle.close();}
 if((await fs.stat(archive)).size!==expected.bytes)fail('SIZE_MISMATCH');
 if(await fileDigest(archive)!==expected.sha256)fail('HASH_MISMATCH');
 let verified;try{verified=await restoreEncryptedBackup(archive,restoredDirectory,encryptionKey,expected.sha256);}catch{fail('RESTORE_FAILED');}
 const manifest=JSON.parse(await fs.readFile(path.join(restoredDirectory,'manifest.private.json'),'utf8'));
 if(verified?.ok!==true||!Array.isArray(manifest.tables)||!Array.isArray(manifest.objects)||manifest.tables.some(table=>!count(table.rows))||verified.tables!==expected.tables||verified.objects!==expected.objects||manifest.tables.length!==expected.tables||manifest.objects.length!==expected.objects||manifest.tables.reduce((sum,table)=>sum+table.rows,0)!==expected.rows)fail('COUNTER_MISMATCH');
 const proof={format:'bpa-independent-predeploy-v1',independent:true,restored:true,backupKey:expected.key,sha256:expected.sha256,bytes:expected.bytes,tables:expected.tables,rows:expected.rows,objects:expected.objects,at:new Date().toISOString()};
 const log=Buffer.from(JSON.stringify(proof,null,2)+'\n');await fs.writeFile(logFile,log,{flag:'wx',mode:0o600});
 return {proof,archive,restoredDirectory,logFile,logSha256:createHash('sha256').update(log).digest('hex')};
}
