import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {git, loadCandidate} from './lib/identity.mjs';
import {resolveNode24} from './lib/node24.mjs';
import {findReusableGateReceipt, currentNodeMajor} from './lib/gate-receipt.mjs';
import {writeExclusive, readJson} from './lib/io.mjs';

export async function readDistFingerprint(repo, node) {
  return execFileSync(node, [path.join(repo, 'scripts/release-gate-dist-fingerprint.mjs')], {cwd: repo, encoding: 'utf8', windowsHide: true}).trim();
}

function ensureNodeModules(repo, work) {
  const target = path.join(work, 'node_modules');
  const source = path.join(repo, 'node_modules');
  if (fs.existsSync(target) || !fs.existsSync(source)) return;
  if (process.platform === 'win32') {
    execFileSync('cmd.exe', ['/c', 'mklink', '/J', target, source], {windowsHide: true, stdio: 'pipe'});
  } else {
    fs.symlinkSync(source, target, 'dir');
  }
}

function runLogged(node, args, cwd, env, logFile) {
  try {
    const output = execFileSync(node, args, {cwd, env, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
    fs.writeFileSync(logFile, output);
  } catch (error) {
    fs.writeFileSync(logFile, String(error.stdout || '') + String(error.stderr || error.message || ''));
    throw error;
  }
}

export async function buildCandidate(repo, {forceGate = false} = {}) {
  const candidate = await loadCandidate(repo);
  const node = resolveNode24();
  const distSha = await readDistFingerprint(repo, node);
  const reusable = await findReusableGateReceipt(repo, {headTree: candidate.tree, nodeMajor: currentNodeMajor(), distSha});
  if (!reusable || (forceGate && !reusable.exact)) throw Error('RELEASE_GATE_RECEIPT_REQUIRED');
  const work = path.join(candidate.out, 'worktree');
  try {
    execFileSync('git', ['worktree', 'add', '--detach', work, candidate.commit], {cwd: repo, stdio: 'pipe', windowsHide: true});
  } catch (error) {
    const text = String(error.stderr || error.message || '');
    if (!/already registered|already exists/i.test(text)) throw error;
  }
  if (git(work, 'rev-parse', 'HEAD') !== candidate.commit || git(work, 'status', '--porcelain')) throw Error('EXACT_CLEAN_RELEASE_REQUIRED');
  ensureNodeModules(repo, work);
  const env = {...process.env, WRANGLER_LOG_PATH: path.join(work, '.wrangler/wrangler.log'), PATH: path.dirname(node) + path.delimiter + (process.env.PATH || '')};
  await fsp.mkdir(candidate.out, {recursive: true});
  runLogged(node, ['node_modules/vinext/dist/cli.js', 'build'], work, env, path.join(candidate.out, 'build.log'));
  runLogged(node, [path.join(work, 'scripts/sync-prerendered-shell.mjs')], work, env, path.join(candidate.out, 'sync-shell.log'));
  runLogged(node, [path.join(work, 'scripts/prepare-liara-release.mjs')], work, env, path.join(candidate.out, 'stage.log'));
  if (git(work, 'rev-parse', 'HEAD') !== candidate.commit || git(work, 'status', '--porcelain')) throw Error('CANDIDATE_CHANGED_DURING_BUILD');
  const release = await readJson(path.join(work, 'output/liara-migration/code-release.json'));
  if (release.version !== candidate.version || release.commit !== candidate.commit || release.app !== candidate.app || release.origin !== candidate.origin || release.containsSeed !== false || !/^deploy-release-\d+$/.test(release.stage)) {
    throw Error('WRONG_CANONICAL_RELEASE');
  }
  const result = {candidate: {version: candidate.version, commit: candidate.commit, message: candidate.message}, work, node, gate: {file: reusable.file, exact: reusable.exact}, stage: path.join(work, 'output/liara-migration', release.stage), release};
  await writeExclusive(path.join(candidate.out, 'build-result.json'), result);
  return result;
}
