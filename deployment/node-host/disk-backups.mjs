// Encrypted backups on a second, independently mounted Liara disk; no added service.
import fs from 'node:fs/promises';
import path from 'node:path';
import {constants} from 'node:fs';
import {fileDigest,retainVerifiedDailyArchives} from './cloud-backups.mjs';
export async function requireSeparateMount(data,backup,mountInfo){
 const text=mountInfo??await fs.readFile('/proc/self/mountinfo','utf8');
 const mounts=text.trim().split('\n').map(line=>{const parts=line.split(' ');return {device:parts[2],root:parts[3],target:parts[4]?.replace(/\\040/g,' ')};});
 const source=mounts.find(item=>item.target===path.resolve(data)),destination=mounts.find(item=>item.target===path.resolve(backup));
 if(!source||!destination||(source.device===destination.device&&source.root===destination.root))throw Error('BACKUP_SEPARATE_VOLUME_REQUIRED');
 return {separateMounts:true};
}
export class SeparateDiskBackupStore {
 constructor(directory){if(!path.isAbsolute(directory))throw Error('Absolute backup directory required');this.directory=path.resolve(directory);}
 async read(key){const target=this.target(key),stat=await fs.lstat(target);if(!stat.isFile()||stat.isSymbolicLink())throw Error('BACKUP_OBJECT_INVALID');return fs.readFile(target);}
 async size(key){
  try{
   const stat=await fs.lstat(this.target(key));
   if(!stat.isFile()||stat.isSymbolicLink())throw Error('BACKUP_OBJECT_INVALID');
   return stat.size;
  }catch(error){if(error.code==='ENOENT')return null;throw error;}
 }
 target(key){if(!/^full\/(?:copy|production)\/[a-zA-Z0-9._-]+\.bpaenc$/.test(key))throw Error('BACKUP_OBJECT_KEY_INVALID');const file=path.resolve(this.directory,...key.split('/'));if(!file.startsWith(this.directory+path.sep))throw Error('BACKUP_OBJECT_KEY_INVALID');return file;}
 async assertUploadCapacity(bytes){
  await fs.mkdir(this.directory,{recursive:true,mode:0o700});
  const info=await fs.statfs(this.directory,{bigint:true});
  if(info.bavail*info.bsize<BigInt(bytes)+info.bsize)throw Object.assign(Error('BACKUP_VOLUME_FULL'),{code:'ENOSPC'});
 }
 async upload(file,key){
  const target=this.target(key),sha256=await fileDigest(file),bytes=(await fs.stat(file)).size;
  await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
  await fs.copyFile(file,target,constants.COPYFILE_EXCL);await fs.chmod(target,0o600);
  await fs.writeFile(target+'.json',JSON.stringify({sha256,bytes,format:'bpa-encrypted-full-v1'}),{flag:'wx',mode:0o600});
  if(await fileDigest(target)!==sha256)throw Error('BACKUP_DISK_HASH_MISMATCH');
  return {key,sha256,bytes};
 }
 async download(key,file){
  const target=this.target(key),metadata=JSON.parse(await fs.readFile(target+'.json','utf8'));
  if(!/^[a-f0-9]{64}$/.test(metadata.sha256)||await fileDigest(target)!==metadata.sha256)throw Error('BACKUP_DISK_HASH_MISMATCH');
  await fs.copyFile(target,file,constants.COPYFILE_EXCL);await fs.chmod(file,0o600);
  if(await fileDigest(file)!==metadata.sha256)throw Error('BACKUP_DISK_HASH_MISMATCH');
  return metadata;
 }
 async retain(prefix,keep=7,archives){
  if(!['full/copy/','full/production/'].includes(prefix))throw Error('BACKUP_RETENTION_PREFIX_INVALID');
  if(archives)return retainVerifiedDailyArchives(prefix,keep,archives,async receipt=>{
   const target=this.target(receipt.key);
   try{
    const file=await fs.lstat(target),sidecar=await fs.lstat(target+'.json');
    if(!file.isFile()||file.size!==receipt.bytes||!sidecar.isFile()||sidecar.size>4096)return false;
    const metadata=JSON.parse(await fs.readFile(target+'.json','utf8'));
    return metadata?.format==='bpa-encrypted-full-v1'&&metadata.bytes===receipt.bytes&&metadata.sha256===receipt.sha256&&await fileDigest(target)===receipt.sha256;
   }catch(error){if(error.code==='ENOENT'||error instanceof SyntaxError)return false;throw error;}
  },async key=>{
   const target=this.target(key);
   await fs.unlink(target);
   await fs.unlink(target+'.json');
  });
  const directory=path.join(this.directory,...prefix.split('/'));
  const names=(await fs.readdir(directory)).filter(name=>/^daily-[0-9TZ._-]+\.bpaenc$/.test(name)).sort().reverse();
  for(const name of names.slice(Math.max(1,keep))){await fs.unlink(path.join(directory,name));await fs.unlink(path.join(directory,name+'.json'));}
  return {kept:Math.min(names.length,Math.max(1,keep)),deleted:Math.max(0,names.length-Math.max(1,keep))};
 }
 async retainPredeployment(keep=3){
  const directory=path.join(this.directory,'full','production');
  const names=(await fs.readdir(directory)).filter(name=>/^predeploy-[0-9TZ._-]+\.bpaenc$/.test(name)).sort().reverse();
  for(const name of names.slice(Math.max(1,keep))){await fs.unlink(path.join(directory,name));await fs.unlink(path.join(directory,name+'.json'));}
  return {kept:Math.min(names.length,Math.max(1,keep)),deleted:Math.max(0,names.length-Math.max(1,keep))};
 }
}

// Accepted publication receipts live on the runtime disk, not in the backup store.
export async function readBackupReceiptCatalog(directory){
 let names;try{names=await fs.readdir(directory);}catch(e){if(e.code==='ENOENT')return[];throw e;}
 const result=[];
 // Canonical semantic versions only; numeric prerelease identifiers cannot have leading zeroes.
 const receiptName=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?\.json$/;
 for(const name of names.filter(n=>receiptName.test(n))){
  const target=path.join(directory,name),stat=await fs.lstat(target);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)continue;
  let r;try{r=JSON.parse(await fs.readFile(target,'utf8'));}catch{continue;}
  if(!r||typeof r!=='object'||Array.isArray(r)||typeof r.version!=='string'||typeof r.at!=='string')continue;
  const b=r.backup;if(!b||typeof b!=='object'||Array.isArray(b)||typeof b.key!=='string'||typeof b.sha256!=='string'||r.verified!==true||r.version+'.json'!==name||b.restored!==true||!/^full\/production\/predeploy-[a-zA-Z0-9._-]+\.bpaenc$/.test(b.key)||!Number.isSafeInteger(b.bytes)||b.bytes<=0||!/^[a-f0-9]{64}$/.test(b.sha256)||!Number.isFinite(Date.parse(r.at)))continue;
  result.push({id:'RELEASE-'+r.version.replaceAll('.','_'),kind:'predeployment',fileName:b.key,bytes:b.bytes,sha256:b.sha256,createdAt:r.at,tableCount:b.tables??0,recordCount:b.rows??0,objectCount:b.objects??0,downloadAvailable:true});
 }
 return result.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||(a.id<b.id?1:a.id>b.id?-1:0)).slice(0,100);
}
