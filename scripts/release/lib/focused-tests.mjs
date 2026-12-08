import {execFileSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import path from 'node:path';

const PAGE_UNIT = Object.freeze(['version-banner.test.mjs', 'rendered-html.test.mjs', 'section-list-load.test.mjs']);
const PAGE_BROWSER = Object.freeze([]);
const RELEASE_TOOL_UNIT = Object.freeze(['release-tool.test.mjs', 'focused-release-gate.test.mjs', 'release-pdf-runtime-dependencies.test.mjs']);
const GENERIC_FILES = new Set(['route', 'index', 'handler', 'server', 'client', 'types', 'style', 'styles', 'utils', 'helpers', 'mod']);
const GENERIC_KEYS = new Set(['app', 'api', 'lib', 'db', 'components', 'workspaces', 'scripts', 'tests', 'src', 'public', 'css', 'fixtures', 'pages', 'hooks']);
const IGNORED_TOP = new Set(['docs', 'README.md', 'LICENSE', '.gitignore', 'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'skills-lock.json']);

export function posixPath(file) {
  return String(file || '').replaceAll('\\', '/');
}

function kebabName(name) {
  return String(name || '')
    .replace(/\.[^.]+$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replaceAll('_', '-')
    .toLowerCase();
}

function stemKeys(stem) {
  const parts = kebabName(stem).split('-').filter(Boolean);
  const keys = [];
  for (let length = parts.length; length >= 1; length--) {
    const key = parts.slice(0, length).join('-');
    if (!GENERIC_KEYS.has(key) && !GENERIC_FILES.has(key)) keys.push(key);
  }
  return keys;
}

function testStem(file) {
  return String(file).replace(/\.browser\.test\.mjs$/, '').replace(/\.test\.mjs$/, '');
}

export function keysForChangedPath(file) {
  const normalized = posixPath(file).replace(/^\.\//, '');
  if (!normalized || normalized.endsWith('/')) return [];
  const top = normalized.split('/')[0];
  // 0.90.30 shipped with package.json bumped and APP_VERSION left behind, and a
  // version-only change selected no test at all. The page-shell version guard runs
  // on every package.json change instead of the whole product suite.
  if (normalized === 'package.json') return ['page'];
  if (IGNORED_TOP.has(normalized) || IGNORED_TOP.has(top) && top === 'docs') return [];
  if (normalized.startsWith('scripts/release/')
    || normalized === 'scripts/deploy-liara-current.ps1'
    || normalized === 'scripts/release-gate-dist-fingerprint.mjs') {
    return ['release-tool'];
  }
  if (normalized === 'app/page.tsx' || normalized === 'app/page.ts') return ['page'];

  if (normalized.startsWith('tests/')) {
    const base = path.posix.basename(normalized);
    if (base.endsWith('.test.mjs') || base.endsWith('.browser.test.mjs')) return stemKeys(testStem(base));
    return stemKeys(base);
  }

  const base = path.posix.basename(normalized);
  const dir = path.posix.basename(path.posix.dirname(normalized));
  const fileStem = kebabName(base);
  const fromFile = GENERIC_FILES.has(fileStem) ? stemKeys(dir) : stemKeys(base);
  return [...new Set(fromFile)];
}

export function matchesKey(testFile, key) {
  const stem = testStem(path.posix.basename(testFile));
  return stem === key || stem.startsWith(key + '-');
}

function addExisting(target, names, available) {
  for (const name of names) if (available.includes(name)) target.add(name);
}

function selectSuite(changedFiles, available, kind) {
  const picked = new Set();
  const availableSet = new Set(available);
  for (const file of changedFiles) {
    const normalized = posixPath(file);
    const base = path.posix.basename(normalized);
    if (availableSet.has(base) && normalized.startsWith('tests/')) picked.add(base);

    const keys = keysForChangedPath(normalized);
    if (keys.includes('page')) addExisting(picked, kind === 'browser' ? PAGE_BROWSER : PAGE_UNIT, available);
    if (keys.includes('release-tool')) addExisting(picked, kind === 'browser' ? [] : RELEASE_TOOL_UNIT, available);

    let matched = false;
    for (const key of keys) {
      if (key === 'page' || key === 'release-tool') continue;
      const hits = available.filter(name => matchesKey(name, key));
      if (hits.length) {
        hits.forEach(name => picked.add(name));
        matched = true;
        break;
      }
    }
    void matched;
  }
  return [...picked].sort();
}

export function selectFocusedTests({changedFiles, unitTests, browserTests}) {
  const files = [...changedFiles];
  return {
    unit: selectSuite(files, unitTests, 'unit'),
    browser: selectSuite(files, browserTests, 'browser'),
  };
}

export function pickLiveReleaseTag(tags, isAncestor) {
  const versions = [];
  for (const tag of tags || []) {
    const match = /^v(\d+)\.(\d+)\.(\d+)$/.exec(String(tag));
    if (!match || !isAncestor(tag)) continue;
    versions.push({tag, parts: [Number(match[1]), Number(match[2]), Number(match[3])]});
  }
  if (!versions.length) throw Error('LIVE_RELEASE_TAG_REQUIRED');
  versions.sort((left, right) => left.parts[0] - right.parts[0] || left.parts[1] - right.parts[1] || left.parts[2] - right.parts[2]);
  return versions.at(-1).tag;
}

export function listTestInventory(repo) {
  const names = readdirSync(path.join(repo, 'tests'));
  return {
    unit: names.filter(file => file.endsWith('.test.mjs') && !file.endsWith('.browser.test.mjs')).sort(),
    browser: names.filter(file => file.endsWith('.browser.test.mjs')).sort(),
  };
}

export function listChangedFiles(repo, since, until = 'HEAD') {
  if (!since) throw Error('LIVE_RELEASE_TAG_REQUIRED');
  const output = execFileSync('git', ['diff', '--name-only', since, until], {cwd: repo, encoding: 'utf8', windowsHide: true});
  return output.split(/\r?\n/).filter(Boolean);
}

export function resolveLiveReleaseTag(repo, head = 'HEAD') {
  const tags = execFileSync('git', ['tag', '--list', 'v*'], {cwd: repo, encoding: 'utf8', windowsHide: true})
    .split(/\r?\n/).filter(Boolean);
  return pickLiveReleaseTag(tags, tag => {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', tag, head], {cwd: repo, encoding: 'utf8', windowsHide: true, stdio: 'ignore'});
      return true;
    } catch {
      return false;
    }
  });
}
