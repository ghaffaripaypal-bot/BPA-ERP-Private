import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBrowserTestArgs,
  selectRequestedFiles,
  selectAreaFiles,
  resolveBrowserFiles,
} from '../scripts/lib/browser-test-plan.mjs';

const available = [
  'chat-history.browser.test.mjs',
  'chat-rtl.browser.test.mjs',
  'leave-access.browser.test.mjs',
  'leave-privacy.browser.test.mjs',
  'leave-write-picker.browser.test.mjs',
  'payroll-leave.browser.test.mjs',
  'purchase-focus.browser.test.mjs',
  'purchase-print.browser.test.mjs',
];

test('parseBrowserTestArgs keeps historical flags and defaults two jobs with a shared browser', () => {
  const plan = parseBrowserTestArgs([
    '--files', 'tests/leave-access.browser.test.mjs', 'leave-privacy.browser.test.mjs',
    '--output', 'output/browser-smoke',
    '--timeout-ms', '120000',
    '--allow-skips',
  ], {env: {}});
  assert.deepEqual(plan.requested, ['tests/leave-access.browser.test.mjs', 'leave-privacy.browser.test.mjs']);
  assert.equal(plan.output, 'output/browser-smoke');
  assert.equal(plan.timeoutMs, 120000);
  assert.equal(plan.allowSkips, true);
  assert.equal(plan.jobs, 2);
  assert.equal(plan.sharedBrowser, true);
  assert.equal(plan.changed, null);
  assert.deepEqual(plan.areas, []);
});

test('parseBrowserTestArgs reads --area, --changed, --jobs and --no-shared-browser', () => {
  const area = parseBrowserTestArgs(['--area', 'leave,purchase', 'chat'], {env: {}});
  assert.deepEqual(area.areas, ['leave', 'purchase', 'chat']);
  const changed = parseBrowserTestArgs(['--changed'], {env: {}});
  assert.equal(changed.changed, 'master');
  const changedRef = parseBrowserTestArgs(['--changed', 'v0.47.0', '--jobs', '3'], {env: {BPA_BROWSER_JOBS: '9'}});
  assert.equal(changedRef.changed, 'v0.47.0');
  assert.equal(changedRef.jobs, 3);
  const isolated = parseBrowserTestArgs(['--no-shared-browser'], {env: {BPA_BROWSER_SHARED: '1'}});
  assert.equal(isolated.sharedBrowser, false);
});

test('parseBrowserTestArgs honors BPA_BROWSER_JOBS and BPA_BROWSER_SHARED', () => {
  const plan = parseBrowserTestArgs([], {env: {BPA_BROWSER_JOBS: '4', BPA_BROWSER_SHARED: '0'}});
  assert.equal(plan.jobs, 4);
  assert.equal(plan.sharedBrowser, false);
  assert.throws(() => parseBrowserTestArgs([], {env: {BPA_BROWSER_JOBS: '0'}}), /BPA_BROWSER_JOBS/);
  assert.throws(() => parseBrowserTestArgs(['--files', '--output', 'output/x']), /--files needs at least one file/);
  assert.throws(() => parseBrowserTestArgs(['--area', 'leave', '--files', 'leave-access.browser.test.mjs'], {env: {}}), /only one of/);
  assert.throws(() => parseBrowserTestArgs(['--wat'], {env: {}}), /Unknown option/);
});

test('selectAreaFiles matches the area prefix and rejects unknown areas', () => {
  assert.deepEqual(
    selectAreaFiles(['leave'], available),
    ['leave-access.browser.test.mjs', 'leave-privacy.browser.test.mjs', 'leave-write-picker.browser.test.mjs'],
  );
  assert.deepEqual(
    selectAreaFiles(['purchase', 'chat-rtl'], available),
    ['purchase-focus.browser.test.mjs', 'purchase-print.browser.test.mjs', 'chat-rtl.browser.test.mjs'],
  );
  assert.ok(!selectAreaFiles(['leave'], available).includes('payroll-leave.browser.test.mjs'));
  assert.throws(() => selectAreaFiles(['unknown'], available), /No browser tests for area: unknown/);
});

test('selectRequestedFiles normalizes tests/ prefixes and rejects unknown files', () => {
  assert.deepEqual(
    selectRequestedFiles(['tests/leave-access.browser.test.mjs', 'leave-access.browser.test.mjs'], available),
    ['leave-access.browser.test.mjs'],
  );
  assert.throws(() => selectRequestedFiles(['missing.browser.test.mjs'], available), /Unknown browser test/);
});

test('resolveBrowserFiles prefers an explicit selector over the full inventory', () => {
  const root = '/unused';
  assert.deepEqual(
    resolveBrowserFiles({requested: ['leave-privacy.browser.test.mjs'], areas: [], changed: null}, {root, available}),
    ['leave-privacy.browser.test.mjs'],
  );
  assert.deepEqual(
    resolveBrowserFiles({requested: [], areas: ['purchase'], changed: null}, {root, available}),
    ['purchase-focus.browser.test.mjs', 'purchase-print.browser.test.mjs'],
  );
  assert.deepEqual(
    resolveBrowserFiles({requested: [], areas: [], changed: null}, {root, available}),
    available,
  );
});
