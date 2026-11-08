import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('aggregate test runs both suites and retains failures and explicit skip policy', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'bpa-test-all-'));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(tmpdir()));
    assert.match(path.basename(root), /^bpa-test-all-/);
    return rm(root, { recursive: true, force: true });
  });
  const scripts = path.join(root, 'scripts');
  await mkdir(scripts);
  const runner = path.join(scripts, 'test-all.mjs');
  await copyFile(new URL('../scripts/test-all.mjs', import.meta.url), runner);
  await writeFile(path.join(scripts, 'test-unit.mjs'), "console.log('unit executed');process.exitCode=Number(process.env.BPA_FIXTURE_UNIT_EXIT);");
  await writeFile(path.join(scripts, 'test-browser.mjs'), "console.log('browser executed',...process.argv.slice(2));process.exitCode=Number(process.env.BPA_FIXTURE_BROWSER_EXIT);");

  for (const [unit, browser] of [[0, 0], [1, 0], [0, 1]]) {
    const result = spawnSync(process.execPath, [runner], {
      encoding: 'utf8',
      timeout: 10_000,
      env: { ...process.env, BPA_FIXTURE_UNIT_EXIT: String(unit), BPA_FIXTURE_BROWSER_EXIT: String(browser) },
    });
    assert.ifError(result.error);
    assert.match(result.stdout, /unit executed/);
    assert.match(result.stdout, /browser executed --allow-skips/);
    assert.equal(result.status, unit || browser);
  }
});
