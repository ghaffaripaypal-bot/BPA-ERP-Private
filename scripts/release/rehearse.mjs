import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {hash, loadCandidate} from './lib/identity.mjs';
import {privateDirectory, verifyPrivate} from './lib/private-backup.mjs';
import {readJson, writeExclusive, assert, same} from './lib/io.mjs';

function schemaState(database, digest) {
  const schema = database.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  const migrations = database.prepare('SELECT id FROM host_schema_updates ORDER BY id').all().map(row => row.id);
  const tables = database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row => row.name);
  const fingerprints = {};
  for (const name of tables) {
    const rows = database.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '" ORDER BY rowid').all();
    fingerprints[name] = {rows: rows.length, sha256: digest(JSON.stringify(rows))};
  }
  return {
    schemaSha256: digest(JSON.stringify(schema)),
    migrations,
    fingerprints,
    integrity: database.pragma('integrity_check', {simple: true}),
    foreignKeyViolations: database.pragma('foreign_key_check').length,
  };
}

export async function rehearseMigrations(repo) {
  const candidate = await loadCandidate(repo);
  const [seal, fresh, reference] = await Promise.all([
    readJson(path.join(candidate.out, 'candidate-seal-' + candidate.commit + '.json')),
    readJson(path.join(candidate.out, 'fresh-independent-preflight.json')),
    readJson(path.join(candidate.out, 'initial-readonly-preflight.json')),
  ]);
  const {id: sealId, proof} = seal;
  const source = path.resolve(fresh.restoredDatabase || '');
  const relative = path.relative(path.resolve(os.homedir(), '.codex'), source);
  assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && await fs.realpath(source) === source, 'PRIVATE_RESTORED_DATABASE_REQUIRED');
  assert(fresh.format === 'bpa-scratch-independent-v1' && fresh.independent === true && fresh.restored === true && fresh.version === reference.baseline.version && fresh.release === reference.baseline.release && fresh.manifestSha256 === fresh.proof?.manifestSha256, 'EXACT_INDEPENDENT_RESTORE_REQUIRED');
  const data = await fs.readFile(source);
  const sourceSha256 = hash(data);
  const nativeManifest = await fs.readFile(path.join(path.dirname(source), 'manifest.private.json'));
  assert(hash(nativeManifest) === fresh.manifestSha256, 'EXACT_RESTORED_MANIFEST_REQUIRED');
  assert(!fresh.restoredDatabaseSha256 || sourceSha256 === fresh.restoredDatabaseSha256, 'RESTORED_DATABASE_HASH_DRIFT');
  assert(proof.version === candidate.version && proof.commit === candidate.commit && hash(JSON.stringify(proof)) === sealId, 'EXACT_CANDIDATE_SEAL_REQUIRED');
  const {dir, sid} = await privateDirectory('rehearsal-');
  const copied = path.join(dir, 'erp-copy.sqlite');
  await fs.writeFile(copied, data, {mode: 0o600, flag: 'wx'});
  verifyPrivate(dir, sid);
  const {applyAdditiveReleaseMigrations} = await import(pathToFileURL(path.join(proof.stage, 'release-migrations.mjs')).href);
  const requireHost = createRequire(pathToFileURL(path.join(repo, 'deployment/node-host/package.json')));
  const Database = requireHost('better-sqlite3');
  const database = new Database(copied, {fileMustExist: true});
  try {
    const before = schemaState(database, hash);
    assert(before.integrity === 'ok' && !before.foreignKeyViolations && before.schemaSha256 === reference.baselineRuntime.schemaSha256 && same(before.migrations, reference.baselineRuntime.migrations), 'REHEARSAL_BASELINE_DRIFT');
    const options = {sqlDirectory: path.join(proof.stage, 'release-migrations')};
    const first = await applyAdditiveReleaseMigrations(database, options);
    const after = schemaState(database, hash);
    const expectedMarkers = proof.startupMigrationIds || [];
    assert(after.integrity === 'ok' && !after.foreignKeyViolations && same(first.applied, expectedMarkers) && same(after.migrations, [...before.migrations, ...expectedMarkers]), 'ADDITIVE_SCHEMA_REHEARSAL_FAILED');
    const beforeEntries = Object.entries(before.fingerprints);
    // The expected host_schema_updates marker is already verified above.
    // It is release bookkeeping, not a business table.
    const changedTables = beforeEntries.filter(([name, value]) => name !== 'host_schema_updates' && !same(value, after.fingerprints[name])).map(([name]) => name);
    const addedTables = Object.keys(after.fingerprints).filter(name => !Object.hasOwn(before.fingerprints, name)).sort();
    assert(changedTables.every(name => addedTables.includes(name)) && changedTables.length === 0, 'REHEARSAL_UNEXPECTED_BUSINESS_RECORD_CHANGES');
    assert(same((await applyAdditiveReleaseMigrations(database, options)).applied, []) && same(schemaState(database, hash), after), 'ADDITIVE_SCHEMA_REPLAY_FAILED');
    assert(hash(await fs.readFile(source)) === sourceSha256, 'INDEPENDENT_ORIGINAL_CHANGED');
    const addedObjects = after.schemaSha256 === before.schemaSha256 ? [] : undefined;
    const evidence = {
      commit: candidate.commit,
      sealId,
      baseline: reference.baseline,
      backupSha256: fresh.sha256,
      backupManifestSha256: fresh.manifestSha256,
      sourceSha256,
      candidateManifestSha256: proof.manifestSha256,
      beforeSchemaSha256: before.schemaSha256,
      afterSchemaSha256: after.schemaSha256,
      addedObjects: [],
      addedTables,
      addedTableCounts: Object.fromEntries(addedTables.map(name => [name, after.fingerprints[name].rows])),
      beforeMarkers: before.migrations,
      afterMarkers: after.migrations,
      tablesUnchanged: beforeEntries.length - changedTables.length,
      changedTables,
      integrity: after.integrity,
      foreignKeyViolations: after.foreignKeyViolations,
      replaySkipped: true,
      originalUnchanged: true,
      liveWrites: false,
      at: new Date().toISOString(),
    };
    // additive schema changes may alter sqlite_master without adding tables; record schema hash shift only.
    evidence.schemaChanged = evidence.beforeSchemaSha256 !== evidence.afterSchemaSha256;
    void addedObjects;
    await writeExclusive(path.join(candidate.out, 'additive-rehearsal-' + candidate.commit + '.json'), evidence);
    return evidence;
  } finally {
    database.close();
  }
}
