/* eslint-disable @typescript-eslint/no-require-imports -- backup capture functions are serialized and run inside the live host, where require is the available loader */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {loadCandidate, parseReleaseMessage} from './lib/identity.mjs';
import {createContext} from './lib/context.mjs';
import {privateDirectory, verifyLinuxPrivateFile, verifyPrivate} from './lib/private-backup.mjs';
import {captureOnlineSnapshot} from './lib/online-snapshot.mjs';
import {readJson, writeExclusive, assert, remoteCall} from './lib/io.mjs';
import {publicationBaseline} from './lib/failed-build-recovery.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');

const captureRemote = async (input, captureOnline) => {
  if (process.getuid() === 0) { process.setgroups([]); process.setgid(1000); process.setuid(1000); }
  if (process.getuid() !== 1000 || process.getgid() !== 1000) throw Error('RUNTIME_BACKUP_USER_REQUIRED');
  const fs = require('node:fs/promises'), path = require('node:path');
  const {packEncryptedBackup} = await import('file:///app/cloud-backups.mjs');
  const app = JSON.parse(await fs.readFile('/app/private-config.json', 'utf8'));
  if (app.version !== input.version || process.env.BPA_PRODUCTION_ENABLED !== '1' || process.env.BPA_BACKUP_MODE !== 'separate-disk') throw Error('LIVE_BACKUP_HOST_DRIFT');
  try { await fs.lstat('/app/data/maintenance/code-only-publication.lock'); throw Error('ACTIVE_PUBLICATION_LOCK'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!/^[a-f0-9-]{36}$/.test(input.id)) throw Error('SCRATCH_BACKUP_ID_INVALID');
  const base = '/app/data/backup-work', scratch = path.join(base, 'predeploy-' + input.id);
  if (path.dirname(scratch) !== base) throw Error('SCRATCH_PATH_INVALID');
  const parent = await fs.lstat(base);
  if (!parent.isDirectory() || parent.isSymbolicLink()) throw Error('SCRATCH_PARENT_INVALID');
  await fs.mkdir(scratch, {mode: 0o700});
  const key = process.env.BPA_BACKUP_ENCRYPTION_KEY;
  if (typeof key !== 'string' || Buffer.from(key, 'base64').length !== 32) throw Error('BACKUP_KEY_UNAVAILABLE');
  let proof, folder;
  const rejected = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    folder = path.join(scratch, 'snapshot-' + attempt);
    try { proof = await captureOnline({hostUrl: 'file:///app/', sourceDatabase: '/app/data/runtime/erp.sqlite', sourceObjects: '/app/data/runtime/objects', target: folder}); break; }
    catch (error) {
      if (!['SOURCE_DATABASE_CHANGED', 'SOURCE_OBJECTS_CHANGED', 'SOURCE_OBJECT_CHANGED'].includes(error.message)) throw error;
      rejected.push(error.message);
    }
  }
  if (!proof?.stable) throw Error('ONLINE_SOURCE_NOT_STABLE');
  const remotePath = path.join(scratch, 'full.bpaenc'), packed = await packEncryptedBackup(folder, remotePath, key);
  const stat = await fs.lstat(remotePath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== 1000 || stat.size !== packed.bytes) throw Error('SCRATCH_CIPHERTEXT_INVALID');
  const receipt = {ok: true, id: input.id, createdAt: proof.at, bytes: packed.bytes, sha256: packed.sha256, remotePath, identity: {dev: stat.dev, ino: stat.ino, mtime: stat.mtimeMs, ctime: stat.ctimeMs}, proof, rejected, backupVolumeWrite: false, indexWrite: false};
  await fs.writeFile(path.join(scratch, 'capture-receipt.json'), JSON.stringify(receipt), {flag: 'wx', mode: 0o600});
  return receipt;
};

const readChunk = async (options) => {
  const fs = require('node:fs/promises'), C = require('node:fs').constants;
  const {file, bytes, identity, offset, size} = options;
  if (!/^\/app\/data\/backup-work\/predeploy-[a-f0-9-]{36}\/full\.bpaenc$/.test(file) || !Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || size < 1 || size > 524288 || offset < 0 || offset + size > bytes) throw Error('CHUNK_PATH_OR_BOUNDS_INVALID');
  const current = await fs.open(file, C.O_RDONLY | C.O_NOFOLLOW);
  try {
    const s = await current.stat(), buf = Buffer.alloc(size);
    if (!s.isFile() || s.dev !== identity.dev || s.ino !== identity.ino || s.size !== bytes || s.mtimeMs !== identity.mtime || s.ctimeMs !== identity.ctime) throw Error('SCRATCH_IDENTITY_CHANGED');
    let done = 0;
    while (done < size) {
      const result = await current.read(buf, done, size - done, offset + done);
      if (!result.bytesRead) throw Error('SCRATCH_CHUNK_INCOMPLETE');
      done += result.bytesRead;
    }
    return {ok: true, offset, body: buf.toString('base64')};
  } finally { await current.close(); }
};

