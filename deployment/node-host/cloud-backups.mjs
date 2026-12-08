import fs from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {randomBytes,randomUUID,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import * as tar from 'tar';
import {S3Client,PutObjectCommand,GetObjectCommand,HeadObjectCommand,ListObjectsV2Command,DeleteObjectCommand} from '@aws-sdk/client-s3';
import {verifyFullBackup} from './backup.mjs';
const magic=Buffer.from('BPAFULL1');
const encryptionKey=value=>{const key=Buffer.from(value||'','base64');if(key.length!==32||key.toString('base64')!==value)throw Error('BACKUP_ENCRYPTION_KEY_INVALID');return key;};
export async function fileDigest(file){const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest('hex');}
export async function packEncryptedBackup(directory,archive,keyValue){
 const key=encryptionKey(keyValue),temporary=archive+'.'+randomUUID()+'.tar.gz';
 try{
  await verifyFullBackup(directory);
  await tar.c({cwd:directory,file:temporary,gzip:true,portable:true,strict:true},['erp.sqlite','manifest.private.json','objects']);
  await fs.chmod(temporary,0o600);
  const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);
  await fs.writeFile(archive,Buffer.concat([magic,nonce]),{flag:'wx',mode:0o600});
  await pipeline(createReadStream(temporary),cipher,createWriteStream(archive,{flags:'a',mode:0o600}));
  await fs.appendFile(archive,cipher.getAuthTag());
  return {sha256:await fileDigest(archive),bytes:(await fs.stat(archive)).size};
 }finally{await fs.rm(temporary,{force:true});}
}
export async function restoreEncryptedBackup(archive,target,keyValue,expectedSha){
 const key=encryptionKey(keyValue),stat=await fs.stat(archive);
 if(stat.size<36||stat.size>4*1024**3)throw Error('BACKUP_ARCHIVE_SIZE_INVALID');
 if(expectedSha&&await fileDigest(archive)!==expectedSha)throw Error('BACKUP_ARCHIVE_HASH_MISMATCH');
 try{await fs.access(target);throw Error('BACKUP_RESTORE_TARGET_EXISTS');}catch(error){if(error.code!=='ENOENT')throw error;}
 const temporary=archive+'.'+randomUUID()+'.restore.tar.gz',handle=await fs.open(archive,'r');
 try{
  const header=Buffer.alloc(20),tag=Buffer.alloc(16);await handle.read(header,0,20,0);await handle.read(tag,0,16,stat.size-16);
  if(!header.subarray(0,8).equals(magic))throw Error('BACKUP_ARCHIVE_FORMAT_INVALID');
  const decipher=createDecipheriv('aes-256-gcm',key,header.subarray(8));decipher.setAuthTag(tag);
  await pipeline(createReadStream(archive,{start:20,end:stat.size-17}),decipher,createWriteStream(temporary,{flags:'wx',mode:0o600}));
  let safe=true,total=0;
  await tar.t({file:temporary,strict:true,onentry:entry=>{
   const name=entry.path.replace(/^\.\//,'');total+=entry.size||0;
   if(!['File','Directory'].includes(entry.type)||name.includes('\\')||name.startsWith('/')||name.split('/').includes('..')||!(name==='erp.sqlite'||name==='manifest.private.json'||name==='objects/'||name.startsWith('objects/'))||total>20*1024**3)safe=false;
  }});
  if(!safe)throw Error('BACKUP_ARCHIVE_ENTRY_INVALID');
  await fs.mkdir(target,{mode:0o700});
  await tar.x({file:temporary,cwd:target,strict:true,noChmod:true,preserveOwner:false});
  return await verifyFullBackup(target);
 }finally{await handle.close();await fs.rm(temporary,{force:true});}
}
// The caller orders receipts by verified completion. Missing or damaged files do
// not consume a slot, and untracked archives are never selected for deletion.
export async function retainVerifiedDailyArchives(prefix,keep,archives,matches,remove){
 const limit=Math.max(1,keep);
 let kept=0,deleted=0;
 for(const receipt of archives){
  if(!receipt.key.startsWith(prefix)||!/^daily-[0-9TZ._-]+\.bpaenc$/.test(receipt.key.slice(prefix.length))||
     !Number.isSafeInteger(receipt.bytes)||receipt.bytes<1||!/^[a-f0-9]{64}$/.test(receipt.sha256))continue;
  if(!await matches(receipt))continue;
  if(kept<limit){kept++;continue;}
  await remove(receipt.key);deleted++;
 }
 return {kept,deleted};
}

export class LiaraBackupStore {
 async read(key){if(!/^full\/(?:production|copy)\/[a-zA-Z0-9._-]+\.bpaenc$/.test(key))throw Error('BACKUP_OBJECT_KEY_INVALID');const result=await this.client.send(new GetObjectCommand({Bucket:this.bucket,Key:key}));return Buffer.from(await result.Body.transformToByteArray());}
 async size(key){
  if(!/^full\/(?:production|copy)\/[a-zA-Z0-9._-]+\.bpaenc$/.test(key))throw Error('BACKUP_OBJECT_KEY_INVALID');
  try{
   const object=await this.client.send(new HeadObjectCommand({Bucket:this.bucket,Key:key}),{abortSignal:AbortSignal.timeout(1200)});
   return object.ContentLength;
  }catch(error){if(error.$metadata?.httpStatusCode===404)return null;throw error;}
 }
 constructor(config,{client}={}){
  const endpoint=new URL(config.endpoint);
  if(endpoint.protocol!=='https:'||!/(?:^|\.)(?:liara\.space|liara\.ir)$/.test(endpoint.hostname)||endpoint.username||endpoint.password)throw Error('LIARA_BACKUP_ENDPOINT_REQUIRED');
  if(!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(config.bucket)||!config.accessKeyId||!config.secretAccessKey)throw Error('LIARA_BACKUP_CREDENTIALS_REQUIRED');
  this.bucket=config.bucket;
  this.client=client||new S3Client({endpoint:endpoint.href,region:config.region||'default',forcePathStyle:true,credentials:{accessKeyId:config.accessKeyId,secretAccessKey:config.secretAccessKey},requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED'});
 }
 async upload(file,key){
  if(!/^full\/(?:copy|production)\/[a-zA-Z0-9._-]+\.bpaenc$/.test(key))throw Error('BACKUP_OBJECT_KEY_INVALID');
  const sha256=await fileDigest(file),bytes=(await fs.stat(file)).size;
  await this.client.send(new PutObjectCommand({Bucket:this.bucket,Key:key,Body:createReadStream(file),ContentLength:bytes,ContentType:'application/octet-stream',Metadata:{sha256,format:'bpa-encrypted-full-v1'}}));
  const head=await this.client.send(new HeadObjectCommand({Bucket:this.bucket,Key:key}));
  if(Number(head.ContentLength)!==bytes||head.Metadata?.sha256!==sha256)throw Error('BACKUP_REMOTE_METADATA_MISMATCH');
  return {key,sha256,bytes};
 }
 async download(key,file){
  if(!/^full\/(?:copy|production)\/[a-zA-Z0-9._-]+\.bpaenc$/.test(key))throw Error('BACKUP_OBJECT_KEY_INVALID');
  const object=await this.client.send(new GetObjectCommand({Bucket:this.bucket,Key:key}));
  if(!/^[a-f0-9]{64}$/.test(object.Metadata?.sha256||''))throw Error('BACKUP_REMOTE_HASH_MISSING');
  await pipeline(object.Body,createWriteStream(file,{flags:'wx',mode:0o600}));
  if(await fileDigest(file)!==object.Metadata.sha256)throw Error('BACKUP_REMOTE_HASH_MISMATCH');
  return {sha256:object.Metadata.sha256,bytes:(await fs.stat(file)).size};
 }
 async retain(prefix,keep=7,archives){
  if(!['full/copy/','full/production/'].includes(prefix))throw Error('BACKUP_RETENTION_PREFIX_INVALID');
  if(archives)return retainVerifiedDailyArchives(prefix,keep,archives,async receipt=>{
   try{
    const stored=await this.client.send(new HeadObjectCommand({Bucket:this.bucket,Key:receipt.key}));
    return Number(stored.ContentLength)===receipt.bytes&&stored.Metadata?.sha256===receipt.sha256;
   }catch(error){if(error.$metadata?.httpStatusCode===404)return false;throw error;}
  },key=>this.client.send(new DeleteObjectCommand({Bucket:this.bucket,Key:key})));
  const objects=[];let token;
  do{const page=await this.client.send(new ListObjectsV2Command({Bucket:this.bucket,Prefix:prefix,ContinuationToken:token}));objects.push(...(page.Contents||[]));token=page.IsTruncated?page.NextContinuationToken:undefined;}while(token);
  const daily=objects.filter(item=>/^daily-[0-9TZ._-]+\.bpaenc$/.test(item.Key?.slice(prefix.length)||'')).sort((a,b)=>String(b.Key).localeCompare(String(a.Key)));
  for(const item of daily.slice(Math.max(1,keep)))await this.client.send(new DeleteObjectCommand({Bucket:this.bucket,Key:item.Key}));
  return {kept:Math.min(daily.length,Math.max(1,keep)),deleted:Math.max(0,daily.length-Math.max(1,keep))};
 }
}
