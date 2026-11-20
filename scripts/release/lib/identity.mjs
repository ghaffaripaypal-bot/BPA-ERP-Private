import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

export const hash = value => createHash('sha256').update(value).digest('hex');

export function releaseCode(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('RELEASE_VERSION_INVALID');
  return version.replaceAll('.', '');
}

export function releaseMessage(version, commit) {
  if (!/^[a-f0-9]{40}$/.test(commit)) throw Error('RELEASE_COMMIT_INVALID');
  return `BPA${releaseCode(version)} ${commit}`;
}

export function parseReleaseMessage(message) {
  const match = String(message || '').trim().match(/^BPA(\d+) ([a-f0-9]{40})$/);
  if (!match) throw Error('LIVE_RELEASE_MESSAGE_INVALID');
  return {code: match[1], commit: match[2]};
}

export function findGitRoot(start = process.cwd()) {
  let directory = path.resolve(start);
  for (;;) {
    try {
      return path.resolve(execFileSync('git', ['rev-parse', '--show-toplevel'], {cwd: directory, encoding: 'utf8', windowsHide: true}).trim());
    } catch {
      const parent = path.dirname(directory);
      if (parent === directory) throw Error('GIT_ROOT_NOT_FOUND');
      directory = parent;
    }
  }
}

export async function loadPlatform(repo) {
  const platform = JSON.parse(await fs.readFile(path.join(repo, 'deployment/active-platform.json'), 'utf8'));
  if (platform.platform !== 'liara' || !platform.app || !/^https:\/\//.test(platform.origin || '')) throw Error('ACTIVE_PLATFORM_INVALID');
  return platform;
}

export function git(repo, ...args) {
  return execFileSync('git', args, {cwd: repo, encoding: 'utf8', windowsHide: true}).trim();
}

export function assertCleanMaster(repo) {
  const branch = git(repo, 'symbolic-ref', '--quiet', '--short', 'HEAD');
  if (branch !== 'master') throw Error('PRODUCTION_REQUIRES_MASTER');
  const status = git(repo, '--no-optional-locks', 'status', '--porcelain=v1', '--untracked-files=all');
  if (status) throw Error('MASTER_WORKTREE_DIRTY');
  const commit = git(repo, 'rev-parse', '--verify', 'HEAD');
  if (!/^[a-f0-9]{40}$/.test(commit)) throw Error('RELEASE_COMMIT_INVALID');
  return commit;
}

export async function loadCandidate(repo, {requireCleanMaster = true} = {}) {
  const platform = await loadPlatform(repo);
  const pkg = JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf8'));
  const commit = requireCleanMaster ? assertCleanMaster(repo) : git(repo, 'rev-parse', '--verify', 'HEAD');
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw Error('RELEASE_VERSION_INVALID');
  const message = releaseMessage(pkg.version, commit);
  const out = path.join(repo, 'output', 'release', `${pkg.version}-${commit}`);
  return {repo, app: platform.app, origin: platform.origin, version: pkg.version, commit, message, out, tree: git(repo, 'rev-parse', '--verify', 'HEAD^{tree}')};
}

export async function manifest(stage) {
  const files = {};
  async function visit(rel = '') {
    for (const entry of await fs.readdir(path.join(stage, rel), {withFileTypes: true})) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) throw Error('STAGE_SYMLINK');
      if (entry.isDirectory()) await visit(name);
      else if (entry.isFile()) files[name] = hash(await fs.readFile(path.join(stage, name)));
    }
  }
  await visit();
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}

export function outputFile(out, name) {
  return path.join(out, name);
}