async function assertBackupHost(repo) {
  const candidate = await loadCandidate(repo);
  const initial = await readJson(path.join(candidate.out, 'initial-readonly-preflight.json'));
  const context = await createContext(repo, {publicationCapacity: false});
  const {latest} = await publicationBaseline(context,candidate,initial.failedBuildRecovery??null);
  const live = parseReleaseMessage(latest.message);
  assert(
    initial.baseline.release === context.provider.currentRelease
    && initial.baseline.commit === live.commit
    && latest.id === initial.baseline.release
    && latest.state === 'READY'
    && latest.message === initial.baseline.message
    && context.provider.allRecentTerminal
    && context.provider.config.zeroDowntime === false
    && context.provider.configFingerprint === initial.configFingerprint
    && context.provider.envFingerprint === initial.envFingerprint
    && context.vars.get('BPA_BACKUP_MODE') === 'separate-disk',
    'EXACT_ACTIVE_BACKUP_HOST_REQUIRED'
  );
  return {candidate, initial, context};
}

async function captureScratch(candidate, initial, context, {resume = false} = {}) {
  const capturePath = path.join(candidate.out, 'fresh-scratch-capture.json');
  if (resume) return readJson(capturePath);
  const id = randomUUID();
  await writeExclusive(path.join(candidate.out, 'fresh-capture-started.json'), {id, at: new Date().toISOString(), release: initial.baseline.release, version: initial.baseline.version, backupVolumeWrite: false, indexWrite: false, sourceMutation: false});
  const capture = await context.longRemote(remoteCall(captureRemote, {id, version: initial.baseline.version}, ',' + captureOnlineSnapshot.toString()));
  assert(capture.ok === true && capture.id === id && capture.proof?.stable === true && capture.backupVolumeWrite === false && capture.indexWrite === false, capture.code || 'SCRATCH_CAPTURE_PROOF_INVALID');
  await writeExclusive(capturePath, capture);
  return capture;
}

function assertCaptureMetadata(capture) {
  assert(capture.ok === true && capture.proof?.stable === true && capture.remotePath === '/app/data/backup-work/predeploy-' + capture.id + '/full.bpaenc' && /^[a-f0-9-]{36}$/.test(capture.id) && Number.isSafeInteger(capture.bytes) && capture.bytes > 0 && capture.bytes < 512 * 1024 * 1024 && /^[a-f0-9]{64}$/.test(capture.sha256), 'SCRATCH_CAPTURE_METADATA_INVALID');
}

// Reads are idempotent and bound to the captured inode, size and timestamps.
export async function retryScratchRead(read,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  for(let attempt=0;;attempt++){
    try{return await read();}
    catch(error){
      if(attempt>=5||!['transport','timeout','missing-result'].includes(error?.reason))throw error;
      await pause(Math.min(16000,1000*2**attempt));
    }
  }
}

async function transferCiphertext(context, capture) {
  const {dir, sid} = await privateDirectory('scratch-');
  const ciphertext = path.join(dir, 'full.bpaenc');
  const handle = await fs.open(ciphertext, 'wx', 0o600);
  const chunkSize=256*1024;
  try {
    for(let offset=0;offset<capture.bytes;offset+=chunkSize){
      const params={file:capture.remotePath,bytes:capture.bytes,identity:capture.identity,offset,size:Math.min(chunkSize,capture.bytes-offset)};
      const script=remoteCall(readChunk,params);
      const result=await retryScratchRead(()=>context.remote(script));
      assert(result.ok === true && result.offset === offset && typeof result.body === 'string', result.code || 'SCRATCH_CHUNK_RESPONSE_INVALID');
      const data = Buffer.from(result.body, 'base64');
      assert(data.length === params.size && data.toString('base64') === result.body, 'SCRATCH_CHUNK_DATA_INVALID');
      let wrote = 0;
      while (wrote < data.length) {
        const written = await handle.write(data, wrote, data.length - wrote, offset + wrote);
        assert(written.bytesWritten > 0, 'SCRATCH_WRITE_FAILED');
        wrote += written.bytesWritten;
      }
    }
    await handle.sync();
  }
  finally { await handle.close(); }
  verifyLinuxPrivateFile(ciphertext);
  const stat = await fs.lstat(ciphertext), buffer = await fs.readFile(ciphertext);
  assert(stat.isFile() && !stat.isSymbolicLink() && stat.size === capture.bytes && buffer.subarray(0, 8).toString('ascii') === 'BPAFULL1' && digest(buffer) === capture.sha256, 'INDEPENDENT_CIPHERTEXT_DIGEST_MISMATCH');
  verifyPrivate(dir, sid);
  return {dir, sid, ciphertext};
}

function backupSummary(evidence) {
  return {backedUp: true, sha256: evidence.sha256, bytes: evidence.bytes, ciphertext: evidence.ciphertext, tables: evidence.tables, rows: evidence.rows, objects: evidence.objects, restored: false, backupVolumeWrite: false, indexWrite: false};
}

