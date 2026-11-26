export function publicationLockConflict(row, expected) {
  return !expected || row.id !== expected.id || row.commit !== expected.commit || row.version !== expected.version;
}

export function classifyBackupNames(files, manualName) {
  const names = new Set(files);
  if (!/^manual-[A-Za-z0-9._-]+\.bpaenc$/.test(manualName) || !names.has(manualName) || names.size !== files.length)
    throw Error('EXACT_PROTECTED_PAIR_REQUIRED');
  for (const name of files) {
    if (!/^(?:manual|daily)-[A-Za-z0-9._-]+\.bpaenc(?:\.json)?$/.test(name) ||
        !names.has(name.endsWith('.json') ? name.slice(0, -5) : name + '.json')) throw Error('EXACT_PROTECTED_PAIR_REQUIRED');
  }
  return {protectedPair: true, dailyPairs: files.filter(name => name.startsWith('daily-') && name.endsWith('.bpaenc')).length};
}

// All visible pairs must match the factory backup writer and its index. Daily
// retention may rotate; every protected manual pair is pinned across the release.
export async function verifyIndexedPairs(fs, path, crypto, constants, dir, index, input, expectedUid) {
  const names = (await fs.readdir(dir)).sort();
  const selected = input.archiveKey.split('/').pop();
  const classification = classifyBackupNames(names, selected);
  const manual = [];
  let selectedSidecar;
  const inspected = [];
  for (const name of names.filter(name => name.endsWith('.bpaenc'))) {
    const key = 'full/production/' + name;
    const kind = name.startsWith('manual-') ? 'manual' : 'daily';
    const matches = index.filter(entry => entry.archiveKey === key);
    if (matches.length !== 1 || matches[0].kind !== kind) throw Error('BACKUP_PAIR_INDEX_INVALID');
    const entry = matches[0];
    if (!Number.isSafeInteger(entry.bytes) || entry.bytes <= 0 || !/^[a-f0-9]{64}$/.test(entry.sha256))
      throw Error('BACKUP_PAIR_INDEX_INVALID');
    const file = path.join(dir, name);
    async function openRegular(filename, expectedBytes) {
      const stat = await fs.lstat(filename);
      if (!stat.isFile() || stat.uid !== expectedUid || stat.nlink !== 1 ||
          (expectedBytes === undefined ? stat.size > 4096 : stat.size !== expectedBytes)) throw Error('ARCHIVE_STAT_INVALID');
      const handle = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
      const opened = await handle.stat();
      if (opened.ino !== stat.ino || opened.dev !== stat.dev || opened.size !== stat.size || !opened.isFile()) {
        await handle.close();
        throw Error('ARCHIVE_STAT_INVALID');
      }
      inspected.push({filename,opened});
      return handle;
    }
    const archive = await openRegular(file, entry.bytes);
    try {
      const receipt = await openRegular(file + '.json');
      try {
        const side = await receipt.readFile(), meta = JSON.parse(side);
        const hash = crypto.createHash('sha256');
        for await (const chunk of archive.createReadStream({autoClose:false})) hash.update(chunk);
        if (hash.digest('hex') !== entry.sha256 || meta.format !== 'bpa-encrypted-full-v1' ||
            meta.bytes !== entry.bytes || meta.sha256 !== entry.sha256) throw Error('ARCHIVE_HASH_CHANGED');
        const sidecarSha256 = crypto.createHash('sha256').update(side).digest('hex');
        if (kind === 'manual') manual.push([entry.id, key, entry.bytes, entry.sha256, sidecarSha256]);
        if (name === selected) {
          if (entry.id !== input.id || key !== input.archiveKey || entry.bytes !== input.bytes || entry.sha256 !== input.sha256 ||
              (input.sidecarSha256 !== undefined && sidecarSha256 !== input.sidecarSha256)) throw Error('MANUAL_INDEX_CHANGED');
          selectedSidecar = sidecarSha256;
        }
      } finally { await receipt.close(); }
    } finally { await archive.close(); }
  }
  if (JSON.stringify((await fs.readdir(dir)).sort()) !== JSON.stringify(names)) throw Error('ARCHIVE_DIRECTORY_CHANGED');
  for (const {filename,opened} of inspected) {
    const now = await fs.lstat(filename);
    if (!now.isFile() || now.dev !== opened.dev || now.ino !== opened.ino || now.uid !== opened.uid ||
        now.nlink !== 1 || now.size !== opened.size || now.mtimeMs !== opened.mtimeMs || now.ctimeMs !== opened.ctimeMs)
      throw Error('ARCHIVE_STAT_CHANGED');
  }
  if (!selectedSidecar || index.filter(e => e.kind === 'manual' && e.archiveKey.startsWith('full/production/')).length !== manual.length)
    throw Error('EXACT_PROTECTED_PAIR_REQUIRED');
  const manualSetSha256 = crypto.createHash('sha256').update(JSON.stringify(manual)).digest('hex');
  if (input.manualSetSha256 !== undefined && input.manualSetSha256 !== manualSetSha256) throw Error('MANUAL_SET_CHANGED');
  return {...classification, sidecarSha256:selectedSidecar, manualSetSha256, manualPairs:manual.length};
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
 const classifyBackupNames=${classifyBackupNames.toString()};
 const verifyIndexedPairs=${verifyIndexedPairs.toString()};
 const db=new Database('/app/data/runtime/erp.sqlite',{readonly:true,fileMustExist:true});
 try{
  const entries=db.prepare("SELECT id,kind,object_key AS archiveKey,bytes,sha256 FROM full_backup_artifacts WHERE object_key LIKE 'full/production/%'").all();
  const verified=await verifyIndexedPairs(fs,path,crypto,constants,dir,entries,input,1000);
  const volume=await fs.statfs('/app/backup-volume');
  return {...verified,verified:true,pairs:1,sameIndex:true,backupFreeBytes:volume.bavail*volume.bsize,archiveBytes:input.bytes,archiveSha256:input.sha256,mountsSeparate:true,noPublicationLock:true};
 }finally{db.close();}
}`;

export function archiveCheckCommand(input) {
  return `(${archiveCheckSource})(${JSON.stringify(input)}).then(r=>console.log("BPA_RELEASE_RESULT "+JSON.stringify(r))).catch(e=>console.log("BPA_RELEASE_RESULT "+JSON.stringify({verified:false,code:/^[A-Z0-9_]+$/.test(e.message)?e.message:"BACKUP_CHECK_FAILED"})));`;
}
