import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {assertMountedTokenIdentity, loadLiaraToken} from '../scripts/release/lib/context.mjs';

test('mounted release token requires a verified designated provider identity', () => {
  const email = 'ghaffaripaypal@example.test';
  const user = {email, emailVerifiedAt: '2026-01-01'};
  assert.doesNotThrow(() => assertMountedTokenIdentity(user, email));
  assert.throws(() => assertMountedTokenIdentity({...user, emailVerifiedAt: null}, email), /DESIGNATED/);
  assert.throws(() => assertMountedTokenIdentity(user, 'ghaffaripaypal@other.test'), /DESIGNATED/);
  assert.throws(() => assertMountedTokenIdentity({email:'other@example.test', emailVerifiedAt:true}, 'other@example.test'), /DESIGNATED/);
});

test('release token file is private, regular, owned, and not a symlink', {skip: process.platform !== 'linux'}, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bpa-token-test-'));
  t.after(() => fs.rm(dir, {recursive:true, force:true}));
  const source = path.join(dir,'source'), link = path.join(dir,'redirect');
  await fs.writeFile(source,'test-value\n',{mode:0o600});
  assert.deepEqual(await loadLiaraToken(source), {account:'ghaffaripaypal', token:'test-value', mounted:true});
  await fs.symlink(source,link);
  await assert.rejects(loadLiaraToken(link));
  await fs.chmod(source,0o644);
  await assert.rejects(loadLiaraToken(source), /PRIVATE_LIARA/);
  await assert.rejects(loadLiaraToken('relative'), /PRIVATE_LIARA/);
});
