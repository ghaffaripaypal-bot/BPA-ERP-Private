/* eslint-disable @typescript-eslint/no-require-imports -- the remote guard is serialized and run inside the live host, where require is the available loader */
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {hash, loadCandidate, manifest, git} from './lib/identity.mjs';
import {createContext} from './lib/context.mjs';
import {verifyLinuxPrivateFile} from './lib/private-backup.mjs';
import {runtimeChunked} from './lib/runtime-chunked.mjs';
import {archiveCheckCommand} from './lib/archive-check.mjs';
import {exactReadyMetadata} from './lib/metadata-guard.mjs';
import {publicProof} from './lib/asset-proof.mjs';
import {readJson, writeExclusive, assert, same, safeProvider, remoteCall} from './lib/io.mjs';
import {planDeepSeekActivation, verifyDeepSeekActivation} from './lib/deepseek-activation.mjs';
import {failedBuildProviderBaseline, inspectOrParkFailedBuildLock, parkOriginalPublicationLock, publicationBaseline} from './lib/failed-build-recovery.mjs';

const localLockName = 'output/production-publication.lock';
const remoteLock = '/app/data/maintenance/code-only-publication.lock';

async function publisherHashes(repo) {
  const requireCli = createRequire(pathToFileURL(path.join(repo, 'deployment/liara-tools/package.json')));
  const uploadPath = path.join(repo, 'deployment/liara-tools/node_modules/@liara/cli/lib/services/upload.js');
  const files = [
    path.join(repo, 'scripts/release/cli.mjs'),
    path.join(repo, 'scripts/release/publish.mjs'),
    path.join(repo, 'scripts/release/lib/deepseek-activation.mjs'),
    path.join(repo, 'scripts/release/lib/context.mjs'),
    ...await fs.access(path.join(repo,'scripts/release/lib/failed-build-recovery.mjs')).then(
      ()=>[path.join(repo,'scripts/release/lib/failed-build-recovery.mjs')],
      error=>{ if(error.code==='ENOENT') return []; throw error; },
    ),
    path.join(repo, 'scripts/lib/liara-release-exec.mjs'),
    path.join(repo, 'scripts/lib/liara-publication-safety.mjs'),
    uploadPath,
    requireCli.resolve('got'),
  ];
  return Object.fromEntries(await Promise.all(files.map(async file => [file, hash(await fs.readFile(file))])));
}

async function frozen(repo, candidate) {
  const {id, proof} = await readJson(path.join(candidate.out, 'candidate-seal-' + candidate.commit + '.json'));
  assert(hash(JSON.stringify(proof)) === id && proof.commit === candidate.commit && proof.version === candidate.version && proof.app === candidate.app && proof.origin === candidate.origin, 'EXACT_SEAL_REQUIRED');
  assert(git(repo, 'rev-parse', 'HEAD') === candidate.commit && git(repo, 'status', '--porcelain') === '', 'SOURCE_TREE_CHANGED');
  assert(hash(await fs.readFile(proof.archive)) === proof.archiveSha256 && hash(JSON.stringify(await manifest(proof.stage))) === proof.manifestSha256, 'CANDIDATE_ARTIFACT_DRIFT');
  assert(hash(await fs.readFile(proof.rollback.archive)) === proof.rollback.archiveSha256, 'ROLLBACK_ARTIFACT_DRIFT');
  return {id, proof};
}

function hasNewMigrations(proof) {
  return Array.isArray(proof.startupMigrationIds) && proof.startupMigrationIds.length > 0;
}

async function assertPrivateCiphertext(receipt, initial, error = 'FRESH_ENCRYPTED_BACKUP_REQUIRED') {
  const now = new Date();
  const age = now - Date.parse(receipt.createdAt), receiptAge = now - Date.parse(receipt.at);
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
  const pathBase = path.resolve(os.homedir(), '.codex'), local = path.resolve(receipt.ciphertext || '');
  const relative = path.relative(pathBase, local);
  assert(receipt.release === initial.baseline.release && receipt.version === initial.baseline.version && receipt.configFingerprint === initial.configFingerprint && receipt.envFingerprint === initial.envFingerprint && new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(receipt.createdAt)) === today && receipt.proof?.stable === true && receipt.proof?.manifestSha256 === receipt.manifestSha256 && Number.isSafeInteger(receipt.proof?.dataVersion) && receipt.productionRestore === false && receipt.backupVolumeWrite === false && receipt.indexWrite === false && Number.isSafeInteger(receipt.tables) && receipt.tables > 0 && Number.isSafeInteger(receipt.objects) && receipt.objects >= 0, error);
  assert(Number.isFinite(age) && age >= 0 && age <= 90 * 60000 && Number.isFinite(receiptAge) && receiptAge >= 0 && receiptAge <= 90 * 60000, 'FRESH_OFFVOLUME_BACKUP_REQUIRED');
  assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && /^[a-f0-9]{64}$/.test(receipt.sha256 || '') && /^[a-f0-9]{64}$/.test(receipt.manifestSha256 || ''), 'PRIVATE_ARCHIVE_LOCATION_OR_DIGEST_INVALID');
  verifyLinuxPrivateFile(local);
  const stat = await fs.lstat(local);
  assert(stat.isFile() && !stat.isSymbolicLink() && stat.size === receipt.bytes && hash(await fs.readFile(local)) === receipt.sha256, 'INDEPENDENT_CIPHERTEXT_HASH_CHANGED');
  return today;
}

