import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {git} from './identity.mjs';

export const gateAllowedPaths = Object.freeze([
  'scripts/deploy-liara-current.ps1',
  'scripts/release-gate-dist-fingerprint.mjs',
]);

export const gateAllowedPatterns = Object.freeze([
  /^tests\/deploy-[^/]+\.guard\.test\.ps1$/,
  /^tests\/release-tool\.test\.mjs$/,
  /^docs\//,
  /^scripts\/release\//,
]);

export function gatePathAllowed(name) {
  return gateAllowedPaths.includes(name) || gateAllowedPatterns.some(pattern => pattern.test(name));
}

export function receiptShapeValid(receipt) {
  const tests = receipt?.tests;
  const counts = [tests?.tests, tests?.pass, tests?.fail, tests?.cancelled, tests?.skipped];
  return receipt?.schema === 1 && receipt?.gate === 'verify:release'
    && /^[a-f0-9]{40}$/.test(receipt.commit || '')
    && /^[a-f0-9]{40}$/.test(receipt.tree || '')
    && /^[a-f0-9]{64}$/.test(receipt.distSha || '')
    && /^[0-9]+$/.test(String(receipt.nodeMajor || ''))
    && counts.every(value => Number.isInteger(value))
    && tests.tests > 0 && tests.pass > 0 && tests.fail === 0 && tests.cancelled === 0;
}

export function treeDifferencesAllowed(repo, receiptTree, headTree) {
  if (receiptTree === headTree) return true;
  const names = git(repo, 'diff', '--name-only', '--no-renames', receiptTree, headTree).split(/\r?\n/).filter(Boolean);
  return names.every(gatePathAllowed);
}

export async function findReusableGateReceipt(repo, {headTree, nodeMajor, distSha, force = false} = {}) {
  if (force) return null;
  const directory = process.env.BPA_RELEASE_GATE_DIR || path.join(repo, 'output/release-gate');
  let entries;
  try { entries = await fs.readdir(directory, {withFileTypes: true}); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const files = entries.filter(entry => entry.isFile() && entry.name.endsWith('.json')).map(entry => path.join(directory, entry.name));
  const stats = await Promise.all(files.map(async file => ({file, mtime: (await fs.stat(file)).mtimeMs})));
  stats.sort((a, b) => b.mtime - a.mtime);
  for (const {file} of stats) {
    let receipt;
    try { receipt = JSON.parse(await fs.readFile(file, 'utf8')); }
    catch { continue; }
    if (!receiptShapeValid(receipt)) continue;
    if (String(receipt.nodeMajor) !== String(nodeMajor)) continue;
    if (!treeDifferencesAllowed(repo, receipt.tree, headTree)) continue;
    if (receipt.distSha !== distSha) continue;
    return {file, receipt, exact: receipt.tree === headTree};
  }
  return null;
}

export function currentNodeMajor(version = process.version) {
  const match = String(version).match(/^v(\d+)\./);
  if (!match) throw Error('NODE_VERSION_INVALID');
  return match[1];
}
