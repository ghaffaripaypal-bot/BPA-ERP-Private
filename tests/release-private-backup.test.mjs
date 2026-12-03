import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {privateDirectory, verifyLinuxPrivateFile, verifyPrivate} from '../scripts/release/lib/private-backup.mjs';

const linux = {skip: process.platform !== 'linux'};

async function temporaryHome(t) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'bpa-backup-test-'));
  t.after(() => fs.rm(home, {recursive: true, force: true}));
  t.mock.method(os, 'homedir', () => home);
  return home;
}

test('encrypted backup directory and receipt require owner-only access', linux, async t => {
  await temporaryHome(t);
  const {dir, sid} = await privateDirectory('scratch-');
  assert.equal(sid, process.geteuid());
  assert.equal((await fs.lstat(dir)).mode & 0o777, 0o700);
  verifyPrivate(dir, sid);
  assert.throws(() => verifyPrivate(dir, sid + 1), /BACKUP_DIRECTORY_LOCATION/);
  const file = path.join(dir, 'full.bpaenc');
  await fs.writeFile(file, 'fixture', {flag: 'wx', mode: 0o600});
  verifyLinuxPrivateFile(file);
  await fs.chmod(file, 0o640);
  assert.throws(() => verifyLinuxPrivateFile(file), /BACKUP_FILE_UNTRUSTED/);
  await fs.chmod(file, 0o600);
  await fs.link(file, path.join(dir, 'other-name'));
  assert.throws(() => verifyLinuxPrivateFile(file), /BACKUP_FILE_UNTRUSTED/);
});

test('symbolic links and permission changes invalidate an existing backup receipt', linux, async t => {
  const home = await temporaryHome(t);
  const {dir, sid} = await privateDirectory('scratch-');
  const file = path.join(dir, 'full.bpaenc');
  const elsewhere = path.join(home, 'elsewhere');
  await fs.writeFile(elsewhere, 'fixture', {mode: 0o600});
  await fs.symlink(elsewhere, file);
  assert.throws(() => verifyLinuxPrivateFile(file), /BACKUP_FILE_UNTRUSTED/);
  assert.throws(() => verifyLinuxPrivateFile(elsewhere), /BACKUP_DIRECTORY_LOCATION/);
  await fs.chmod(dir, 0o755);
  assert.throws(() => verifyPrivate(dir, sid), /BACKUP_DIRECTORY_UNTRUSTED/);
  await fs.chmod(dir, 0o700);
  await fs.chmod(path.dirname(dir), 0o750);
  assert.throws(() => verifyPrivate(dir, sid), /BACKUP_DIRECTORY_UNTRUSTED/);
});

test('unsafe parent directories are rejected before creating a backup', linux, async t => {
  const home = await temporaryHome(t);
  const codex = path.join(home, '.codex');
  const base = path.join(codex, 'private-backup-preservation');
  const elsewhere = path.join(home, 'elsewhere');
  await fs.mkdir(elsewhere, {mode: 0o700});
  await fs.symlink(elsewhere, codex);
  await assert.rejects(privateDirectory(), /BACKUP_DIRECTORY_UNTRUSTED/);
  assert.deepEqual(await fs.readdir(elsewhere), []);
  await fs.unlink(codex);
  await fs.mkdir(codex, {mode: 0o700});
  await fs.symlink(elsewhere, base);
  await assert.rejects(privateDirectory(), /BACKUP_DIRECTORY_UNTRUSTED/);
  assert.deepEqual(await fs.readdir(elsewhere), []);
  await fs.chmod(home, 0o777);
  await assert.rejects(privateDirectory(), /BACKUP_HOME_UNTRUSTED/);
});
