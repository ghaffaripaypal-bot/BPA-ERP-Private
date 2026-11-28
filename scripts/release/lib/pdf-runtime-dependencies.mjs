import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {hash} from './identity.mjs';

const filenames = ['package.json', 'package-lock.json'];
const pdfDependencies = {'@react-pdf/renderer': '4.9.2', react: '19.2.6'};
// Canonical SHA-256 of the 57 new npm lock records reviewed with the Persian PDF renderer.
const reviewedLockAdditionsSha256 = '739a8d950696749b9241bccbd38d7c72ced92bd19558a02a8510bff177b4597d';
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

async function readRegularFile(directory, name) {
  const filename = path.join(directory, name);
  try {
    if ((await fs.lstat(filename)).isFile()) return await fs.readFile(filename);
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
  }
  return null;
}

function committedFile(repo, commit, name) {
  const source = 'deployment/node-host/' + name;
  const options = {cwd: repo, windowsHide: true};
  const [entry, trackedPath] = execFileSync('git', ['ls-tree', '-z', commit, '--', source], options)
    .toString('utf8').split('\t');
  if (!/^100(?:644|755) blob [a-f0-9]{40}$/.test(entry) || trackedPath !== source + '\0') return null;
  return execFileSync('git', ['cat-file', 'blob', commit + ':' + source], options);
}

function sortObjectKeys(value) {
  if (Array.isArray(value)) return value.map(sortObjectKeys);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortObjectKeys(value[key])]));
}

function isRegistryPackage(key, record) {
  const name = key.slice('node_modules/'.length);
  if (!key.startsWith('node_modules/') || !/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/.test(name) || !isRecord(record)) return false;
  const {version, resolved, integrity} = record;
  return typeof version === 'string' && /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version) &&
    resolved === `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz` &&
    typeof integrity === 'string' && /^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity);
}

function lockMatchesManifest(lock, root, manifest) {
  return lock.lockfileVersion === 3 && lock.requires === true && lock.name === manifest.name &&
    isDeepStrictEqual(root, {name: manifest.name, dependencies: manifest.dependencies, engines: manifest.engines});
}

function isReviewedTransition([oldManifest, oldLock], [newManifest, newLock]) {
  if (![oldManifest, oldLock, newManifest, newLock].every(isRecord)) return false;
  const {dependencies: oldDependencies, ...oldMetadata} = oldManifest;
  const {dependencies: newDependencies, ...newMetadata} = newManifest;
  if (!isRecord(oldDependencies) || Object.keys(pdfDependencies).some(name => Object.hasOwn(oldDependencies, name)) ||
      !isDeepStrictEqual(oldMetadata, newMetadata) || !isDeepStrictEqual(newDependencies, {...oldDependencies, ...pdfDependencies})) return false;

  const {packages: oldPackages, ...oldLockMetadata} = oldLock;
  const {packages: newPackages, ...newLockMetadata} = newLock;
  if (!isRecord(oldPackages) || !isRecord(newPackages) || !isDeepStrictEqual(oldLockMetadata, newLockMetadata) ||
      !lockMatchesManifest(oldLock, oldPackages[''], oldManifest) || !lockMatchesManifest(newLock, newPackages[''], newManifest)) return false;
  if (Object.entries(oldPackages).some(([key, record]) => key !== '' && !isDeepStrictEqual(record, newPackages[key]))) return false;

  const additions = Object.keys(newPackages).filter(key => !Object.hasOwn(oldPackages, key)).sort();
  if (additions.length !== 57 || !additions.every(key => isRegistryPackage(key, newPackages[key]))) return false;
  const reviewedRecords = additions.map(key => [key, sortObjectKeys(newPackages[key])]);
  return hash(JSON.stringify(reviewedRecords)) === reviewedLockAdditionsSha256;
}

export async function verifyPdfRuntimeDependencyPair({repo, commit, baselineStage, stage, changedRuntime, previous, current}) {
  if (!/^[a-f0-9]{40}$/.test(commit) || !filenames.every(name => changedRuntime.includes(name) && previous[name] && current[name])) return false;
  const before = [], after = [];
  for (const name of filenames) {
    const [oldBytes, newBytes] = await Promise.all([readRegularFile(baselineStage, name), readRegularFile(stage, name)]);
    if (!oldBytes || !newBytes || hash(oldBytes) !== previous[name] || hash(newBytes) !== current[name]) return false;
    const committed = committedFile(repo, commit, name);
    if (!committed || !committed.equals(newBytes)) return false;
    try {
      before.push(JSON.parse(oldBytes));
      after.push(JSON.parse(newBytes));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return false;
    }
  }
  return isReviewedTransition(before, after);
}
