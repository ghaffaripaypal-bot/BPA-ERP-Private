import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/check-live-ui-version.mjs', import.meta.url));
const offline = 'data:text/javascript,' + encodeURIComponent("globalThis.fetch = async () => { throw Error('offline fixture'); };");
for (const [name, args, expected] of [
  ['default', [], 'https://erp.evotecmed.com'],
  ['explicit', ['https://fixture.invalid/'], 'https://fixture.invalid'],
]) {
  test(`live UI check uses the ${name} destination`, () => {
    const result = spawnSync(process.execPath, ['--import', offline, script, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    const { reports } = JSON.parse(result.stdout);
    assert.deepEqual(reports.map(report => report.baseUrl), [expected]);
    assert.deepEqual(reports[0].failures, ['offline fixture']);
  });
}
