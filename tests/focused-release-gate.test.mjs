import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {selectFocusedTests, keysForChangedPath, pickLiveReleaseTag} from '../scripts/release/lib/focused-tests.mjs';

const unitTests = [
  'leave-registration-people.test.mjs',
  'leave-write-scope.test.mjs',
  'login-page-ui.test.mjs',
  'module-labor.test.mjs',
  'module-list-consumption.test.mjs',
  'payroll-money-unit.test.mjs',
  'purchase-pagination.test.mjs',
  'purchase-read-scope.test.mjs',
  'focused-release-gate.test.mjs',
  'release-tool.test.mjs',
  'rendered-html.test.mjs',
  'section-list-load.test.mjs',
  'warehouse-scope.test.mjs',
];
const browserTests = [
  'leave-access.browser.test.mjs',
  'leave-workforce-registration.browser.test.mjs',
  'module-scope.browser.test.mjs',
  'payroll-attendance.browser.test.mjs',
  'purchase-focus.browser.test.mjs',
  'warehouse-scope.browser.test.mjs',
];

function select(changedFiles, extra = {}) {
  return selectFocusedTests({
    changedFiles,
    unitTests: extra.unitTests || unitTests,
    browserTests: extra.browserTests || browserTests,
  });
}

test('keys for product paths stay specific and never mean the whole app', () => {
  assert.deepEqual(keysForChangedPath('app/lib/module-list-consumption.mjs'), ['module-list-consumption', 'module-list', 'module']);
  assert.deepEqual(keysForChangedPath('db/purchase-access.ts'), ['purchase-access', 'purchase']);
  assert.deepEqual(keysForChangedPath('app/api/purchase-requests/route.ts'), ['purchase-requests', 'purchase']);
  assert.deepEqual(keysForChangedPath('app/api/module-records/route.ts'), ['module-records', 'module']);
  assert.deepEqual(keysForChangedPath('app/components/workspaces/ModuleForm.tsx'), ['module-form', 'module']);
  assert.deepEqual(keysForChangedPath('app/login.css'), ['login']);
  assert.deepEqual(keysForChangedPath('app/page.tsx'), ['page']);
  assert.deepEqual(keysForChangedPath('tests/leave-registration-people.test.mjs'), ['leave-registration-people', 'leave-registration', 'leave']);
  assert.deepEqual(keysForChangedPath('scripts/release/cli.mjs'), ['release-tool']);
  assert.deepEqual(keysForChangedPath('scripts/release/lib/focused-tests.mjs'), ['release-tool']);
  assert.deepEqual(keysForChangedPath('package.json'), []);
  assert.deepEqual(keysForChangedPath('docs/README.md'), []);
});

test('same-name unit tests are selected and browser falls back to the area, not the whole suite', () => {
  const selected = select(['app/lib/module-list-consumption.mjs']);
  assert.deepEqual(selected.unit, ['module-list-consumption.test.mjs']);
  assert.deepEqual(selected.browser, ['module-scope.browser.test.mjs']);
  assert.equal(selected.unit.includes('module-labor.test.mjs'), false);
  assert.equal(selected.browser.includes('warehouse-scope.browser.test.mjs'), false);
});

test('a file with no same-name test falls back to that area only', () => {
  const selected = select(['db/purchase-access.ts']);
  assert.deepEqual(selected.unit, ['purchase-pagination.test.mjs', 'purchase-read-scope.test.mjs']);
  assert.deepEqual(selected.browser, ['purchase-focus.browser.test.mjs']);
  assert.equal(selected.unit.includes('warehouse-scope.test.mjs'), false);
  assert.equal(selected.unit.includes('release-tool.test.mjs'), false);
});

test('page.tsx uses the page-shell tests instead of every file that mentions the page', () => {
  const selected = select(['app/page.tsx']);
  assert.deepEqual(selected.unit, ['rendered-html.test.mjs', 'section-list-load.test.mjs']);
  assert.deepEqual(selected.browser, []);
  assert.equal(selected.unit.includes('payroll-money-unit.test.mjs'), false);
});

test('a version-only package.json change does not pull any product tests', () => {
  const selected = select(['package.json']);
  assert.deepEqual(selected.unit, []);
  assert.deepEqual(selected.browser, []);
});

test('changing the release tool includes the release-tool tests', () => {
  const selected = select(['scripts/release/cli.mjs', 'scripts/release/lib/focused-tests.mjs']);
  assert.deepEqual(selected.unit, ['focused-release-gate.test.mjs', 'release-tool.test.mjs']);
  assert.deepEqual(selected.browser, []);
});

test('a changed leave test is kept and leave browser tests are selected for that area', () => {
  const selected = select(['tests/leave-registration-people.test.mjs']);
  assert.deepEqual(selected.unit, ['leave-registration-people.test.mjs']);
  assert.deepEqual(selected.browser, ['leave-access.browser.test.mjs', 'leave-workforce-registration.browser.test.mjs']);
  assert.equal(selected.unit.includes('leave-write-scope.test.mjs'), false);
});

test('login.css maps to the login tests only', () => {
  const selected = select(['app/login.css']);
  assert.deepEqual(selected.unit, ['login-page-ui.test.mjs']);
  assert.deepEqual(selected.browser, []);
});

test('pickLiveReleaseTag prefers the newest ancestor version tag', () => {
  const tags = ['v0.43.0', 'v0.44.0', 'v0.45.0', 'nightly', 'v0.44.0-rc.1'];
  assert.equal(pickLiveReleaseTag(tags, tag => tag !== 'v0.45.0'), 'v0.44.0');
  assert.equal(pickLiveReleaseTag(tags, () => true), 'v0.45.0');
  assert.throws(() => pickLiveReleaseTag(['nightly'], () => true), /LIVE_RELEASE_TAG_REQUIRED/);
});

test('the 0.44.0 to 0.45.0 sample stays inside the changed areas', () => {
  const changedFiles = execFileSync('git', ['diff', '--name-only', 'v0.44.0', 'v0.45.0'], {encoding: 'utf8'})
    .split(/\r?\n/).filter(Boolean);
  const availableUnit = readdirSync('tests').filter(file => file.endsWith('.test.mjs') && !file.endsWith('.browser.test.mjs'));
  const availableBrowser = readdirSync('tests').filter(file => file.endsWith('.browser.test.mjs'));
  const selected = selectFocusedTests({changedFiles, unitTests: availableUnit, browserTests: availableBrowser});
  assert.ok(selected.unit.includes('module-list-consumption.test.mjs'));
  assert.ok(selected.unit.includes('purchase-read-scope.test.mjs'));
  assert.ok(selected.unit.includes('login-page-ui.test.mjs'));
  assert.ok(selected.unit.includes('leave-registration-people.test.mjs'));
  assert.ok(selected.unit.includes('rendered-html.test.mjs'));
  assert.ok(selected.unit.includes('section-list-load.test.mjs'));
  assert.equal(selected.unit.includes('release-tool.test.mjs'), false);
  assert.equal(selected.unit.includes('warehouse-scope.test.mjs'), false);
  assert.equal(selected.browser.some(file => file.startsWith('purchase-')), true);
  assert.equal(selected.browser.some(file => file.startsWith('module-')), true);
  assert.equal(selected.browser.some(file => file.startsWith('leave-')), true);
  assert.equal(selected.browser.some(file => file.startsWith('warehouse-') || file.startsWith('finance-') || file.startsWith('payroll-')), false);
  assert.ok(selected.unit.length + selected.browser.length < availableUnit.length / 2);
});
