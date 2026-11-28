import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import path from 'node:path';

export async function loadRegistry(file) {
  const loaded = await import(pathToFileURL(file).href + '?t=' + Date.now());
  return loaded.releaseMigrations;
}

export function migrationDelta(prior, next) {
  const priorIds = prior.map(row => row.id);
  const added = next.filter(row => !priorIds.includes(row.id));
  if (next.slice(0, prior.length).some((row, index) => row.id !== priorIds[index])) throw Error('MIGRATION_REGISTRY_REORDERED');
  if (next.length !== prior.length + added.length) throw Error('UNEXPECTED_MIGRATION_REGISTRY');
  return {
    added,
    additive: added.filter(row => row.mode === 'additive'),
    publisher: added.filter(row => row.mode === 'publisher'),
    files: added.map(row => row.file),
    ids: added.map(row => row.id),
  };
}

export async function candidateMigrationDelta(repo, baselineStage, candidateRegistryFile) {
  const prior = await loadRegistry(path.join(baselineStage, 'release-migrations.mjs'));
  const next = await loadRegistry(candidateRegistryFile);
  return {prior, next, ...migrationDelta(prior, next)};
}

// Obtain the bytes from the reviewed commit, independently of the stage and working copy.
export function committedDiskBackupDigest(repo,commit){
  if(!/^[a-f0-9]{40}$/.test(commit))throw Error('RELEASE_COMMIT_INVALID');
  const name='deployment/node-host/disk-backups.mjs';
  const entry=execFileSync('git',['ls-tree',commit,'--',name],{cwd:repo,encoding:'utf8',windowsHide:true});
  if(!/^100(?:644|755) blob [a-f0-9]{40}\tdeployment\/node-host\/disk-backups\.mjs\r?\n$/.test(entry))throw Error('DISK_BACKUP_SOURCE_NOT_TRACKED');
  const bytes=execFileSync('git',['cat-file','blob',commit+':'+name],{cwd:repo,windowsHide:true});
  return createHash('sha256').update(bytes).digest('hex');
}

export function expectedRuntimeChanges(delta, {stagedPushSha256, sourcePushSha256, previousDiskBackupSha256, stagedDiskBackupSha256, committedDiskBackupSha256, pdfRuntimeDependenciesVerified} = {}) {
  const required = ['private-config.json', ...delta.files.map(name => 'release-migrations/' + name)];
  if (delta.files.length) required.push('release-migrations.mjs');
  const allowed = new Set(required.concat(['routes.mjs', 'cloud-backups.mjs', 'application-jobs.mjs', 'jobs.mjs', 'server.mjs', 'http.mjs', 'scheduler.mjs', 'backup.mjs', 'files.mjs', 'sqlite.mjs']));
  if (/^[a-f0-9]{64}$/.test(stagedPushSha256) && stagedPushSha256 === sourcePushSha256) allowed.add('push.mjs');
  if (/^[a-f0-9]{64}$/.test(previousDiskBackupSha256) && /^[a-f0-9]{64}$/.test(stagedDiskBackupSha256) && stagedDiskBackupSha256 === committedDiskBackupSha256) allowed.add('disk-backups.mjs');
  if (pdfRuntimeDependenciesVerified === true) {
    allowed.add('package.json');
    allowed.add('package-lock.json');
  }
  return {required, allowed};
}

// A migration file that the Live baseline already registers counts as unchanged only when its bytes are
// identical after converting CRLF to LF (a baseline staged from a CRLF checkout). Any other difference,
// and every new or unregistered file, stays in the runtime delta and is judged exactly as before.
export async function splitLineEndingOnlyMigrations({changed, registered, newFiles, previous, current, readPrevious, readCurrent}) {
  const known = new Set(registered.map(name => 'release-migrations/' + name));
  const fresh = new Set(newFiles.map(name => 'release-migrations/' + name));
  const lf = bytes => Buffer.from(Buffer.from(bytes).toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
  const runtime = [], lineEndingOnly = [];
  for (const name of changed) {
    if (known.has(name) && !fresh.has(name) && previous[name] && current[name]) {
      const [before, after] = await Promise.all([readPrevious(name), readCurrent(name)]);
      if (lf(before).equals(lf(after))) { lineEndingOnly.push(name); continue; }
    }
    runtime.push(name);
  }
  return {runtime, lineEndingOnly};
}
