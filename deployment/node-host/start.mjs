// Mounted volumes hide image-time ownership. Prepare only these fixed mount
// roots, then permanently drop privileges before importing any ERP code.
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
export async function prepareMountRoots(filesystem=fs){
 for(const directory of ['/app/data','/app/secondary','/app/backup-volume']){
  let stat;
  try{stat=await filesystem.lstat(directory);}catch(error){if(error.code==='ENOENT'&&directory!=='/app/data')continue;throw error;}
  if(!stat.isDirectory()||stat.isSymbolicLink()||await filesystem.realpath(directory)!==directory)throw Error('UNSAFE_DATA_MOUNT');
  // Never recurse into records or change their ownership during a code release.
  await filesystem.chown(directory,1000,1000);await filesystem.chmod(directory,0o700);
 }
}
export async function dropPrivileges(system=process,filesystem=fs){
 if(system.getuid()===0){await prepareMountRoots(filesystem);system.setgroups([]);system.setgid(1000);system.setuid(1000);}
 if(system.getuid()!==1000||system.getgid()!==1000)throw Error('UNPRIVILEGED_ERP_USER_REQUIRED');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){await dropPrivileges();await import('./server.mjs');}