export async function encryptedBackup(repo, {resume = false} = {}) {
  const {candidate, initial, context} = await assertBackupHost(repo);
  const receiptPath = path.join(candidate.out, 'fresh-encrypted-backup.json');
  let existing = null;
  try { existing = await readJson(receiptPath); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (existing) {
    assert(existing.format === 'bpa-scratch-encrypted-backup-v1' && existing.sha256 && existing.ciphertext, 'ENCRYPTED_BACKUP_RECEIPT_INVALID');
    verifyLinuxPrivateFile(existing.ciphertext);
    const stat = await fs.lstat(existing.ciphertext);
    assert(stat.isFile() && !stat.isSymbolicLink() && stat.size === existing.bytes && digest(await fs.readFile(existing.ciphertext)) === existing.sha256, 'ENCRYPTED_BACKUP_CIPHERTEXT_CHANGED');
    return backupSummary(existing);
  }
  const capture = await captureScratch(candidate, initial, context, {resume});
  assertCaptureMetadata(capture);
  const {ciphertext} = await transferCiphertext(context, capture);
  const evidence = {
    format: 'bpa-scratch-encrypted-backup-v1',
    version: initial.baseline.version,
    release: initial.baseline.release,
    createdAt: capture.createdAt,
    at: new Date().toISOString(),
    ciphertext,
    bytes: capture.bytes,
    sha256: capture.sha256,
    manifestSha256: capture.proof.manifestSha256,
    tables: capture.proof.tables,
    rows: capture.proof.rows,
    objects: capture.proof.objects,
    independent: false,
    restored: false,
    productionRestore: false,
    proof: capture.proof,
    backupVolumeWrite: false,
    indexWrite: false,
    remotePath: capture.remotePath,
    configFingerprint: context.provider.configFingerprint,
    envFingerprint: context.provider.envFingerprint,
  };
  await writeExclusive(receiptPath, evidence);
  return backupSummary(evidence);
}

export async function scratchRestore(repo, {resume = false} = {}) {
  const {candidate, initial, context} = await assertBackupHost(repo);
  try { await fs.access(path.join(candidate.out, 'fresh-independent-preflight.json')); throw Error('FRESH_BACKUP_ALREADY_VERIFIED'); }
  catch (error) { if (error.code !== 'ENOENT' && error.message !== 'FRESH_BACKUP_ALREADY_VERIFIED') throw error; if (error.message === 'FRESH_BACKUP_ALREADY_VERIFIED') throw error; }
  const backed = await encryptedBackup(repo, {resume});
  const ciphertext = backed.ciphertext;
  const capture = await readJson(path.join(candidate.out, 'fresh-scratch-capture.json'));
  assertCaptureMetadata(capture);
  assert(capture.sha256 === backed.sha256 && capture.bytes === backed.bytes, 'ENCRYPTED_BACKUP_CAPTURE_MISMATCH');
  const key = context.vars.get('BPA_BACKUP_ENCRYPTION_KEY');
  assert(typeof key === 'string' && Buffer.from(key, 'base64').length === 32, 'BACKUP_KEY_UNAVAILABLE');
  const restoredDirectory = path.join(path.dirname(ciphertext), 'restore');
  const {restoreEncryptedBackup} = await import(pathToFileURL(path.join(repo, 'deployment/node-host/cloud-backups.mjs')).href);
  const outcome = await restoreEncryptedBackup(ciphertext, restoredDirectory, key, capture.sha256);
  const manifestBytes = await fs.readFile(path.join(restoredDirectory, 'manifest.private.json'));
  const native = JSON.parse(manifestBytes);
  const rows = native.tables.reduce((total, table) => total + table.rows, 0);
  assert(outcome.ok === true && outcome.tables === capture.proof.tables && outcome.objects === capture.proof.objects && rows === capture.proof.rows && digest(manifestBytes) === capture.proof.manifestSha256 && native.schemaSha256 === capture.proof.schemaSha256, 'INDEPENDENT_RESTORE_MANIFEST_MISMATCH');
  const restoredDatabase = path.join(restoredDirectory, 'erp.sqlite');
  const evidence = {
    format: 'bpa-scratch-independent-v1',
    version: initial.baseline.version,
    release: initial.baseline.release,
    createdAt: capture.createdAt,
    at: new Date().toISOString(),
    ciphertext,
    restoredDatabase,
    restoredDatabaseSha256: digest(await fs.readFile(restoredDatabase)),
    bytes: capture.bytes,
    sha256: capture.sha256,
    manifestSha256: capture.proof.manifestSha256,
    tables: outcome.tables,
    rows,
    objects: outcome.objects,
    independent: true,
    restored: true,
    integrity: 'ok',
    foreignKeys: 0,
    objectsVerified: true,
    productionRestore: false,
    proof: capture.proof,
    backupVolumeWrite: false,
    indexWrite: false,
    remotePath: capture.remotePath,
    configFingerprint: context.provider.configFingerprint,
    envFingerprint: context.provider.envFingerprint,
  };
  await writeExclusive(path.join(candidate.out, 'fresh-independent-preflight.json'), evidence);
  return {independent: true, restored: true, version: evidence.version, release: evidence.release, bytes: evidence.bytes, tables: evidence.tables, rows, objects: evidence.objects, integrity: 'ok', foreignKeys: 0, backupVolumeWrite: false, indexWrite: false};
}
