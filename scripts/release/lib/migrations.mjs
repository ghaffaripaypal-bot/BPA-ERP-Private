import {pathToFileURL} from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function loadRegistry(file) {
  const module = await import(pathToFileURL(file).href + '?t=' + Date.now());
  return module.releaseMigrations;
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

export function expectedRuntimeChanges(delta) {
  const required = ['private-config.json', ...delta.files.map(name => 'release-migrations/' + name)];
  if (delta.files.length) required.push('release-migrations.mjs');
  return {required, allowed: new Set(required.concat(['routes.mjs', 'cloud-backups.mjs', 'application-jobs.mjs', 'jobs.mjs', 'server.mjs', 'http.mjs', 'scheduler.mjs']))};
}
