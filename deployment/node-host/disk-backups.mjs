// Encrypted backups on a second, independently mounted Liara disk; no added service.
import fs from 'node:fs/promises';
import path from 'node:path';
import {constants} from 'node:fs';
import {fileDigest} from './cloud-backups.mjs';
export async function requireSeparateMount(data,backup,mountInfo){
 const text=mountInfo??await fs.readFile('/proc/self/mountinfo','utf8');
 const mounts=text.trim().split('\n').map(line=>{const parts=line.split(' ');return {device:parts[2],root:parts[3],target:parts[4]?.replace(/\\040/g,' ')};});
 const source=mounts.find(item=>item.target===path.resolve(data)),destination=mounts.find(item=>item.target===path.resolve(backup));
 if(!source||!destination||(source.device===destination.device&&source.root===destination.root))throw Error('BACKUP_SEPARATE_VOLUME_REQUIRED');
 return {separateMounts:true};
}
export class SeparateDiskBackupStore {
 constructor(directory){if(!path.isAbsolute(directory))throw Error('Absolute backup directory required');this.directory=path.resolve(directory);}
 target(key){if(!/^full\/(?:copy|production)\/[a-zA-Z0-9._-]+\.bpaenc$/.test(key))throw Error('BACKUP_OBJECT_KEY_INVALID');const file=path.resolve(this.directory,...key.split('/'));if(!file.startsWith(this.directory+path.sep))throw Error('BACKUP_OBJECT_KEY_INVALID');return file;}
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
 async retain(prefix,keep=7){
  if(!['full/copy/','full/production/'].includes(prefix))throw Error('BACKUP_RETENTION_PREFIX_INVALID');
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
