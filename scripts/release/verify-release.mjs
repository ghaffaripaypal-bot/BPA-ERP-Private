import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {findGitRoot, git, assertCleanMaster} from './lib/identity.mjs';
import {createHash} from 'node:crypto';
import {currentNodeMajor, gatePathAllowed} from './lib/gate-receipt.mjs';
import {resolveNode24} from './lib/node24.mjs';
import {
  listChangedFiles,
  listTestInventory,
  resolveLiveReleaseTag,
  selectFocusedTests,
} from './lib/focused-tests.mjs';

export function parseVerifyArgs(argv) {
  const options = {since: undefined, until: 'HEAD', dryRun: false, printOnly: false, resumeFrom: undefined};
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag === '--since') options.since = argv[++index];
    else if (flag === '--until') options.until = argv[++index];
    else if (flag === '--dry-run') options.dryRun = true;
    else if (flag === '--print-only') options.printOnly = true;
    else if (flag === '--resume-from') options.resumeFrom = argv[++index];
    else throw Error('EXACT_ARGUMENTS_REQUIRED');
  }
  if ((options.since !== undefined && !options.since) || !options.until || (options.resumeFrom !== undefined && !/^[a-f0-9]{7,40}$/.test(options.resumeFrom))) throw Error('EXACT_ARGUMENTS_REQUIRED');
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

// Node's top-level TAP includes a source location on failure. Require an exact
// selected file and unique case name so another passing test cannot stand in for it.
export function recoverableUnitFailures(tap, selected) {
  const counts = parseTapCounts(tap);
  const failures = [];
  const names = new Set();
  if (counts.tests <= 0 || counts.cancelled || counts.tests !== counts.pass + counts.fail + counts.skipped) throw Error('RESUME_UNIT_RESULTS_INVALID');
  for (const result of tap.matchAll(/^not ok \d+ - ([^\r\n]+)\r?\n([\s\S]*?)^ {2}\.\.\./gm)) {
    const location = /^ {2}location: ['"]([^'"]+)['"]\s*$/m.exec(result[2])?.[1];
    const file = location?.replace(/[\\/]+/g,'/').match(/\/tests\/([^/]+\.test\.mjs):\d+:\d+$/)?.[1];
    if (!file || !selected.includes(file) || names.has(result[1])) throw Error('RESUME_UNIT_FAILURE_UNMAPPED');
    names.add(result[1]); failures.push({file, name:result[1]});
  }
  if (failures.length !== counts.fail) throw Error('RESUME_UNIT_FAILURE_UNMAPPED');
  return failures;
}

export function verifyRecoveredCases(tap, failures) {
  const counts = parseTapCounts(tap);
  if (counts.tests <= 0 || counts.fail || counts.cancelled) throw Error('RESUME_UNIT_RERUN_FAILED');
  const passed = [...tap.matchAll(/^ok \d+ - ([^\r\n]+)$/gm)].map(match=>match[1].trimEnd());
  for (const failure of failures) if (passed.filter(name=>name===failure.name).length!==1) throw Error('RESUME_FAILED_CASE_NOT_VERIFIED');
}

// A runtime repair invalidates all unit evidence from the failed build. This path
// never borrows a browser result or widens the reusable-release-receipt allowlist.
export function restartAfterRuntimeRepair(resumeFrom, selected, failedCases) {
  if (!failedCases.length || !selected.unit.length || failedCases.some(({file}) => !selected.unit.includes(file))) {
    throw Error('RESUME_RUNTIME_REPAIR_REQUIRES_FAILED_UNIT');
  }
  return {resumeFrom, unitCounts: null, failedCases, kept: [], rerun: selected.browser,
    rerunUnit: selected.unit, refreshAllSelectedUnits: true};
}

export function onlyCiTimeoutChanged(before, after) {
  const timeout = /^ {4}timeout-minutes: [1-9]\d*$/gm;
  return before !== after && (before.match(timeout) || []).length === 1 && (after.match(timeout) || []).length === 1 &&
    before.replace(timeout, '    timeout-minutes: <bound>') === after.replace(timeout, '    timeout-minutes: <bound>');
}

