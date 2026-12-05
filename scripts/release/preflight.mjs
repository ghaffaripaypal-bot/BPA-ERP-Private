/* eslint-disable @typescript-eslint/no-require-imports -- these functions are serialized and run inside the live host, where require is the available loader */
import fs from 'node:fs/promises';
import path from 'node:path';
import {loadCandidate, parseReleaseMessage, releaseCode, git} from './lib/identity.mjs';
import {createContext} from './lib/context.mjs';
import {runtimeChunked} from './lib/runtime-chunked.mjs';
import {archiveCheckCommand} from './lib/archive-check.mjs';
import {writeExclusive, remoteCall} from './lib/io.mjs';
import {publicationBaseline} from './lib/failed-build-recovery.mjs';

const liveConfigFn = async () => {
  const fs = require('node:fs/promises');
  if (process.env.BPA_ENVIRONMENT !== 'liara-production' || process.env.BPA_PRODUCTION_ENABLED !== '1') throw Error('VERSION_ENV');
  return JSON.parse(await fs.readFile('/app/private-config.json', 'utf8'));
};

const manualIndexFn = async () => {
  const fs = require('node:fs/promises'), Database = require('better-sqlite3');
  if (process.env.BPA_ENVIRONMENT !== 'liara-production' || process.env.BPA_PRODUCTION_ENABLED !== '1') throw Error('VERSION_ENV');
  try { await fs.lstat('/app/data/maintenance/code-only-publication.lock'); throw Error('EXISTING_REMOTE_LOCK'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const db = new Database('/app/data/runtime/erp.sqlite', {readonly: true, fileMustExist: true});
  try {
    const entry = db.prepare("SELECT id,kind,object_key AS archiveKey,bytes,sha256 FROM full_backup_artifacts WHERE kind='manual' ORDER BY rowid DESC LIMIT 1").get();
    if (!entry) throw Error('MANUAL_ARCHIVE_MISSING');
    return {verified: true, ...entry};
  } finally { db.close(); }
};

export async function findBaselineStage(repo, baselineCommit) {
  if (process.env.BPA_RELEASE_BASELINE_DIR) return process.env.BPA_RELEASE_BASELINE_DIR;
  const root = path.join(repo, 'output', 'release');
  let entries = [];
  try { entries = await fs.readdir(root, {withFileTypes: true}); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const entry of entries.filter(item => item.isDirectory())) {
    const directory = path.join(root, entry.name);
    try {
      const seal = JSON.parse(await fs.readFile(path.join(directory, 'candidate-seal-' + baselineCommit + '.json'), 'utf8'));
      if (seal.proof?.stage) return seal.proof.stage;
    } catch { /* keep looking */ }
  }
  return null;
}

export async function preflight(repo) {
  const candidate = await loadCandidate(repo);
  const context = await createContext(repo);
  const {latest,recovery} = await publicationBaseline(context,candidate);
  const live = parseReleaseMessage(latest.message);
  if (live.commit === candidate.commit) throw Error('EXACT_RELEASE_ALREADY_IN_HISTORY');
  if (releaseCode(candidate.version) === live.code) throw Error('RELEASE_VERSION_NOT_BUMPED');
  try { git(repo, 'cat-file', '-e', live.commit + '^{commit}'); }
  catch { throw Error('LIVE_COMMIT_NOT_IN_REPOSITORY'); }
  const health = await fetch(candidate.origin + '/healthz', {cache: 'no-store', signal: AbortSignal.timeout(15000)});
  if (health.status !== 200) throw Error('LIVE_PRECHECK_FAILED');
  try { await fs.lstat(path.join(repo, 'output/production-publication.lock')); throw Error('EXISTING_LOCAL_LOCK'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (context.vars.get('BPA_BACKUP_MODE') !== 'separate-disk') throw Error('EXACT_ACTIVE_BACKUP_HOST_REQUIRED');
  const liveConfig = await context.remote(remoteCall(liveConfigFn, {}));
  if (!liveConfig?.version) throw Error('LIVE_VERSION_UNREADABLE');
  const index = await context.remote(remoteCall(manualIndexFn, {}));
  if (!index.verified) throw Error(index.code || 'MANUAL_INDEX_FAILED');
  const backup = await context.remote(archiveCheckCommand(index));
  if (!backup.verified) throw Error(backup.code || 'LIVE_PRECHECK_FAILED');
  const baselineStage = await findBaselineStage(repo, live.commit);
  let baselineRuntime = null;
  if (!baselineStage) throw Error('BASELINE_STAGE_REQUIRED');
  const stagedVersion = JSON.parse(await fs.readFile(path.join(baselineStage, 'private-config.json'), 'utf8')).version;
  if (stagedVersion !== liveConfig.version) throw Error('BASELINE_STAGE_VERSION_MISMATCH');
  baselineRuntime = await runtimeChunked(context.remote, liveConfig.version, baselineStage);
  const evidence = {
    at: new Date().toISOString(),
    candidate: {version: candidate.version, commit: candidate.commit, message: candidate.message},
    baseline: {version: liveConfig.version, commit: live.commit, release: latest.id, tag: latest.tag, message: latest.message, stage: baselineStage},
    ...(recovery ? {failedBuildRecovery:recovery} : {}),
    configFingerprint: context.provider.configFingerprint,
    envFingerprint: context.provider.envFingerprint,
    quota: context.provider.quota,
    germanyBuilderIncluded: context.provider.germanyBuilderIncluded,
    backup: {id: index.id, archiveKey: index.archiveKey, sha256: index.sha256, bytes: index.bytes, sidecarSha256: backup.sidecarSha256, manualSetSha256: backup.manualSetSha256},
    proof: backup,
    health: health.status,
    zeroDowntime: false,
    providerWrites: false,
    baselineRuntime,
    runtimeVerified: Boolean(baselineRuntime?.verified),
  };
  await writeExclusive(path.join(candidate.out, 'initial-readonly-preflight.json'), evidence);
  return evidence;
}
