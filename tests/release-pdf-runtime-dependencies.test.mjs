import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {hash} from '../scripts/release/lib/identity.mjs';
import {expectedRuntimeChanges} from '../scripts/release/lib/migrations.mjs';
import {verifyPdfRuntimeDependencyPair} from '../scripts/release/lib/pdf-runtime-dependencies.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const filenames = ['package.json', 'package-lock.json'];
const sourceDir = 'deployment/node-host';
const addedPackages = [
  '@babel/runtime', '@noble/ciphers', '@noble/hashes', '@react-pdf/fns', '@react-pdf/font',
  '@react-pdf/hyphenate', '@react-pdf/image', '@react-pdf/layout', '@react-pdf/paginate',
  '@react-pdf/primitives', '@react-pdf/reconciler', '@react-pdf/render', '@react-pdf/renderer',
  '@react-pdf/stylesheet', '@react-pdf/svg', '@react-pdf/textkit', '@react-pdf/types',
  '@types/fontkit', '@types/node', 'abs-svg-path', 'base64-js', 'bidi-js', 'brotli',
  'color-name', 'color-string', 'dfa', 'emoji-regex-xs', 'events', 'fflate', 'fontkit',
  'hsl-to-hex', 'hsl-to-rgb-for-reals', 'hyphen', 'is-url', 'jay-peg', 'js-tokens',
  'linebreak', 'loose-envify', 'media-engine', 'normalize-svg-path', 'object-assign',
  'parse-svg-path', 'pdfkit', 'png-js', 'postcss-value-parser', 'prop-types', 'queue',
  'react', 'react-is', 'require-from-string', 'restructure', 'scheduler', 'svg-arc-to-cubic-bezier',
  'undici-types', 'unicode-properties', 'unicode-trie', 'yoga-layout',
];

function git(cwd, ...args) {
  return execFileSync('git', args, {cwd, windowsHide: true});
}

function committedPair(commit) {
  return Object.fromEntries(filenames.map(name => [name, git(repo, 'cat-file', 'blob', `${commit}:${sourceDir}/${name}`)]));
}

const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const fileHashes = pair => Object.fromEntries(Object.entries(pair).map(([name, bytes]) => [name, hash(bytes)]));

async function writePair(directory, pair) {
  await fs.mkdir(directory, {recursive: true});
  await Promise.all(Object.entries(pair).map(([name, bytes]) => fs.writeFile(path.join(directory, name), bytes)));
}

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bpa-pdf-package-seal-test-'));
  t.after(() => fs.rm(directory, {force: true, recursive: true}));
  const commit = git(repo, 'rev-parse', 'HEAD').toString().trim();
  const newPair = committedPair(commit);
  const oldManifest = JSON.parse(newPair['package.json']);
  const oldLock = JSON.parse(newPair['package-lock.json']);
  for (const name of ['@react-pdf/renderer', 'react']) {
    delete oldManifest.dependencies[name];
    delete oldLock.packages[''].dependencies[name];
  }
  for (const name of addedPackages) delete oldLock.packages[`node_modules/${name}`];
  const oldPair = {'package.json': jsonBytes(oldManifest), 'package-lock.json': jsonBytes(oldLock)};
  const baselineStage = path.join(directory, 'baseline');
  const stage = path.join(directory, 'candidate');
  await Promise.all([writePair(baselineStage, oldPair), writePair(stage, newPair)]);
  return {repo, commit, baselineStage, stage, changedRuntime: filenames, previous: fileHashes(oldPair), current: fileHashes(newPair), newPair, oldPair, directory};
}

test('admits the exact reviewed package and lock as a pair, preserving migration and private-config requirements', async t => {
  const input = await fixture(t);
  const verified = await verifyPdfRuntimeDependencyPair(input);
  assert.equal(verified, true);
  const expected = expectedRuntimeChanges({files: ['example.sql']}, {pdfRuntimeDependenciesVerified: verified});
  assert.deepEqual(expected.required, ['private-config.json', 'release-migrations/example.sql', 'release-migrations.mjs']);
  assert.equal(expected.allowed.has('package.json'), true);
  assert.equal(expected.allowed.has('package-lock.json'), true);
  assert.equal(expected.allowed.has('Dockerfile'), false);
  for (const name of filenames) assert.equal(expectedRuntimeChanges({files: []}).allowed.has(name), false);
});

