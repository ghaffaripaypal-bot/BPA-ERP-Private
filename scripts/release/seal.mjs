import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash as sha} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {git, hash, loadCandidate, manifest} from './lib/identity.mjs';
import {candidateMigrationDelta, committedDiskBackupDigest, expectedRuntimeChanges, splitLineEndingOnlyMigrations} from './lib/migrations.mjs';
import {readJson, writeExclusive, same} from './lib/io.mjs';
import {verifyPdfRuntimeDependencyPair} from './lib/pdf-runtime-dependencies.mjs';

export async function sealCandidate(repo) {
  const candidate = await loadCandidate(repo);
  const preflight = await readJson(path.join(candidate.out, 'initial-readonly-preflight.json'));
  const built = await readJson(path.join(candidate.out, 'build-result.json'));
  if (preflight.candidate.commit !== candidate.commit || preflight.candidate.version !== candidate.version) throw Error('PREFLIGHT_CANDIDATE_MISMATCH');
  if (built.candidate.commit !== candidate.commit || built.release.commit !== candidate.commit) throw Error('BUILD_CANDIDATE_MISMATCH');
  if (git(repo, 'rev-parse', 'HEAD') !== candidate.commit || git(repo, 'status', '--porcelain') || JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf8')).version !== candidate.version) {
    throw Error('WRONG_CANDIDATE_COMMIT');
  }
  if (!preflight.runtimeVerified || !preflight.baseline?.stage) throw Error('BASELINE_STAGE_REQUIRED');
  const stage = built.stage;
  const files = await manifest(stage);
  const previous = await manifest(preflight.baseline.stage);
  const manifestSha256 = hash(JSON.stringify(files));
  const requireHost = createRequire(pathToFileURL(path.join(repo, 'deployment/node-host/package.json')));
  const tar = requireHost('tar');
  const baselineArchive = path.join(candidate.out, 'source-baseline-' + preflight.baseline.commit + '.tar.gz');
  try { await fs.access(baselineArchive); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await tar.c({cwd: preflight.baseline.stage, file: baselineArchive, gzip: true, portable: true, strict: true}, Object.keys(previous));
  }
  const baselineArchiveSha256 = hash(await fs.readFile(baselineArchive));
  const rawChangedRuntime = Object.keys({...previous, ...files}).filter(name => !name.startsWith('public/') && previous[name] !== files[name]).sort();
  const delta = await candidateMigrationDelta(repo, preflight.baseline.stage, path.join(stage, 'release-migrations.mjs'));
  const split = await splitLineEndingOnlyMigrations({changed: rawChangedRuntime, registered: delta.prior.map(row => row.file), newFiles: delta.files, previous, current: files,
    readPrevious: name => fs.readFile(path.join(preflight.baseline.stage, name)), readCurrent: name => fs.readFile(path.join(stage, name))});
  const changedRuntime = split.runtime, lineEndingOnlyMigrations = split.lineEndingOnly;
  if (lineEndingOnlyMigrations.length) process.stderr.write('seal: registered migration files differing only by CRLF->LF (content unchanged): ' + lineEndingOnlyMigrations.join(', ') + '\n');
  if (delta.publisher.length) throw Error('NEW_PUBLISHER_MIGRATION_NOT_REHEARSABLE');
  const pushChanged = changedRuntime.includes('push.mjs');
  const expected = expectedRuntimeChanges(delta, {
    previousDiskBackupSha256: previous['disk-backups.mjs'],
    stagedDiskBackupSha256: files['disk-backups.mjs'],
    committedDiskBackupSha256: changedRuntime.includes('disk-backups.mjs') ? committedDiskBackupDigest(repo,candidate.commit) : undefined,
    stagedPushSha256: files['push.mjs'],
    sourcePushSha256: pushChanged ? hash(await fs.readFile(path.join(repo, 'deployment/node-host/push.mjs'))) : undefined,
    pdfRuntimeDependenciesVerified: await verifyPdfRuntimeDependencyPair({repo, commit: candidate.commit, baselineStage: preflight.baseline.stage, stage, changedRuntime, previous, current: files}),
  });
  if (changedRuntime.some(name => !expected.allowed.has(name)) || expected.required.some(name => !changedRuntime.includes(name) || !files[name])) {
    throw Error('UNEXPECTED_RUNTIME_DELTA');
  }
  if (!same(JSON.parse(await fs.readFile(path.join(stage, 'private-config.json'), 'utf8')), {origin: candidate.origin, version: candidate.version})) {
    throw Error('UNEXPECTED_PRIVATE_CONFIG');
  }
  const migrationDiff = git(repo, 'diff', '--name-only', preflight.baseline.commit, candidate.commit, '--', 'drizzle', 'db/schema.ts', 'deployment/node-host', 'deployment/active-platform.json').split(/\r?\n/).filter(Boolean).sort();
  const allowedDiff = new Set([
    ...delta.files.flatMap(name => ['drizzle/' + name, 'deployment/node-host/release-migrations/' + name]),
    ...(delta.files.length ? ['deployment/node-host/release-migrations.mjs'] : []),
    'db/schema.ts',
    ...changedRuntime.filter(name => !name.startsWith('release-migrations/') && name !== 'private-config.json').map(name => 'deployment/node-host/' + name),
  ]);
  if (migrationDiff.some(name => !allowedDiff.has(name))) throw Error('UNEXPECTED_SCHEMA_OR_PLATFORM_DELTA');
  if (JSON.stringify(built.release.releaseMigrations) !== JSON.stringify([...delta.prior.map(row => row.id), ...delta.ids])) throw Error('UNEXPECTED_MIGRATION_REGISTRY');
  for (const name of delta.files) {
    const packaged = files['release-migrations/' + name];
    if (packaged !== hash(await fs.readFile(path.join(repo, 'drizzle', name))) || packaged !== hash(await fs.readFile(path.join(repo, 'deployment/node-host/release-migrations', name)))) {
      throw Error('MIGRATION_MIRROR_DRIFT');
    }
  }
  if (delta.added.some(row => row.mode !== 'additive')) throw Error('MIGRATION_MODE_NOT_ADDITIVE');
  const allAssets = Object.keys(files).filter(name => name.startsWith('public/'));
  const privateAssets = allAssets.filter(name => name.slice(7).split('/').some(part => part.startsWith('.'))).sort();
  if (!same(privateAssets, ['public/.assetsignore', 'public/.vite/manifest.json'])) throw Error('UNEXPECTED_HIDDEN_ASSETS');
  const archive = path.join(candidate.out, 'source-' + candidate.version + '-' + candidate.commit + '.tar.gz');
  try { await fs.access(archive); throw Error('ARCHIVE_EXISTS'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await tar.c({cwd: stage, file: archive, gzip: true, portable: true, strict: true}, Object.keys(files));
  const pending = [];
  await tar.t({file: archive, strict: true, onentry(entry) {
    const name = entry.path.replace(/^\.\//, '');
    if (entry.type !== 'File' || name.split('/').includes('..') || name.startsWith('/') || !Object.hasOwn(files, name)) throw Error('UNEXPECTED_ARCHIVE_ENTRY');
    pending.push(new Promise((resolve, reject) => {
      const hasher = sha('sha256');
      entry.on('data', chunk => hasher.update(chunk));
      entry.on('end', () => resolve([name, hasher.digest('hex')]));
      entry.on('error', reject);
    }));
  }});
  const pairs = await Promise.all(pending);
  const members = Object.fromEntries(pairs);
  if (pairs.length !== Object.keys(files).length || Object.keys(members).length !== pairs.length || Object.entries(files).some(([name, value]) => members[name] !== value)) {
    throw Error('ARCHIVE_CONTENT_MISMATCH');
  }
  if (!same(await manifest(stage), files) || git(repo, 'rev-parse', 'HEAD') !== candidate.commit || git(repo, 'status', '--porcelain')) throw Error('CANDIDATE_DRIFT');
  const proof = {
    protocol: 'bpa-erp-local-canonical-seal',
    at: new Date().toISOString(),
    version: candidate.version,
    commit: candidate.commit,
    app: candidate.app,
    origin: candidate.origin,
    sourceRoot: repo,
    stage,
    archive,
    archiveSha256: hash(await fs.readFile(archive)),
    manifestSha256,
    files,
    counts: {
      archiveMembers: pairs.length,
      runtimeFiles: Object.keys(files).filter(name => !name.startsWith('public/') && !name.startsWith('.')).length,
      publicAssets: allAssets.length - privateAssets.length,
      privateMetadata: privateAssets.length,
    },
    changedRuntime,
    lineEndingOnlyMigrations,
    privateAssets,
    startupMigrationIds: delta.ids,
    migrationFiles: delta.files,
    rollback: {
      version: preflight.baseline.version,
      release: preflight.baseline.release,
      commit: preflight.baseline.commit,
      archive: baselineArchive,
      archiveSha256: baselineArchiveSha256,
      manifestSha256: hash(JSON.stringify(previous)),
    },
    providerWrites: false,
  };
  const seal = {id: hash(JSON.stringify(proof)), proof};
  const receipt = path.join(candidate.out, 'candidate-seal-' + candidate.commit + '.json');
  await writeExclusive(receipt, seal);
  return {sealed: true, id: seal.id, receipt, archive: proof.archive, archiveSha256: proof.archiveSha256, manifestSha256, counts: proof.counts, changedRuntime, lineEndingOnlyMigrations, startupMigrationIds: delta.ids, providerWrites: false};
}
