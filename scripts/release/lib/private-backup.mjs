import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const hash = value => createHash('sha256').update(value).digest('hex');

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

export function verifyPrivate(directory, sid) {
  const script = `$ErrorActionPreference='Stop';$a=Get-Acl -LiteralPath $env:BPA_PRIVATE_DIRECTORY;if(-not $a.AreAccessRulesProtected){throw 'ACL_INHERITED'};$allowed=@($env:BPA_PRIVATE_SID,'S-1-5-18','S-1-5-32-544');foreach($r in $a.Access){if($r.IsInherited){throw 'ACL_INHERITED'};$id=$r.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value;if($allowed -notcontains $id){throw 'ACL_UNEXPECTED'}};if(@($a.Access | ? {$_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -eq $env:BPA_PRIVATE_SID -and $_.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl}).Count -lt 1){throw 'ACL_OWNER_MISSING'}`;
  execFileSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {env: {...process.env, BPA_PRIVATE_DIRECTORY: directory, BPA_PRIVATE_SID: sid}, stdio: 'pipe'});
}

export async function privateDirectory(prefix = 'scratch-') {
  if (!/^[a-z0-9-]{1,40}$/.test(prefix)) throw Error('BACKUP_PRIVATE_PREFIX');
  const output = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], {encoding: 'utf8'});
  const sid = output.match(/S-1-(?:\d+-)+\d+/)?.[0];
  if (!sid) throw Error('BACKUP_SID_MISSING');
  const base = path.join(os.homedir(), '.codex', 'private-backup-preservation');
  await fs.mkdir(base, {recursive: true});
  const dir = path.join(base, prefix + randomUUID());
  await fs.mkdir(dir, {mode: 0o700});
  execFileSync('icacls.exe', [dir, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F'], {stdio: 'pipe'});
  verifyPrivate(dir, sid);
  if ((await fs.lstat(dir)).isSymbolicLink()) throw Error('BACKUP_DIRECTORY_LINK');
  return {dir, sid};
}