export function privateBrowserHarness(repo, resumeFrom, name, changed, selected) {
  const slug = /^tests\/fixtures\/([a-z0-9]+(?:-[a-z0-9]+)*)-harness\.tsx$/.exec(name)?.[1];
  if (!slug) return null;
  const test = slug + '.browser.test.mjs';
  const page = 'tests/fixtures/' + slug + '.html';
  if (!selected.includes(test) || !changed.includes('tests/' + test)) return null;
  const exclusivelyReferences = (revision, term, source) => {
    try {
      // Deployment evidence archives mention filenames but never execute the fixture.
      const files = git(repo, 'grep', '-Il', '-F', '-e', term, revision, '--', '.', ':(exclude)output/**').trim().split(/\r?\n/);
      return files.length === 1 && files[0] === revision + ':' + source;
    } catch { return false; }
  };
  for (const rev of [resumeFrom, 'HEAD']) {
    if (!exclusivelyReferences(rev, slug + '-harness', page) || !exclusivelyReferences(rev, slug + '.html', 'tests/' + test)) return null;
  }
  return test;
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

// --resume-from <commit>: reuse a failed gate run of <commit> when the only changes since then are
// browser test files the gate selected (or gate-allowed release paths). Build and typecheck always rerun.
// Unit results are reused only if that run's focused-unit.tap passed; browser files are reused only if they
// passed and their source hash is unchanged. Every other selected browser file is rerun.
// Narrow exception: deleting an unreferenced drizzle SQL file (never shipped in release-migrations).
// The unit tests that touch the tables named in that SQL, or are named after it, always rerun.
async function deletedDrizzleRerunUnits(repo, resumeFrom, name, inventory) {
  const base = path.basename(name);
  if (!/^drizzle\/[^/]+\.sql$/.test(name)) return null;
  try { git(repo, 'cat-file', '-e', 'HEAD:' + name); return null; } catch { /* deleted at HEAD */ }
  let referenced = '';
  try { referenced = git(repo, 'grep', '-l', '-F', base.replace(/\.sql$/, ''), 'HEAD', '--', 'tests', 'scripts', 'deployment', 'app', 'db'); } catch { referenced = ''; }
  if (referenced.trim()) throw Error('RESUME_DELETED_MIGRATION_STILL_REFERENCED');
  const sql = git(repo, 'show', resumeFrom + ':' + name);
  const tables = [...sql.matchAll(/(?:ALTER|CREATE)\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?([A-Za-z0-9_]+)/gi)].map(match => match[1]);
  const slug = base.replace(/^\d+_/, '').replace(/\.sql$/, '').replaceAll('_', '-');
  const files = [];
  for (const file of inventory.unit) {
    const text = await fs.readFile(path.join(repo, 'tests', file), 'utf8');
    if (file.includes(slug) || tables.some(table => text.includes(table))) files.push(file);
  }
  return files;
}

async function loadResume(repo, resumeFrom, selected, since, inventory) {
  const changed = git(repo, 'diff', '--name-only', '--no-renames', resumeFrom, 'HEAD').split(/\r?\n/).filter(Boolean);
  const browserSet = new Set(selected.browser);
  const changedBrowser = new Set();
  const rerunUnit = new Set();
  const changedUnit = [];
  const fixtureBrowsers = new Set();
  let runtimeRepair = false;
  for (const name of changed) {
    const unitMatch = name.match(/^tests\/([^/]+\.test\.mjs)$/);
    if (unitMatch && !unitMatch[1].endsWith('.browser.test.mjs')) { changedUnit.push(unitMatch[1]); continue; }
    const match = name.match(/^tests\/([^/]+\.browser\.test\.mjs)$/);
    if (match && browserSet.has(match[1])) { changedBrowser.add(match[1]); continue; }
    if (gatePathAllowed(name)) continue;
    if (name === '.github/workflows/ci.yml' && onlyCiTimeoutChanged(git(repo, 'show', resumeFrom + ':' + name), git(repo, 'show', 'HEAD:' + name))) continue;
    if (name.startsWith('tests/fixtures/')) {
      const file = privateBrowserHarness(repo, resumeFrom, name, changed, selected.browser);
      if (!file) throw Error('RESUME_SHARED_OR_UNKNOWN_FIXTURE');
      fixtureBrowsers.add(file);
      continue;
    }
    if (/^app\/(?:sections|lib)\/[^/]+\.(?:[cm]?ts|tsx|[cm]?js)$/.test(name)) {
      runtimeRepair = true;
      continue;
    }
    const units = await deletedDrizzleRerunUnits(repo, resumeFrom, name, inventory);
    if (!units) throw Error('RESUME_CHANGE_NOT_ALLOWED');
    for (const file of units) rerunUnit.add(file);
  }
  // A changed unit test file is always rerun.
  for (const file of changedUnit) if (inventory.unit.includes(file)) rerunUnit.add(file);
  const previous = selectFocusedTests({changedFiles: listChangedFiles(repo, since, resumeFrom), unitTests: inventory.unit, browserTests: inventory.browser});
  const subset = (now, before) => now.every(file => before.includes(file));
  const sameSelection = JSON.stringify(previous) === JSON.stringify(selected);
  // Unit files that are newly selected have no reusable result, so they always run too.
  if (!sameSelection) for (const file of selected.unit) if (!previous.unit.includes(file)) rerunUnit.add(file);
  if (!subset(selected.unit, [...previous.unit, ...rerunUnit])) throw Error('RESUME_SELECTION_CHANGED');
  // Browser files that are newly selected have no reusable result and always run.
  let unitCounts = {tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0};
  let failedCases = [];
  if (selected.unit.length) {
    const tap = await fs.readFile(path.join(repo, 'output/release-gate/focused-unit.tap'), 'utf8');
    unitCounts = parseTapCounts(tap);
    failedCases = recoverableUnitFailures(tap, previous.unit);
    for (const {file} of failedCases) rerunUnit.add(file);
  }
  if (runtimeRepair) return restartAfterRuntimeRepair(resumeFrom, selected, failedCases);
  let summary = {files:previous.browser, tests:[]};
  try {
    summary = JSON.parse(await fs.readFile(path.join(repo, 'output/release-gate/focused-browser/summary.json'), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' || !failedCases.length) throw error;
  }
  if (JSON.stringify([...(summary.files || [])].sort()) !== JSON.stringify([...previous.browser].sort())) throw Error('RESUME_BROWSER_SELECTION_CHANGED');
  for (const file of fixtureBrowsers) {
    const previousRows = summary.tests.filter(row => row.file === file);
    if (previousRows.length !== 1 || previousRows[0].passed !== false) throw Error('RESUME_HARNESS_REQUIRES_FAILED_BROWSER');
    changedBrowser.add(file);
  }
  const kept = [];
  for (const row of summary.tests || []) {
    if (!row.passed || changedBrowser.has(row.file) || !browserSet.has(row.file)) continue;
    const current = createHash('sha256').update(await fs.readFile(path.join(repo, 'tests', row.file))).digest('hex');
    if (current === row.sourceSha256) kept.push(row);
  }
  const keptFiles = new Set(kept.map(row => row.file));
  return {resumeFrom, unitCounts, failedCases, kept, rerun: selected.browser.filter(file => !keptFiles.has(file)), rerunUnit: [...rerunUnit].sort()};
}

function browserRowCounts(rows) {
  const browserCounts = {tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0};
  for (const row of rows) {
    browserCounts.tests += Number(row.tests || 0);
    browserCounts.skipped += Number(row.skipped || 0);
    if (row.passed) browserCounts.pass += Number(row.tests || 0) - Number(row.skipped || 0);
    else if (row.timedOut || row.exit !== 0) browserCounts.fail += Math.max(1, Number(row.tests || 0) - Number(row.skipped || 0));
  }
  return browserCounts;
}

async function writeGateReceipt(repo, node, counts, resume = null) {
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
    ...(resume ? {resumedFrom: resume.resumeFrom, rerunBrowserFiles: resume.rerun, reusedBrowserFiles: resume.kept.length, rerunUnitFiles: resume.rerunUnit, rerunUnitCounts: resume.rerunUnitCounts || null} : {}),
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
    // Release gate rule: browser tests run one file at a time (parallel jobs caused load timeouts in 0.48).
    BPA_BROWSER_JOBS: process.env.BPA_BROWSER_JOBS || '1',
    PATH: path.dirname(node) + path.delimiter + (process.env.PATH || ''),
  };
  const started = Date.now();
  console.log('starting build');
  run(node, ['node_modules/vinext/dist/cli.js', 'build'], repo, env);
  run(node, [path.join(repo, 'scripts/sync-prerendered-shell.mjs')], repo, env);
  console.log('build ok, starting typecheck');
  run(node, [path.join(repo, 'node_modules/typescript/bin/tsc'), '--noEmit'], repo, env);
  console.log('typecheck ok, starting focused tests');

  const resume = options.resumeFrom ? await loadResume(repo, options.resumeFrom, selected, since, inventory) : null;
  if (resume) console.log(JSON.stringify({resumedFrom: resume.resumeFrom, reusedBrowserFiles: resume.kept.length, rerunBrowserFiles: resume.rerun, rerunUnitFiles: resume.rerunUnit}));
  let counts = {tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0};
  if (resume?.unitCounts) counts = addCounts(counts, resume.unitCounts);
  if (resume?.rerunUnit.length) {
    const tapFile = path.join(repo, 'output/release-gate/resume-unit.tap');
    run(node, ['--test', '--test-reporter=spec', '--test-reporter=tap', '--test-reporter-destination', 'stdout', '--test-reporter-destination', tapFile, ...resume.rerunUnit.map(file => path.join('tests', file))], repo, env);
    const rerunTap = await fs.readFile(tapFile, 'utf8');
    verifyRecoveredCases(rerunTap, resume.failedCases);
    const rerunCounts = parseTapCounts(rerunTap);
    if (rerunCounts.tests <= 0 || rerunCounts.fail !== 0 || rerunCounts.cancelled !== 0) throw Error('RESUME_UNIT_RERUN_FAILED');
    if (resume.refreshAllSelectedUnits) counts = addCounts(counts, rerunCounts);
    else {
      counts.fail -= resume.failedCases.length;
      counts.pass += resume.failedCases.length;
    }
    resume.rerunUnitCounts = rerunCounts;
  }
  else if (!resume && selected.unit.length) {
    const tapDirectory = path.join(repo, 'output/release-gate');
    await fs.mkdir(tapDirectory, {recursive: true});
    const tapFile = path.join(tapDirectory, 'focused-unit.tap');
    const concurrency = process.env.BPA_TEST_CONCURRENCY;
    const testArgs = ['--test', '--test-reporter=spec', '--test-reporter=tap', '--test-reporter-destination', 'stdout', '--test-reporter-destination', tapFile];
    if (concurrency !== undefined) testArgs.push('--test-concurrency=' + concurrency);
    run(node, [...testArgs, ...selected.unit.map(file => path.join('tests', file))], repo, env);
    counts = addCounts(counts, parseTapCounts(await fs.readFile(tapFile, 'utf8')));
  }
  const browserFiles = resume ? resume.rerun : selected.browser;
  const browserDir = resume ? 'output/release-gate/focused-browser-resume' : 'output/release-gate/focused-browser';
  if (resume) counts = addCounts(counts, browserRowCounts(resume.kept));
  if (browserFiles.length) {
    const browserOut = path.join(repo, browserDir);
    run(node, [path.join(repo, 'scripts/test-browser.mjs'), '--output', browserDir, '--allow-skips', '--files', ...browserFiles], repo, env);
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
  if (!options.dryRun) receipt = await writeGateReceipt(repo, node, counts, resume);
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
