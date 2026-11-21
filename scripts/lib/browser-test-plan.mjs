import {readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {listChangedFiles, listTestInventory, matchesKey, selectFocusedTests} from '../release/lib/focused-tests.mjs';

export const DEFAULT_JOBS = 2;
export const DEFAULT_TIMEOUT_MS = 900_000;

export function defaultOutputDir(now = new Date()) {
  return 'output/browser-tests/' + now.toISOString().replaceAll(/[:.]/g, '-');
}

export function parseJobs(value, label = '--jobs') {
  const jobs = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(jobs) || jobs < 1) throw Error(label + ' must be an integer >= 1');
  return jobs;
}

export function defaultJobs(env = process.env) {
  if (env.BPA_BROWSER_JOBS === undefined || env.BPA_BROWSER_JOBS === '') return DEFAULT_JOBS;
  return parseJobs(env.BPA_BROWSER_JOBS, 'BPA_BROWSER_JOBS');
}

export function parseSharedBrowser(env = process.env, flagDisabled = false) {
  if (flagDisabled) return false;
  const raw = env.BPA_BROWSER_SHARED;
  if (raw === undefined || raw === '') return true;
  if (raw === '0' || raw === 'false') return false;
  if (raw === '1' || raw === 'true') return true;
  throw Error('BPA_BROWSER_SHARED must be 1, 0, true, or false');
}

export function parseBrowserTestArgs(argv, {now = new Date(), env = process.env} = {}) {
  const args = [...argv];
  const result = {
    requested: [],
    areas: [],
    changed: null,
    output: defaultOutputDir(now),
    timeoutMs: DEFAULT_TIMEOUT_MS,
    allowSkips: false,
    jobs: defaultJobs(env),
    sharedBrowser: parseSharedBrowser(env, false),
  };
  let jobsFromFlag = false;
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === '--files') {
      while (args[index + 1] && !args[index + 1].startsWith('--')) {
        result.requested.push(...args[++index].split(',').map(value => value.trim()).filter(Boolean));
      }
      if (!result.requested.length) throw Error('--files needs at least one file');
    } else if (flag === '--area') {
      while (args[index + 1] && !args[index + 1].startsWith('--')) {
        result.areas.push(...args[++index].split(',').map(value => value.trim()).filter(Boolean));
      }
      if (!result.areas.length) throw Error('--area needs at least one area name');
    } else if (flag === '--changed') {
      const next = args[index + 1];
      if (next && !next.startsWith('--')) result.changed = args[++index];
      else result.changed = 'master';
    } else if (flag === '--output') result.output = args[++index];
    else if (flag === '--timeout-ms') result.timeoutMs = Number(args[++index]);
    else if (flag === '--allow-skips') result.allowSkips = true;
    else if (flag === '--jobs') {
      result.jobs = parseJobs(args[++index]);
      jobsFromFlag = true;
    } else if (flag === '--no-shared-browser') result.sharedBrowser = false;
    else throw Error('Unknown option: ' + flag);
  }
  if (!jobsFromFlag) result.jobs = defaultJobs(env);
  if (!result.output || !Number.isFinite(result.timeoutMs) || result.timeoutMs <= 0) {
    throw Error('Invalid output or timeout');
  }
  const selectors = [result.requested.length > 0, result.areas.length > 0, result.changed != null].filter(Boolean);
  if (selectors.length > 1) throw Error('Use only one of --files, --area, or --changed');
  return result;
}

export function listBrowserTests(root) {
  return readdirSync(path.join(root, 'tests')).filter(file => file.endsWith('.browser.test.mjs')).sort();
}

export function normalizeTestFile(file) {
  return String(file || '').replace(/\\/g, '/').replace(/^tests\//, '');
}

export function selectRequestedFiles(requested, available) {
  const files = [...new Set(requested.map(normalizeTestFile))];
  for (const file of files) {
    if (!available.includes(file)) throw Error('Unknown browser test: ' + file);
  }
  return files;
}

export function selectAreaFiles(areas, available) {
  const files = [];
  for (const area of areas) {
    const key = String(area || '').trim().replace(/\\/g, '/').replace(/^tests\//, '').replace(/\.browser\.test\.mjs$/, '');
    if (!key) throw Error('Unknown browser test area: ' + area);
    const hits = available.filter(name => matchesKey(name, key));
    if (!hits.length) throw Error('No browser tests for area: ' + area);
    for (const hit of hits) if (!files.includes(hit)) files.push(hit);
  }
  return files;
}

export function listWorkingTreeChanges(repo, since = 'master') {
  if (!since) throw Error('--changed needs a git ref');
  const names = new Set(listChangedFiles(repo, since, 'HEAD'));
  const working = execFileSync('git', ['diff', '--name-only', since], {
    cwd: repo, encoding: 'utf8', windowsHide: true,
  });
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
    cwd: repo, encoding: 'utf8', windowsHide: true,
  });
  for (const file of (working + '\n' + untracked).split(/\r?\n/).filter(Boolean)) names.add(file);
  return [...names];
}

export function selectChangedBrowserFiles(repo, since = 'master') {
  const inventory = listTestInventory(repo);
  const selected = selectFocusedTests({
    changedFiles: listWorkingTreeChanges(repo, since),
    unitTests: inventory.unit,
    browserTests: inventory.browser,
  }).browser;
  if (!selected.length) throw Error('No browser tests matched changes since ' + since);
  return selected;
}

export function resolveBrowserFiles(plan, {root, available = listBrowserTests(root)} = {}) {
  if (plan.requested.length) return selectRequestedFiles(plan.requested, available);
  if (plan.areas.length) return selectAreaFiles(plan.areas, available);
  if (plan.changed != null) return selectChangedBrowserFiles(root, plan.changed);
  return available;
}

export const HELP = `node scripts/test-browser.mjs [--files name.browser.test.mjs ...] [--area leave] [--changed [ref]] [--jobs 2] [--no-shared-browser] [--output output/path] [--timeout-ms 900000] [--allow-skips]
Runs local fixtures only. Historical SQLite sources: BPA_BOM_STAGE_SOURCE, BPA_READY_COPY_SOURCE.

--area leave        Run tests whose name is or starts with that area, e.g. leave-*.browser.test.mjs
--changed [ref]     Run browser tests for files changed since ref (default master), including the working tree
--jobs N            Run up to N test files in parallel (default 2, or BPA_BROWSER_JOBS)
--no-shared-browser Launch a fresh browser in each file (default reuses one Chromium server)
`;
