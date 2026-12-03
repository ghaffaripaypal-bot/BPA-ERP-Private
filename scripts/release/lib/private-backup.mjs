import fs from 'node:fs/promises';
import {createReadStream, lstatSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';

export async function downloadEncrypted({target, bytes, sha256, read}) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || !/^[a-f0-9]{64}$/.test(sha256)) throw Error('BACKUP_INPUT_INVALID');
  const file = await fs.open(target, 'wx', 0o600);
  let offset = 0, failure;
  async function worker() {
    while (!failure) {
      const pos = offset;
      offset += 192 * 1024;
      if (pos >= bytes) return;
      const size = Math.min(192 * 1024, bytes - pos);
      try {
        const data = await read(pos, size);
        if (!Buffer.isBuffer(data) || data.length !== size) throw Error('BACKUP_CHUNK_INVALID');
        const view = Buffer.alloc(size);
        data.copy(view);
        const written = await file.write(view, 0, size, pos);
        if (written.bytesWritten !== size) throw Error('BACKUP_WRITE_SHORT');
      } catch (error) { failure = error; throw error; }
    }
  }
  try { await Promise.all([worker(), worker()]); if (failure) throw failure; await file.sync(); }
  finally { await file.close(); }
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(target)) digest.update(chunk);
  const found = digest.digest('hex');
  if (found !== sha256) throw Error('BACKUP_DIGEST_MISMATCH');
  const handle = await fs.open(target, 'r');
  try {
    const header = Buffer.alloc(8), readHeader = await handle.read(header, 0, 8, 0);
    if (readHeader.bytesRead !== 8 || header.toString('ascii') !== 'BPAFULL1') throw Error('BACKUP_FORMAT_INVALID');
  } finally { await handle.close(); }
  return {bytes, sha256: found, format: 'BPAFULL1'};
}

const privateBase = () => path.join(os.homedir(), '.codex', 'private-backup-preservation');

function verifyHome(uid) {
  const home = os.homedir();
  if (!path.isAbsolute(home) || path.resolve(home) !== home) throw Error('BACKUP_HOME_INVALID');
  for (let dir = home; ; dir = path.dirname(dir)) {
    const stat = lstatSync(dir);
    // A root-owned sticky ancestor (e.g. /tmp) cannot have our directory
    // replaced by another unprivileged user.
    const stickyAncestor = dir !== home && stat.uid === 0 && (stat.mode & 0o1000) !== 0;
    if (!stat.isDirectory() || (stat.uid !== uid && (dir === home || stat.uid !== 0)) ||
        ((stat.mode & 0o022) !== 0 && !stickyAncestor)) throw Error('BACKUP_HOME_UNTRUSTED');
    if (path.dirname(dir) === dir) break;
  }
}

function verifyOwnedDirectory(dir, uid, privateMode) {
  const stat = lstatSync(dir);
  const permissions = stat.mode & 0o7777;
  if (!stat.isDirectory() || stat.uid !== uid ||
      (privateMode ? permissions !== 0o700 : (permissions & 0o022) !== 0)) throw Error('BACKUP_DIRECTORY_UNTRUSTED');
}

async function ensureOwnedDirectory(dir, uid, privateMode) {
  try { await fs.mkdir(dir, {mode: 0o700}); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  verifyOwnedDirectory(dir, uid, privateMode);
}

export function verifyLinuxPrivateFile(file) {
  if (process.platform !== 'linux') return;
  const uid = process.geteuid();
  verifyPrivate(path.dirname(file), uid);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.uid !== uid || (stat.mode & 0o7777) !== 0o600 || stat.nlink !== 1) {
    throw Error('BACKUP_FILE_UNTRUSTED');
  }
}

export function verifyPrivate(directory, sid) {
  if (process.platform === 'linux') {
    const uid = process.geteuid(), base = privateBase();
    if (sid !== uid || path.dirname(directory) !== base || directory !== path.resolve(directory)) throw Error('BACKUP_DIRECTORY_LOCATION');
    verifyHome(uid);
    verifyOwnedDirectory(path.dirname(base), uid, false);
    verifyOwnedDirectory(base, uid, true);
    verifyOwnedDirectory(directory, uid, true);
    return;
  }
  if (process.platform !== 'win32') throw Error('BACKUP_PLATFORM_UNSUPPORTED');
  const script = `$ErrorActionPreference='Stop';$a=Get-Acl -LiteralPath $env:BPA_PRIVATE_DIRECTORY;if(-not $a.AreAccessRulesProtected){throw 'ACL_INHERITED'};$allowed=@($env:BPA_PRIVATE_SID,'S-1-5-18','S-1-5-32-544');foreach($r in $a.Access){if($r.IsInherited){throw 'ACL_INHERITED'};$id=$r.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value;if($allowed -notcontains $id){throw 'ACL_UNEXPECTED'}};if(@($a.Access | ? {$_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -eq $env:BPA_PRIVATE_SID -and $_.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl}).Count -lt 1){throw 'ACL_OWNER_MISSING'}`;
  execFileSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {env: {...process.env, BPA_PRIVATE_DIRECTORY: directory, BPA_PRIVATE_SID: sid}, stdio: 'pipe'});
}

export async function privateDirectory(prefix = 'scratch-') {
  if (!/^[a-z0-9-]{1,40}$/.test(prefix)) throw Error('BACKUP_PRIVATE_PREFIX');
  const base = privateBase();
  const dir = path.join(base, prefix + randomUUID());
  if (process.platform === 'linux') {
    const uid = process.geteuid();
    verifyHome(uid);
    await ensureOwnedDirectory(path.dirname(base), uid, false);
    await ensureOwnedDirectory(base, uid, true);
    await fs.mkdir(dir, {mode: 0o700});
    verifyPrivate(dir, uid);
    return {dir, sid: uid};
  }
  if (process.platform !== 'win32') throw Error('BACKUP_PLATFORM_UNSUPPORTED');
  const output = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], {encoding: 'utf8'});
  const sid = output.match(/S-1-(?:\d+-)+\d+/)?.[0];
  if (!sid) throw Error('BACKUP_SID_MISSING');
  await fs.mkdir(base, {recursive: true});
  await fs.mkdir(dir, {mode: 0o700});
  execFileSync('icacls.exe', [dir, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F'], {stdio: 'pipe'});
  verifyPrivate(dir, sid);
  if ((await fs.lstat(dir)).isSymbolicLink()) throw Error('BACKUP_DIRECTORY_LINK');
  return {dir, sid};
}
