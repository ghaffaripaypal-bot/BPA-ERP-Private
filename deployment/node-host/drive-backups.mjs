// Second destination only: encrypted archives; no ERP tables, keys or plaintext.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createReadStream,createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import {fileDigest} from './cloud-backups.mjs';
const api='https://www.googleapis.com/drive/v3/files';
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{10,200}$/.test(value);
export function createManualBackupDriveCopier({copy}){
 let active=false;
 return {async copy(item){if(active)throw Error('DRIVE_BACKUP_COPY_BUSY');active=true;try{return await copy(item);}finally{active=false;}}};
}
export function createConfiguredManualBackupDrive({config,store,directory}){
 let replica;try{replica=new GoogleDriveBackupStore(config);}catch{return undefined;}
 return createManualBackupDriveCopier({copy:item=>copyExistingBackupToDrive({store,replica,item,directory})});
}
// Explicit manual copy of an indexed primary archive. No snapshot, retention,
// scheduler receipts or production data are changed by this operation.
export async function copyExistingBackupToDrive({store,replica,item,directory}){
 if(!replica)throw Error('DRIVE_BACKUP_CONFIGURATION_REQUIRED');
 if(!/^full\/production\/[A-Za-z0-9._-]+\.bpaenc$/.test(item?.key||'')||!/^[a-f0-9]{64}$/.test(item?.sha256||'')||!Number.isSafeInteger(item?.bytes)||item.bytes<36)throw Error('DRIVE_BACKUP_PRIMARY_VERIFY_FAILED');
 const working=await fs.mkdtemp(path.join(directory,'manual-drive-'));
 try{
  const primaryFile=path.join(working,'primary.bpaenc'),driveFile=path.join(working,'drive.bpaenc');
  const primary=await store.download(item.key,primaryFile);
  if(primary.sha256!==item.sha256||primary.bytes!==item.bytes||(await fs.stat(primaryFile)).size!==item.bytes||await fileDigest(primaryFile)!==item.sha256)throw Error('DRIVE_BACKUP_PRIMARY_VERIFY_FAILED');
  const uploaded=await replica.upload(primaryFile,item.key);
  if(uploaded.sha256!==item.sha256||uploaded.bytes!==item.bytes)throw Error('DRIVE_BACKUP_HASH_MISMATCH');
  const downloaded=await replica.download(item.key,driveFile);
  if(downloaded.sha256!==item.sha256||downloaded.bytes!==item.bytes||(await fs.stat(driveFile)).size!==item.bytes||await fileDigest(driveFile)!==item.sha256)throw Error('DRIVE_BACKUP_HASH_MISMATCH');
  return {verified:true,bytes:item.bytes,sha256:item.sha256};
 }finally{await fs.rm(working,{recursive:true,force:true});}
}
export class GoogleDriveBackupStore {
 constructor({clientId,clientSecret,refreshToken,folderId,fetchImpl=fetch}){
  if(!clientId||!clientSecret||!refreshToken||!validId(folderId))throw Error('DRIVE_BACKUP_CONFIGURATION_REQUIRED');
  Object.assign(this,{clientId,clientSecret,refreshToken,folderId,fetch:fetchImpl});
 }
 async token(){
  if(this.accessToken&&this.expiresAt>Date.now()+60000)return this.accessToken;
  const response=await this.fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:this.clientId,client_secret:this.clientSecret,refresh_token:this.refreshToken,grant_type:'refresh_token'}),signal:AbortSignal.timeout(30000),redirect:'error'});
  if(!response.ok)throw Error('DRIVE_BACKUP_AUTH_FAILED');
  const data=await response.json();if(!data.access_token)throw Error('DRIVE_BACKUP_AUTH_FAILED');
  this.accessToken=data.access_token;this.expiresAt=Date.now()+Number(data.expires_in||300)*1000;return this.accessToken;
 }
 async request(url,options={}){
  const parsed=new URL(url);if(parsed.protocol!=='https:'||parsed.hostname!=='www.googleapis.com')throw Error('DRIVE_BACKUP_ENDPOINT_INVALID');
  const response=await this.fetch(url,{...options,headers:{...options.headers,Authorization:'Bearer '+await this.token()},signal:AbortSignal.timeout(10*60*1000),redirect:'error'});
  if(!response.ok)throw Error('DRIVE_BACKUP_REQUEST_FAILED_'+response.status);return response;
 }
 filename(key){if(!/^full\/production\/[A-Za-z0-9._-]+\.bpaenc$/.test(key))throw Error('BACKUP_OBJECT_KEY_INVALID');return key.split('/').pop();}
 async listing(){
  const rows=[];let pageToken;
  do{
   const query=new URLSearchParams({q:`'${this.folderId}' in parents and trashed = false and appProperties has { key='bpaBackup' and value='v1' }`,fields:'nextPageToken,files(id,name,size,appProperties)',pageSize:'1000'});if(pageToken)query.set('pageToken',pageToken);
   const data=await (await this.request(api+'?'+query)).json();rows.push(...(data.files||[]));pageToken=data.nextPageToken;
  }while(pageToken);
  return rows;
 }
 async upload(file,key){
  const name=this.filename(key),sha256=await fileDigest(file),bytes=(await fs.stat(file)).size;
  const handle=await fs.open(file,'r');try{const magic=Buffer.alloc(8);await handle.read(magic,0,8,0);if(bytes<36||magic.toString()!=='BPAFULL1')throw Error('DRIVE_BACKUP_ENCRYPTED_ARCHIVE_REQUIRED');}finally{await handle.close();}
  const existing=(await this.listing()).filter(row=>row.name===name);
  if(existing.length>1)throw Error('DRIVE_BACKUP_DUPLICATE_NAME');
  if(existing.length){if(existing[0].appProperties?.sha256!==sha256||Number(existing[0].size)!==bytes)throw Error('DRIVE_BACKUP_EXISTING_MISMATCH');return {key,id:existing[0].id,sha256,bytes};}
  const response=await this.request('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,appProperties',{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/octet-stream','X-Upload-Content-Length':String(bytes)},body:JSON.stringify({name,parents:[this.folderId],appProperties:{bpaBackup:'v1',sha256}})});
  const location=response.headers.get('location');if(!location)throw Error('DRIVE_BACKUP_UPLOAD_SESSION_MISSING');
  const stream=createReadStream(file);let data;
  try{data=await (await this.request(location,{method:'PUT',headers:{'Content-Type':'application/octet-stream','Content-Length':String(bytes)},body:stream,duplex:'half'})).json();}finally{stream.destroy();}
  if(!validId(data.id))throw Error('DRIVE_BACKUP_FILE_ID_INVALID');
  return {key,id:data.id,sha256,bytes};
 }
 async download(key,file){
  const name=this.filename(key),matches=(await this.listing()).filter(row=>row.name===name);
  if(matches.length!==1||!validId(matches[0].id))throw Error('DRIVE_BACKUP_FILE_NOT_UNIQUE');
  const row=matches[0],sha256=row.appProperties?.sha256;
  if(!/^[a-f0-9]{64}$/.test(sha256||''))throw Error('DRIVE_BACKUP_HASH_MISSING');
  const response=await this.request(api+'/'+row.id+'?alt=media');
  await pipeline(Readable.fromWeb(response.body),createWriteStream(file,{flags:'wx',mode:0o600}));
  if((await fs.stat(file)).size!==Number(row.size)||await fileDigest(file)!==sha256)throw Error('DRIVE_BACKUP_HASH_MISMATCH');
  return {key,id:row.id,sha256,bytes:Number(row.size)};
 }
 async retain(prefix,keep=30){
  if(prefix!=='full/production/')throw Error('BACKUP_RETENTION_PREFIX_INVALID');
  const rows=(await this.listing()).filter(row=>/^daily-[0-9TZ._-]+\.bpaenc$/.test(row.name)).sort((a,b)=>b.name.localeCompare(a.name));
  for(const row of rows.slice(Math.max(1,keep))){if(!validId(row.id))throw Error('DRIVE_BACKUP_FILE_ID_INVALID');await this.request(api+'/'+row.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})});}
  return {kept:Math.min(rows.length,Math.max(1,keep)),trashed:Math.max(0,rows.length-Math.max(1,keep))};
 }
}
