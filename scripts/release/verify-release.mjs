import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {findGitRoot, git, assertCleanMaster} from './lib/identity.mjs';
import {currentNodeMajor} from './lib/gate-receipt.mjs';
import {resolveNode24} from './lib/node24.mjs';
import {
  listChangedFiles,
  listTestInventory,
  resolveLiveReleaseTag,
  selectFocusedTests,
} from './lib/focused-tests.mjs';

export function parseVerifyArgs(argv) {
  const options = {since: undefined, until: 'HEAD', dryRun: false, printOnly: false};
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag === '--since') options.since = argv[++index];
    else if (flag === '--until') options.until = argv[++index];
    else if (flag === '--dry-run') options.dryRun = true;
    else if (flag === '--print-only') options.printOnly = true;
    else throw Error('EXACT_ARGUMENTS_REQUIRED');
  }
  if ((options.since !== undefined && !options.since) || !options.until) throw Error('EXACT_ARGUMENTS_REQUIRED');
  return options;
}

function run(node, args, repo, env) {
  const result = execFileSync(node, args, {cwd: repo, env, stdio: 'inherit', windowsHide: true});
  return result;
}

function parseTapCounts(text) {
  const read = name => Number((text.match(new RegExp('^# ' + name + ' (\\d+)$', 'm')) || [])[1] || 0);
  return {
    tests: read('tests'),
    pass: read('pass'),
    fail: read('fail'),
    cancelled: read('cancelled'),
    skipped: read('skipped'),
  };
}

function addCounts(left, right) {
  return {
    tests: left.tests + right.tests,
    pass: left.pass + right.pass,
    fail: left.fail + right.fail,
    cancelled: left.cancelled + right.cancelled,
    skipped: left.skipped + right.skipped,
  };
}

function printSummary(counts) {
  for (const name of ['tests', 'pass', 'fail', 'cancelled', 'skipped']) {
    console.log('ℹ ' + name + ' ' + counts[name]);
  }
}

async function writeGateReceipt(repo, node, counts) {
  const commit = assertCleanMaster(repo);
  const tree = git(repo, 'rev-parse', '--verify', 'HEAD^{tree}');
  const pkg = JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf8'));
  if (counts.tests <= 0 || counts.pass <= 0 || counts.fail !== 0 || counts.cancelled !== 0) {
    throw Error('RELEASE_GATE_SUMMARY_INVALID');
  }
  const nodeVersion = execFileSync(node, ['--version'], {encoding: 'utf8', windowsHide: true}).trim();
  const distSha = execFileSync(node, [path.join(repo, 'scripts/release-gate-dist-fingerprint.mjs'), 'dist'], {
    cwd: repo, encoding: 'utf8', windowsHide: true,
  }).trim();
  if (!/^[a-f0-9]{64}$/.test(distSha)) throw Error('DIST_FINGERPRINT_INVALID');
  const receipt = {
    schema: 1,
    gate: 'verify:release',
    commit,
    tree,
    version: pkg.version,
    nodeVersion,
    nodeMajor: currentNodeMajor(nodeVersion),
    distSha,
    tests: {
      tests: counts.tests,
      pass: counts.pass,
      fail: counts.fail,
      cancelled: counts.cancelled,
      skipped: counts.skipped,
    },
    completedAt: new Date().toISOString(),
  };
  const directory = process.env.BPA_RELEASE_GATE_DIR || path.join(repo, 'output/release-gate');
  await fs.mkdir(directory, {recursive: true});
  const target = path.join(directory, commit + '.json');
  const temporary = target + '.tmp';
  await fs.writeFile(temporary, JSON.stringify(receipt, null, 2) + '\n', {encoding: 'utf8'});
  await fs.rename(temporary, target);
  console.log('Gate receipt written for ' + commit + ' (' + counts.pass + ' passed, ' + counts.fail + ' failed, ' + counts.skipped + ' skipped).');
  return receipt;
}

