export function publicationLockConflict(row, expected) {
  return !expected || row.id !== expected.id || row.commit !== expected.commit || row.version !== expected.version;
}

export function classifyBackupNames(files, manualName) {
  if (!manualName || !files.includes(manualName) || !files.includes(manualName + '.json')) throw Error('EXACT_PROTECTED_PAIR_REQUIRED');
  const others = files.filter(name => name !== manualName && name !== manualName + '.json');
  if (others.some(name => !/^daily-[0-9A-Za-z.-]+\.bpaenc(\.json)?$/.test(name) || !others.includes(name.endsWith('.json') ? name.slice(0, -5) : name + '.json'))) {
    throw Error('EXACT_PROTECTED_PAIR_REQUIRED');
  }
  return {protectedPair: true, dailyPairs: others.filter(name => name.endsWith('.bpaenc')).length};
}

export const archiveCheckSource = `async function archiveCheck(input){
 const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),Database=require('better-sqlite3'),constants=require('node:fs').constants;
 const dir='/app/backup-volume/production-backups/full/production',name=input.archiveKey.split('/').pop();
 if(input.archiveKey!=='full/production/'+name||!/^manual-[a-zA-Z0-9._-]+\\.bpaenc$/.test(name)||await fs.realpath(dir)!==dir)throw Error('ARCHIVE_PATH');
 const mounts=(await fs.readFile('/proc/self/mountinfo','utf8')).split('\\n').map(s=>s.split(' '));
 const dataMount=mounts.find(x=>x[4]==='/app/data'),backupMount=mounts.find(x=>x[4]==='/app/backup-volume');
 if(!dataMount||!backupMount||(dataMount[2]===backupMount[2]&&dataMount[3]===backupMount[3]))throw Error('BACKUP_MOUNT_NOT_SEPARATE');
 const publicationLockConflict=${publicationLockConflict.toString()};
 try{const row=JSON.parse(await fs.readFile('/app/data/maintenance/code-only-publication.lock','utf8'));if(publicationLockConflict(row,input.expectedLock))throw Error('EXISTING_REMOTE_LOCK');}catch(e){if(e.code!=='ENOENT')throw e}
 const files=(await fs.readdir(dir)).sort();
 const others=files.filter(f=>f!==name&&f!==name+'.json');
 if(!files.includes(name)||!files.includes(name+'.json')||others.some(f=>!/^daily-[0-9A-Za-z.-]+\\.bpaenc(\\.json)?$/.test(f)||!others.includes(f.endsWith('.json')?f.slice(0,-5):f+'.json')))throw Error('EXACT_PROTECTED_PAIR_REQUIRED');
 const p=path.join(dir,name),s=await fs.open(p,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const a=await s.stat(),meta=await fs.lstat(p+'.json');
  if(!a.isFile()||a.uid!==1000||a.size!==input.bytes||!meta.isFile()||meta.isSymbolicLink()||meta.uid!==1000||meta.size>4096)throw Error('ARCHIVE_STAT_INVALID');
  const side=await fs.readFile(p+'.json'),m=JSON.parse(side),h=crypto.createHash('sha256');for await(const chunk of s.createReadStream({autoClose:false}))h.update(chunk);
  if(h.digest('hex')!==input.sha256||m.sha256!==input.sha256||m.bytes!==input.bytes||m.format!=='bpa-encrypted-full-v1'||crypto.createHash('sha256').update(side).digest('hex')!==input.sidecarSha256)throw Error('ARCHIVE_HASH_CHANGED');
  const db=new Database('/app/data/runtime/erp.sqlite',{readonly:true,fileMustExist:true});
  try{
   const entry=db.prepare('SELECT kind,object_key AS archiveKey,bytes,sha256 FROM full_backup_artifacts WHERE id=?').get(input.id);
   if(entry?.kind!=='manual'||entry.archiveKey!==input.archiveKey||entry.bytes!==input.bytes||entry.sha256!==input.sha256)throw Error('MANUAL_INDEX_CHANGED');
   const volume=await fs.statfs('/app/backup-volume');
   return {verified:true,pairs:1,dailyPairs:others.length/2,sameIndex:true,backupFreeBytes:volume.bavail*volume.bsize,archiveBytes:a.size,archiveSha256:input.sha256,mountsSeparate:true,noPublicationLock:true};
  }finally{db.close();}
 }finally{await s.close();}
}`;

export function archiveCheckCommand(input) {
  return `(${archiveCheckSource})(${JSON.stringify(input)}).then(r=>console.log("BPA_RELEASE_RESULT "+JSON.stringify(r))).catch(e=>console.log("BPA_RELEASE_RESULT "+JSON.stringify({verified:false,code:/^[A-Z0-9_]+$/.test(e.message)?e.message:"BACKUP_CHECK_FAILED"})));`;
}