function backupIntentFields(receipt, initial, today, extra = {}) {
  return {sha256: receipt.sha256, manifestSha256: receipt.manifestSha256, capturedAt: receipt.createdAt, tables: receipt.tables, rows: receipt.rows, objects: receipt.objects, dayTehran: today, soleLiaraArchive: {id: initial.backup.id, key: initial.backup.archiveKey, sha256: initial.backup.sha256, bytes: initial.backup.bytes, manualSetSha256: initial.backup.manualSetSha256}, ...extra};
}

async function independentlyRestored(candidate, initial) {
  const restored = await readJson(path.join(candidate.out, 'fresh-independent-preflight.json'));
  assert(restored.format === 'bpa-scratch-independent-v1' && restored.restored === true && restored.independent === true && restored.objectsVerified === true && restored.integrity === 'ok' && restored.foreignKeys === 0, 'FRESH_SOURCE_AND_INDEPENDENT_RESTORE_REQUIRED');
  const today = await assertPrivateCiphertext(restored, initial, 'FRESH_SOURCE_AND_INDEPENDENT_RESTORE_REQUIRED');
  return backupIntentFields(restored, initial, today, {restoreAt: restored.at});
}

async function encryptedBackedUp(candidate, initial) {
  const receipt = await readJson(path.join(candidate.out, 'fresh-encrypted-backup.json'));
  assert(receipt.format === 'bpa-scratch-encrypted-backup-v1' && receipt.restored === false && receipt.independent === false, 'FRESH_ENCRYPTED_BACKUP_REQUIRED');
  const today = await assertPrivateCiphertext(receipt, initial);
  return backupIntentFields(receipt, initial, today, {backedUpAt: receipt.at, independentlyRestored: false});
}

async function preparedBackup(candidate, initial, proof) {
  return hasNewMigrations(proof) ? independentlyRestored(candidate, initial) : encryptedBackedUp(candidate, initial);
}

async function exactBaseline(context, initial, candidate) {
  const baseline = initial.baseline;
  const {latest,recovery}=await publicationBaseline(context,candidate,initial.failedBuildRecovery??null);
  assert(same(recovery,initial.failedBuildRecovery??null) && latest.id === baseline.release && latest.tag === baseline.tag && latest.state === 'READY' && latest.message === baseline.message, 'EXACT_BASELINE_REQUIRED');
  assert(context.provider.quota.safe === true && context.provider.quota.available >= 2 && context.provider.germanyBuilderIncluded === true, 'ROLLBACK_CAPACITY_REQUIRED');
  assert(!context.history.releases.some(row => row.message === candidate.message), 'EXACT_RELEASE_ALREADY_IN_HISTORY');
  assert(context.provider.configFingerprint === initial.configFingerprint && context.provider.envFingerprint === initial.envFingerprint && context.provider.config.zeroDowntime === false, 'CONFIG_OR_ENV_DRIFT');
}

async function localLockState(repo, expected, candidate) {
  const file = path.join(repo, localLockName);
  const stat = await fs.lstat(file), bytes = await fs.readFile(file), row = JSON.parse(bytes);
  assert(stat.isFile() && !stat.isSymbolicLink() && row.id === expected.id && row.commit === candidate.commit && row.version === candidate.version, 'LOCAL_LOCK_OWNER_MISMATCH');
  return {dev: stat.dev, ino: stat.ino, size: stat.size, sha256: hash(bytes)};
}

async function remoteGuard(context, action, expected = {}) {
  const operate = async (input) => {
    const fs = require('node:fs/promises'), constants = require('node:fs').constants;
    const file = input.file, op = input.action, lock = input.expected;
    if (op === 'create') {
      if (process.getuid() === 0) { process.setgroups([]); process.setgid(1000); process.setuid(1000); }
      await fs.mkdir('/app/data/maintenance', {recursive: true, mode: 0o700});
      await fs.writeFile(file, JSON.stringify(lock), {flag: 'wx', mode: 0o600});
    }
    if (op === 'absent') {
      try { await fs.lstat(file); return {ok: false}; }
      catch (error) { if (error.code !== 'ENOENT') throw error; return {ok: true}; }
    }
    const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await handle.stat(), row = JSON.parse(await handle.readFile('utf8')), link = await fs.lstat(file);
      if (!stat.isFile() || stat.uid !== 1000 || link.isSymbolicLink() || stat.dev !== link.dev || stat.ino !== link.ino || stat.size !== link.size || row.id !== lock.id || row.commit !== lock.commit || row.version !== lock.version) return {ok: false};
      if (op === 'release') await fs.unlink(file);
      return {ok: true, id: row.id};
    } finally { await handle.close(); }
  };
  return context.remote(remoteCall(operate, {file: remoteLock, action, expected}));
}