export async function runVerifyRelease(repo, argv = process.argv.slice(2)) {
  const options = parseVerifyArgs(argv);
  const since = options.since || resolveLiveReleaseTag(repo, options.until);
  const changedFiles = listChangedFiles(repo, since, options.until);
  const inventory = listTestInventory(repo);
  const selected = selectFocusedTests({changedFiles, unitTests: inventory.unit, browserTests: inventory.browser});
  const plan = {since, until: options.until, changedFiles, selected, counts: {unitFiles: selected.unit.length, browserFiles: selected.browser.length}};
  console.log(JSON.stringify({focusedGate: plan}, null, 2));
  if (options.printOnly) return {ok: true, command: 'print-only', plan};
  if (!selected.unit.length && !selected.browser.length) throw Error('FOCUSED_TESTS_REQUIRED');

  const node = resolveNode24();
  const env = {
    ...process.env,
    WRANGLER_LOG_PATH: process.env.WRANGLER_LOG_PATH || path.join(repo, '.wrangler/wrangler.log'),
    PATH: path.dirname(node) + path.delimiter + (process.env.PATH || ''),
  };
  const started = Date.now();
  console.log('starting build');
  run(node, ['node_modules/vinext/dist/cli.js', 'build'], repo, env);
  run(node, [path.join(repo, 'scripts/sync-prerendered-shell.mjs')], repo, env);
  console.log('build ok, starting typecheck');
  run(node, [path.join(repo, 'node_modules/typescript/bin/tsc'), '--noEmit'], repo, env);
  console.log('typecheck ok, starting focused tests');

  let counts = {tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0};
  if (selected.unit.length) {
    const tapDirectory = path.join(repo, 'output/release-gate');
    await fs.mkdir(tapDirectory, {recursive: true});
    const tapFile = path.join(tapDirectory, 'focused-unit.tap');
    const concurrency = process.env.BPA_TEST_CONCURRENCY;
    const testArgs = ['--test', '--test-reporter=spec', '--test-reporter=tap', '--test-reporter-destination', 'stdout', '--test-reporter-destination', tapFile];
    if (concurrency !== undefined) testArgs.push('--test-concurrency=' + concurrency);
    run(node, [...testArgs, ...selected.unit.map(file => path.join('tests', file))], repo, env);
    counts = addCounts(counts, parseTapCounts(await fs.readFile(tapFile, 'utf8')));
  }
  if (selected.browser.length) {
    const browserOut = path.join(repo, 'output/release-gate/focused-browser');
    run(node, [path.join(repo, 'scripts/test-browser.mjs'), '--output', 'output/release-gate/focused-browser', '--allow-skips', '--files', ...selected.browser], repo, env);
    const summary = JSON.parse(await fs.readFile(path.join(browserOut, 'summary.json'), 'utf8'));
    const browserCounts = {tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0};
    for (const row of summary.tests || []) {
      browserCounts.tests += Number(row.tests || 0);
      browserCounts.skipped += Number(row.skipped || 0);
      if (row.passed) browserCounts.pass += Number(row.tests || 0) - Number(row.skipped || 0);
      else if (row.timedOut || row.exit !== 0) browserCounts.fail += Math.max(1, Number(row.tests || 0) - Number(row.skipped || 0));
    }
    if (summary.failedFiles?.length && browserCounts.fail === 0) browserCounts.fail = summary.failedFiles.length;
    counts = addCounts(counts, browserCounts);
  }
  printSummary(counts);
  console.log('focusedGateDurationMs ' + (Date.now() - started));
  if (counts.fail !== 0 || counts.cancelled !== 0 || counts.tests <= 0 || counts.pass <= 0) throw Error('RELEASE_VERIFICATION_FAILED');
  let receipt = null;
  if (!options.dryRun) receipt = await writeGateReceipt(repo, node, counts);
  return {ok: true, command: 'verify:release', plan, counts, receipt, dryRun: options.dryRun, durationMs: Date.now() - started};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  runVerifyRelease(findGitRoot()).then(result => {
    if (result?.command === 'print-only') return;
  }).catch(error => {
    const code = /^[A-Z0-9_]+$/.test(error.message) ? error.message : 'RELEASE_PHASE_FAILED';
    console.error(JSON.stringify({code, retry: false, rawErrorSuppressed: true}));
    process.exitCode = 1;
  });
}