test('rejects partial pairs, missing baseline bytes, a non-regular path and staged bytes different from Git', async t => {
  const input = await fixture(t);
  const name = 'package-lock.json';
  assert.equal(await verifyPdfRuntimeDependencyPair({...input, changedRuntime: ['package.json']}), false);
  assert.equal(await verifyPdfRuntimeDependencyPair({...input, previous: {'package.json': input.previous['package.json']}}), false);
  assert.equal(await verifyPdfRuntimeDependencyPair({...input, commit: 'HEAD'}), false);
  await fs.unlink(path.join(input.baselineStage, name));
  assert.equal(await verifyPdfRuntimeDependencyPair(input), false);
  await fs.mkdir(path.join(input.baselineStage, name));
  assert.equal(await verifyPdfRuntimeDependencyPair(input), false);
  await fs.rmdir(path.join(input.baselineStage, name));
  await writePair(input.baselineStage, input.oldPair);
  const changed = Buffer.concat([input.newPair[name], Buffer.from('\n')]);
  await fs.writeFile(path.join(input.stage, name), changed);
  assert.equal(await verifyPdfRuntimeDependencyPair(input), false);
  assert.equal(await verifyPdfRuntimeDependencyPair({...input, current: {...input.current, [name]: hash(changed)}}), false);
});

test('rejects unreviewed differences even when the stages match their Git source', async t => {
  const input = await fixture(t);
  const scratchRepo = path.join(input.directory, 'git');
  const scratchSource = path.join(scratchRepo, sourceDir);
  await fs.mkdir(scratchSource, {recursive: true});
  git(scratchRepo, 'init', '--quiet');
  git(scratchRepo, 'config', '--local', 'core.autocrlf', 'false');
  function commitScratch(description) {
    git(scratchRepo, '-c', 'user.name=Test Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=./disabled-hooks', 'commit', '--quiet', '--allow-empty', '-m', description);
    return git(scratchRepo, 'rev-parse', 'HEAD').toString().trim();
  }
  await writePair(scratchSource, input.newPair);
  git(scratchRepo, 'add', '--', sourceDir);
  assert.equal(await verifyPdfRuntimeDependencyPair({...input, repo: scratchRepo, commit: commitScratch('reviewed pair')}), true);
  const cases = {
    'manifest scripts': app => { app.scripts = {preinstall: 'echo test'}; },
    'old dependency replaced (including aliases)': (app, lock) => {
      app.dependencies.tar = lock.packages[''].dependencies.tar = 'npm:tar@7.5.22';
    },
    'renderer supplied as alias': (app, lock) => {
      app.dependencies['@react-pdf/renderer'] = lock.packages[''].dependencies['@react-pdf/renderer'] = 'npm:@react-pdf/renderer@4.9.2';
    },
    'different lockfile format': (_app, lock) => { lock.lockfileVersion = 2; },
    'lock root dependency mismatch': (_app, lock) => { lock.packages[''].dependencies.react = '19.2.5'; },
    'old lock record changed': (_app, lock) => { lock.packages['node_modules/tar'].license = 'other'; },
    'new package does not use registry': (_app, lock) => { lock.packages['node_modules/fontkit'].resolved = 'https://example.invalid/p.tgz'; },
    'new integrity missing': (_app, lock) => { delete lock.packages['node_modules/fontkit'].integrity; },
    'new transitive dependency metadata changed': (_app, lock) => { lock.packages['node_modules/fontkit'].license = 'other'; },
    'new install script': (_app, lock) => { lock.packages['node_modules/fontkit'].hasInstallScript = true; },
  };
  for (const [description, mutate] of Object.entries(cases)) {
    const app = JSON.parse(input.newPair['package.json']);
    const lock = JSON.parse(input.newPair['package-lock.json']);
    mutate(app, lock);
    const pair = {'package.json': jsonBytes(app), 'package-lock.json': jsonBytes(lock)};
    await Promise.all([writePair(scratchSource, pair), writePair(input.stage, pair)]);
    git(scratchRepo, 'add', '--', sourceDir);
    const commit = commitScratch(description);
    assert.equal(await verifyPdfRuntimeDependencyPair({...input, repo: scratchRepo, commit, current: fileHashes(pair)}), false, description);
  }

  await Promise.all([writePair(scratchSource, input.newPair), writePair(input.stage, input.newPair)]);
  git(scratchRepo, 'add', '--', sourceDir);
  // Change only the tracked mode. This exercises the symlink gate without requiring Windows Developer Mode.
  const sourceName = `${sourceDir}/package.json`;
  const blob = git(scratchRepo, 'hash-object', sourceName).toString().trim();
  git(scratchRepo, 'update-index', '--cacheinfo', `120000,${blob},${sourceName}`);
  assert.equal(await verifyPdfRuntimeDependencyPair({...input, repo: scratchRepo, commit: commitScratch('tracked symlink')}), false);
});