async function noLocks(repo, context) {
  try { await fs.lstat(path.join(repo, localLockName)); throw Error('EXISTING_LOCAL_PUBLICATION_LOCK'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  assert((await remoteGuard(context, 'absent')).ok === true, 'EXISTING_REMOTE_PUBLICATION_LOCK');
}

async function stillProtected(context, initial, expectedLock) {
  const result = await context.remote(archiveCheckCommand({...initial.backup, expectedLock}));
  assert(result.verified === true && result.pairs === 1 && /^[a-f0-9]{64}$/.test(initial.backup.manualSetSha256) && result.manualSetSha256 === initial.backup.manualSetSha256 && result.archiveSha256 === initial.backup.sha256 && result.mountsSeparate === true, 'SOLE_LIARA_BACKUP_CHANGED');
  return result;
}

async function readOnlyRuntime(context, initial) {
  const before = await runtimeChunked(context.remote, initial.baseline.version, initial.baseline.stage);
  assert(before.verified === true && before.integrity === 'ok' && before.foreignKeyViolations === 0, 'BASELINE_RUNTIME_OR_DATABASE_INVALID');
  return before;
}

async function reviewedRehearsal(candidate, proof, backup, initial) {
  const result = await readJson(path.join(candidate.out, 'additive-rehearsal-' + candidate.commit + '.json'));
  assert(result.commit === candidate.commit && result.sealId === proof && same(result.baseline, initial.baseline) && result.backupSha256 === backup.sha256 && result.backupManifestSha256 === backup.manifestSha256 && result.candidateManifestSha256 === initial.manifestSha256 && result.beforeSchemaSha256 === initial.baselineRuntime.schemaSha256 && same(result.beforeMarkers, initial.baselineRuntime.migrations) && result.integrity === 'ok' && result.foreignKeyViolations === 0 && result.replaySkipped === true && result.originalUnchanged === true && result.liveWrites === false && (!result.changedTables || result.changedTables.length === 0), 'EXACT_REHEARSED_ADDITIVE_SCHEMA_REQUIRED');
  return result;
}

export async function prepare(repo, {deepSeekKey} = {}) {
  const candidate = await loadCandidate(repo);
  const [seal, tools, context] = await Promise.all([frozen(repo, candidate), publisherHashes(repo), createContext(repo)]);
  const initial = await readJson(path.join(candidate.out, 'initial-readonly-preflight.json'));
  await exactBaseline(context, initial, candidate);
  const [backup, before] = await Promise.all([preparedBackup(candidate, initial, seal.proof), readOnlyRuntime(context, initial), noLocks(repo, context), stillProtected(context, initial)]);
  const rehearsal = hasNewMigrations(seal.proof)
    ? await reviewedRehearsal(candidate, seal.id, backup, {...initial, manifestSha256: seal.proof.manifestSha256})
    : {skipped: true, reason: 'NO_NEW_MIGRATIONS', startupMigrationIds: []};
  const intent = {protocol: 'bpa-erp-guarded-additive', at: new Date().toISOString(), version: candidate.version, commit: candidate.commit, sealId: seal.id, archiveSha256: seal.proof.archiveSha256, manifestSha256: seal.proof.manifestSha256, publisherHashes: tools, previous: initial.baseline, provider: safeProvider(context), backup, before, rehearsal};
  if(initial.failedBuildRecovery) intent.failedBuildRecovery=initial.failedBuildRecovery;
  if (deepSeekKey !== undefined) intent.deepSeekActivation = planDeepSeekActivation(context, deepSeekKey).proof;
  const id = hash(JSON.stringify(intent));
  await writeExclusive(path.join(candidate.out, 'prepared-deployment-intent.json'), {id, intent});
  return {ready: true, id, commit: candidate.commit, archiveSha256: seal.proof.archiveSha256, backupSha256: backup.sha256, quota: context.provider.quota, providerWrites: false};
}

async function getIntent(repo, candidate, id) {
  const prepared = await readJson(path.join(candidate.out, 'prepared-deployment-intent.json'));
  assert(id === prepared.id && hash(JSON.stringify(prepared.intent)) === id && prepared.intent.commit === candidate.commit, 'EXACT_PREPARED_INTENT_REQUIRED');
  const [seal, tools] = await Promise.all([frozen(repo, candidate), publisherHashes(repo)]);
  assert(seal.proof.archiveSha256 === prepared.intent.archiveSha256 && seal.proof.manifestSha256 === prepared.intent.manifestSha256 && same(tools, prepared.intent.publisherHashes), 'INTENT_ARTIFACT_OR_EXECUTABLE_DRIFT');
  if (prepared.intent.rehearsal?.skipped === true) {
    assert(prepared.intent.rehearsal.reason === 'NO_NEW_MIGRATIONS' && Array.isArray(prepared.intent.rehearsal.startupMigrationIds) && prepared.intent.rehearsal.startupMigrationIds.length === 0 && !hasNewMigrations(seal.proof), 'REHEARSAL_SKIP_INVALID');
  } else {
    assert(same(await readJson(path.join(candidate.out, 'additive-rehearsal-' + candidate.commit + '.json')), prepared.intent.rehearsal), 'REHEARSAL_RECEIPT_DRIFT');
    assert(hasNewMigrations(seal.proof), 'REHEARSAL_PRESENT_WITHOUT_NEW_MIGRATIONS');
  }
  return {intent: prepared.intent, proof: seal.proof, sealId: seal.id};
}

// This operation only retires local evidence. It has no upload or provider write path.
function assertDispatcherExited(){
  assert(process.platform==='win32','DISPATCH_PROCESS_CHECK_UNAVAILABLE');
  const script=`$ErrorActionPreference='Stop'; $p=Get-CimInstance Win32_Process -Filter "Name='node.exe'"; $other=@($p | Where-Object { $_.ProcessId -ne [int]$env:BPA_ABORT_PID -and (!$_.CommandLine -or $_.CommandLine -match 'release[/\\\\]cli\\.mjs|deploy:production') }); Write-Output $other.Count`;
  const n=execFileSync('pwsh.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',env:{...process.env,BPA_ABORT_PID:String(process.pid)}}).trim();
  assert(n==='0','ANOTHER_PUBLICATION_PROCESS_MAY_BE_ACTIVE');
}

export async function abandonLocalDispatch(repo,candidate,id,intent,probe){
  const started=path.join(candidate.out,'dispatch-started.json');
  const stat=await fs.lstat(started);
  assert(stat.isFile()&&!stat.isSymbolicLink(),'INVALID_DISPATCH_START');
  const start=await readJson(started);
  const lock={id,version:candidate.version,commit:candidate.commit,at:start.at};
  assert(same(start,{...lock,retry:false})&&Date.parse(start.at)>=Date.parse(intent.at)&&Date.parse(start.at)<=Date.now(),'INVALID_DISPATCH_START');
  const check=async()=>{
    for(const name of ['source-upload','immediate-pre-dispatch','dispatch-attempt','dispatch-result','dispatch-continuation-started']){
      try{await fs.lstat(path.join(candidate.out,name+'.json'));}
      catch(error){if(error.code==='ENOENT')continue;throw error;}
      throw Error('DISPATCH_ALREADY_ADVANCED');
    }
    const state=await localLockState(repo,lock,candidate);
    assert(state.sha256===hash(JSON.stringify(lock)),'LOCAL_LOCK_LINEAGE_CHANGED');
    return state;
  };
  const before=await check();
  const evidence=await probe();
  assert(evidence.absent===true,'REMOTE_LOCK_NOT_ABSENT');
  assert(same(before,await check()),'LOCAL_LOCK_CHANGED_BEFORE_ABANDON');
  const archive=path.join(candidate.out,'terminal-abandon-before-upload');
  await fs.mkdir(archive,{mode:0o700});
  await writeExclusive(path.join(archive,'verified.json'),{id,lock:before,evidence,at:new Date().toISOString()});
  assert(same(before,await check()),'LOCAL_LOCK_CHANGED_BEFORE_ABANDON');
  const retired=path.join(archive,'original-publication.lock');
  await fs.rename(path.join(repo,localLockName),retired);
  const parked=await fs.lstat(retired);
  assert(parked.isFile()&&!parked.isSymbolicLink()&&parked.dev===before.dev&&parked.ino===before.ino&&hash(await fs.readFile(retired))===before.sha256,'PARKED_LOCK_CHANGED');
  const receipt={id,version:candidate.version,commit:candidate.commit,state:'ABANDONED_BEFORE_UPLOAD',originalLockSha256:before.sha256,at:new Date().toISOString()};
  await writeExclusive(path.join(archive,'terminal.json'),receipt);
  return receipt;
}

export async function abandonBeforeUpload(repo,id){
  const candidate=await loadCandidate(repo);
  const {intent}=await getIntent(repo,candidate,id);
  const initial=await readJson(path.join(candidate.out,'initial-readonly-preflight.json'));
  return abandonLocalDispatch(repo,candidate,id,intent,async()=>{
    assertDispatcherExited();
    const context=await createContext(repo);
    await exactBaseline(context,initial,candidate);
    const absent=await remoteGuard(context,'absent');
    assertDispatcherExited();
    return {absent:absent.ok===true,provider:safeProvider(context),baseline:initial.baseline.release};
  });
}

async function assertNoLinuxPublisher() {
  assert(process.platform==='linux','DISPATCH_PROCESS_CHECK_UNAVAILABLE');
  for(const entry of await fs.readdir('/proc')) {
    if(!/^\d+$/.test(entry) || Number(entry)===process.pid) continue;
    let args;
    try { args=(await fs.readFile('/proc/'+entry+'/cmdline','utf8')).split('\0'); }
    catch(error) {
      if(['ENOENT','ESRCH'].includes(error.code)) continue;
      throw error;
    }
    assert(!args.some(arg=>/(^|\/)release\/cli\.mjs$/.test(arg))
      && !(args.includes('run') && args.includes('deploy:production')),'ANOTHER_PUBLICATION_PROCESS_MAY_BE_ACTIVE');
  }
}

export async function retireFailedBuild(repo,id) {
  const candidate=await loadCandidate(repo);
  const {intent,proof}=await getIntent(repo,candidate,id);
  const initial=await readJson(path.join(candidate.out,'initial-readonly-preflight.json'));
  const result=await readJson(path.join(candidate.out,'dispatch-result.json'));
  const started=await readJson(path.join(candidate.out,'dispatch-started.json'));
  const uploaded=await readJson(path.join(candidate.out,'source-upload.json'));
  const attempt=await readJson(path.join(candidate.out,'dispatch-attempt.json'));
  const before=await readJson(path.join(candidate.out,'immediate-pre-dispatch.json'));
  const lockRow={id,version:candidate.version,commit:candidate.commit,at:started.at};
  assert(!intent.deepSeekActivation && !initial.failedBuildRecovery && same(started,{...lockRow,retry:false})
    && Date.parse(started.at)>=Date.parse(intent.at) && Date.parse(started.at)<=Date.now()
    && [uploaded,attempt,result].every(row=>row.id===id && row.commit===candidate.commit && row.version===candidate.version && row.sourceID===result.sourceID)
    && /^[a-zA-Z0-9-]+\.tar\.gz$/.test(result.sourceID) && uploaded.archiveSha256===proof.archiveSha256
    && attempt.state==='DISPATCH_UNCERTAIN' && result.retry===false && before.id===id
    && before.runtime?.verified===true && initial.baselineRuntime?.schemaSha256===before.runtime.schemaSha256
    && same(initial.baseline,intent.previous),'FAILED_BUILD_DISPATCH_LINEAGE_INVALID');
  const directory=path.join(candidate.out,'terminal-failed-build');
  const verification=path.join(directory,'verified-before-retirement.json'), terminal=path.join(directory,'terminal.json');
  const parked=path.join(directory,'original-publication.lock');
  const expectedLock={intentId:id,sha256:hash(JSON.stringify(lockRow))};
  const context=await createContext(repo);
  const failed={releaseId:result.releaseId,tag:context.provider.latest.tag,version:candidate.version,commit:candidate.commit};
  const unchanged=async()=>{
    assert(context.provider.configFingerprint===initial.configFingerprint
      && context.provider.envFingerprint===initial.envFingerprint && context.provider.config.zeroDowntime===false,'CONFIG_OR_ENV_DRIFT');
    await failedBuildProviderBaseline(context,failed,initial.baseline);
    const [runtime,response]=await Promise.all([readOnlyRuntime(context,initial),
      fetch(candidate.origin+'/healthz',{cache:'no-store',signal:AbortSignal.timeout(15000)})]);
    assert(response.status===200 && (await response.json()).ok===true && runtime.schemaSha256===before.runtime.schemaSha256
      && same(runtime.migrations,before.runtime.migrations) && same(runtime.fingerprints,before.runtime.fingerprints),'FAILED_BUILD_LIVE_BASELINE_CHANGED');
  };
  await assertNoLinuxPublisher();
  await unchanged();
  const checkBackup=await preparedBackup(candidate,initial,proof);
  assert(same(checkBackup,intent.backup),'PREPARED_BACKUP_CHANGED');
  const record=await readJson(verification).catch(error=>{ if(error.code==='ENOENT')return null; throw error; });
  let identities=record?.identities;
  if(record) {
    assert(record.intentId===id && same(record.failed,failed) && same(record.baseline,initial.baseline)
      && identities?.local?.sha256===expectedLock.sha256 && identities?.remote?.sha256===expectedLock.sha256,'FAILED_BUILD_RETIREMENT_PROOF_CHANGED');
  } else {
    const local=await localLockState(repo,lockRow,candidate);
    assert(local.sha256===expectedLock.sha256,'LOCAL_LOCK_LINEAGE_CHANGED');
    await stillProtected(context,initial,lockRow);
    const remote=await inspectOrParkFailedBuildLock(context,'probe',expectedLock);
    identities={local:{dev:local.dev,ino:local.ino,uid:process.getuid(),sha256:local.sha256},remote};
    await fs.mkdir(directory,{mode:0o700});
    await writeExclusive(verification,{intentId:id,failed,baseline:initial.baseline,identities,at:new Date().toISOString()});
  }
  const privateDirectory=await fs.lstat(directory);
  assert(privateDirectory.isDirectory() && !privateDirectory.isSymbolicLink() && privateDirectory.uid===process.getuid()
    && (privateDirectory.mode&0o077)===0 && await fs.realpath(directory)===directory,'FAILED_BUILD_ARCHIVE_NOT_PRIVATE');
  await assertNoLinuxPublisher();
  const latest=await createContext(repo);
  assert(latest.provider.configFingerprint===initial.configFingerprint && latest.provider.envFingerprint===initial.envFingerprint,'CONFIG_OR_ENV_DRIFT');
  await failedBuildProviderBaseline(latest,failed,initial.baseline);
  await inspectOrParkFailedBuildLock(latest,'park',expectedLock,identities.remote);
  await parkOriginalPublicationLock({source:path.join(repo,localLockName),destination:parked,identity:identities.local},fs,constants,hash);
  const completed={state:'FAILED_BUILD_RETIRED',app:candidate.app,failed,baseline:initial.baseline,
    providerConfig:initial.configFingerprint,providerEnvironment:initial.envFingerprint,
    lock:{...expectedLock,remote:identities.remote},at:new Date().toISOString()};
  await writeExclusive(terminal,completed);
  return {state:completed.state,releaseId:failed.releaseId,terminal};
}

export async function dispatch(repo, id, {deepSeekKey} = {}) {
  const candidate = await loadCandidate(repo);
  const [{intent, proof}, context] = await Promise.all([getIntent(repo, candidate, id), createContext(repo)]);
  const initial = await readJson(path.join(candidate.out, 'initial-readonly-preflight.json'));
  assert(same(initial.failedBuildRecovery??null,intent.failedBuildRecovery??null),'FAILED_BUILD_RECOVERY_INTENT_CHANGED');
  await exactBaseline(context, initial, candidate);
  assert(Boolean(intent.deepSeekActivation) === (deepSeekKey !== undefined), 'ACTIVATION_INTENT_MISMATCH');
  if (intent.deepSeekActivation) {
    assert(same(planDeepSeekActivation(context, deepSeekKey).proof, intent.deepSeekActivation), 'ACTIVATION_INTENT_MISMATCH');
  }
  await noLocks(repo, context);
  assert(same(await preparedBackup(candidate, initial, proof), intent.backup), 'PREPARED_BACKUP_CHANGED');
  const lock = {id, version: candidate.version, commit: candidate.commit, at: new Date().toISOString()};
  await writeExclusive(path.join(candidate.out, 'dispatch-started.json'), {...lock, retry: false});
  await fs.mkdir(path.dirname(path.join(repo, localLockName)), {recursive: true});
  await fs.writeFile(path.join(repo, localLockName), JSON.stringify(lock), {flag: 'wx', mode: 0o600});
  await localLockState(repo, lock, candidate);
  const locked = await remoteGuard(context, 'create', lock);
  assert(locked.ok === true && locked.id === id, 'REMOTE_LOCK_UNCONFIRMED');
  const requireCli = createRequire(pathToFileURL(path.join(repo, 'deployment/liara-tools/package.json')));
  const uploadPath = path.join(repo, 'deployment/liara-tools/node_modules/@liara/cli/lib/services/upload.js');
  const {default: got} = await import(pathToFileURL(requireCli.resolve('got')).href);
  const {default: upload} = await import(pathToFileURL(uploadPath).href);
  const http = got.extend({prefixUrl: 'https://api.liara.ir', headers: {Authorization: 'Bearer ' + context.token}, retry: {limit: 0}, timeout: {request: 120000}});
  const boundedUpload = {post: (endpoint, options) => http.post(endpoint, {...options, timeout: {request: 210000, connect: 15000}})};
  const uploaded = await upload(candidate.app, boundedUpload, proof.archive).json();
  assert(typeof uploaded.sourceID === 'string' && /^[a-zA-Z0-9-]+\.tar\.gz$/.test(uploaded.sourceID), 'SOURCE_ID_UNCONFIRMED');
  await writeExclusive(path.join(candidate.out, 'source-upload.json'), {...lock, sourceID: uploaded.sourceID, archiveSha256: intent.archiveSha256});
  const [, latest, verifiedBackup] = await Promise.all([getIntent(repo, candidate, id), createContext(repo), preparedBackup(candidate, initial, proof), localLockState(repo, lock, candidate)]);
  assert(same(verifiedBackup, intent.backup), 'PREPARED_BACKUP_CHANGED');
  await exactBaseline(latest, initial, candidate);
  const [before, lockRead] = await Promise.all([readOnlyRuntime(latest, initial), remoteGuard(latest, 'read', lock), stillProtected(latest, initial, lock)]);
  assert(lockRead.ok === true && lockRead.id === id, 'REMOTE_LOCK_CHANGED');
  assert(before.schemaSha256 === intent.before.schemaSha256 && same(before.migrations, intent.before.migrations), 'DATABASE_SCHEMA_OR_MIGRATION_DRIFT');
  let releaseEnvs;
  if (intent.deepSeekActivation) {
    // Re-read after the slower runtime and backup checks, immediately before the single provider POST.
    const now = await createContext(repo);
    await exactBaseline(now, initial, candidate);
    const activation = planDeepSeekActivation(now, deepSeekKey);
    assert(same(activation.proof, intent.deepSeekActivation), 'ACTIVATION_INTENT_MISMATCH');
    releaseEnvs = activation.envs;
  }
  await writeExclusive(path.join(candidate.out, 'immediate-pre-dispatch.json'), {id, at: new Date().toISOString(), provider: safeProvider(latest), runtime: before});
  await writeExclusive(path.join(candidate.out, 'dispatch-attempt.json'), {...lock, sourceID: uploaded.sourceID, state: 'DISPATCH_UNCERTAIN', retry: false});
  const {port, type, disks} = latest.provider.config;
  const body = {build: {cache: true, location: 'germany'}, port, type, message: candidate.message, disks, platformConfig: {}, sourceID: uploaded.sourceID};
  if (releaseEnvs) body.envs = releaseEnvs;
  const response = await latest.api('/v2/projects/' + candidate.app + '/releases', {method: 'POST', body});
  const row = response.release ?? response, releaseId = row._id ?? row.id ?? response.releaseID;
  assert(typeof releaseId === 'string' && /^[a-f0-9]{24}$/.test(releaseId), 'DISPATCH_RESPONSE_AMBIGUOUS');
  const receipt = {...lock, sourceID: uploaded.sourceID, releaseId, state: row.state ?? 'SUBMITTED', at: new Date().toISOString(), retry: false};
  await writeExclusive(path.join(candidate.out, 'dispatch-result.json'), receipt);
  return receipt;
}

export async function status(repo, id) {
  const candidate = await loadCandidate(repo);
  const prepared = await readJson(path.join(candidate.out, 'dispatch-result.json'));
  assert(prepared.id === id && prepared.commit === candidate.commit && /^[a-f0-9]{24}$/.test(prepared.releaseId), 'DISPATCH_ID_REQUIRED');
  const context = await createContext(repo, {publicationCapacity: false});
  const [state, history] = await Promise.all([
    context.api('/v1/releases/' + prepared.releaseId),
    context.api('/v1/projects/' + candidate.app + '/releases?page=1&count=100'),
  ]);
  const exact = history.releases.find(row => row._id === prepared.releaseId);
  assert(exact?.message === candidate.message, 'STATUS_RELEASE_IDENTITY_MISMATCH');
  return {releaseId: prepared.releaseId, state: (state.release ?? state).state, tag: exact.tag ?? null, current: history.currentRelease, newIsCurrent: history.currentRelease === prepared.releaseId, readOnly: true};
}

async function coherentInitialShell(proof) {
  const origin = proof.origin;
  const assetPattern = /\b(?:src|href)=["'](\/_next\/static\/[^"'?#]+)(?:[?#][^"']*)?["']/g;
  const attempts = [];
  for (let index = 0; index < 4; index++) {
    const paths = ['/', '/?release-check=' + Date.now()];
    let checked;
    try {
      const documents = await Promise.all(paths.map(async location => {
        const response = await fetch(origin + location, {signal: AbortSignal.timeout(15000)});
        const bytes = Buffer.from(await response.arrayBuffer());
        const assets = [...new Set([...bytes.toString('utf8').matchAll(assetPattern)].map(match => match[1]))].sort();
        return {path: location, status: response.status, sha256: hash(bytes), assets};
      }));
      const assets = [...new Set(documents.flatMap(doc => doc.assets))];
      const proofs = await Promise.all(assets.map(async location => {
        const response = await fetch(origin + location, {signal: AbortSignal.timeout(15000)});
        return {location, status: response.status, matched: response.status === 200 && hash(Buffer.from(await response.arrayBuffer())) === proof.files['public' + location]};
      }));
      const okay = documents.every(doc => doc.status === 200 && doc.sha256 === proof.files['public/index.html'] && doc.assets.length > 0) && proofs.every(asset => asset.matched);
      checked = {at: new Date().toISOString(), documents: documents.map(({assets, ...doc}) => ({...doc, initialLinks: assets.length})), assetCount: proofs.length, failedAssets: proofs.filter(item => !item.matched), verified: okay};
    } catch {
      checked = {at: new Date().toISOString(), verified: false, code: 'PUBLIC_INITIAL_SHELL_READ_FAILED'};
    }
    attempts.push(checked);
    if (checked.verified) return {...checked, attempts, readOnly: true};
    if (index < 3) await new Promise(resolve => setTimeout(resolve, 5000));
  }
  return {verified: false, attempts, readOnly: true};
}

export async function verify(repo, id) {
  const candidate = await loadCandidate(repo);
  const [{proof, intent}, dispatched, context] = await Promise.all([
    getIntent(repo, candidate, id),
    readJson(path.join(candidate.out, 'dispatch-result.json')),
    createContext(repo, {publicationCapacity: false}),
  ]);
  assert(dispatched.id === id && dispatched.commit === candidate.commit && dispatched.version === candidate.version, 'EXACT_DISPATCH_REQUIRED');
  const initial = await readJson(path.join(candidate.out, 'initial-readonly-preflight.json'));
  assert(context.provider.configFingerprint === initial.configFingerprint && context.provider.config.zeroDowntime === false, 'CONFIG_OR_ENV_DRIFT');
  if (!intent.deepSeekActivation) assert(context.provider.envFingerprint === initial.envFingerprint, 'CONFIG_OR_ENV_DRIFT');
  const attempt = await readJson(path.join(candidate.out, 'dispatch-attempt.json'));
  const pre = await readJson(path.join(candidate.out, 'immediate-pre-dispatch.json'));
  assert(attempt.id === id && pre.id === id && dispatched.sourceID === attempt.sourceID, 'DISPATCH_LINEAGE_MISMATCH');
  const response = await context.api('/v1/releases/' + dispatched.releaseId);
  const identity = exactReadyMetadata({releaseResponse: response, history: context.history, provider: context.provider, expected: {version: candidate.version, commit: candidate.commit, releaseId: dispatched.releaseId}});
  if (intent.deepSeekActivation) verifyDeepSeekActivation(context, intent.deepSeekActivation, initial, dispatched.releaseId);
  const lock = {id, version: candidate.version, commit: candidate.commit};
  const localBefore = await localLockState(repo, lock, candidate);
  const counts = {all: proof.counts.publicAssets + proof.counts.privateMetadata, public: proof.counts.publicAssets, private: proof.counts.privateMetadata};
  const [after, assets, shell] = await Promise.all([
    runtimeChunked(context.remote, candidate.version, proof.stage),
    publicProof(candidate.origin, proof.files, context.remote, counts),
    coherentInitialShell(proof),
  ]);
  const schemaVerified = intent.rehearsal?.skipped === true
    ? after.schemaSha256 === intent.before.schemaSha256 && same(after.migrations, intent.before.migrations)
    : after.schemaSha256 === intent.rehearsal.afterSchemaSha256 && same(after.migrations, intent.rehearsal.afterMarkers);
  await writeExclusive(path.join(candidate.out, 'post-release-check-' + Date.now() + '.json'), {schemaVerified, assetsVerified: assets.verified, assetFailures: assets.failures, shell, integrity: after.integrity, foreignKeyViolations: after.foreignKeyViolations, markers: after.migrations});
  assert(after.integrity === 'ok' && after.foreignKeyViolations === 0 && schemaVerified && assets.verified === true, 'POST_RELEASE_VERIFICATION_FAILED');
  assert(same(Object.keys(after.fingerprints).sort(), Object.keys(pre.runtime.fingerprints).sort()), 'FINGERPRINT_SCOPE_CHANGED');
  const changedTables = Object.keys(after.fingerprints).filter(name => !same(after.fingerprints[name], pre.runtime.fingerprints[name]));
  await writeExclusive(path.join(candidate.out, 'live-shell-coherence.json'), shell);
  assert(shell.verified === true, 'PUBLIC_INITIAL_SHELL_UNCONFIRMED');
  await writeExclusive(path.join(candidate.out, 'publication-verification.json'), {id, identity, after, assets, shell, changedTables, at: new Date().toISOString(), startupMigrationIds: proof.startupMigrationIds, productionDatabaseRestored: false});
  assert(!changedTables.length, 'BUSINESS_FINGERPRINT_CHANGES_REQUIRE_REVIEW');
  assert(same(await localLockState(repo, lock, candidate), localBefore), 'LOCAL_LOCK_CHANGED_BEFORE_UNLOCK');
  const remote = await remoteGuard(context, 'release', lock);
  assert(remote.ok === true && remote.id === id, 'REMOTE_UNLOCK_UNCONFIRMED');
  assert(same(await localLockState(repo, lock, candidate), localBefore), 'LOCAL_LOCK_CHANGED_BEFORE_REMOVE');
  await fs.unlink(path.join(repo, localLockName));
  const exit = {id, ...identity, runtimeFiles: after.checkedRuntimeFiles, publicAssets: assets.publicHttpFiles, privateMetadata: assets.privatePackageMetadata, initialShellAssets: shell.assetCount, health: assets.health, anonymous: assets.unauthenticated, anonymousFeatures: assets.anonymousFeatures, migrationMarkers: after.migrations.length, startupMigrationIds: proof.startupMigrationIds, unchangedBusinessTables: Object.keys(after.fingerprints), locksReleased: true, at: new Date().toISOString()};
  await writeExclusive(path.join(candidate.out, 'publication-complete.json'), exit);
  return exit;
}
