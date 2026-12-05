import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {releaseCode, releaseMessage, parseReleaseMessage, findGitRoot} from '../scripts/release/lib/identity.mjs';
import {receiptShapeValid, gatePathAllowed, treeDifferencesAllowed, findReusableGateReceipt, currentNodeMajor} from '../scripts/release/lib/gate-receipt.mjs';
import {isNode24, resolveNode24} from '../scripts/release/lib/node24.mjs';
import {classifyBackupNames, publicationLockConflict} from '../scripts/release/lib/archive-check.mjs';
import {migrationDelta, committedDiskBackupDigest, expectedRuntimeChanges, splitLineEndingOnlyMigrations} from '../scripts/release/lib/migrations.mjs';
import {exactReadyMetadata} from '../scripts/release/lib/metadata-guard.mjs';
import {classifyPackageAssets, checkAssetObservation, emptySha256} from '../scripts/release/lib/asset-exposure.mjs';
import {safeProvider} from '../scripts/release/lib/io.mjs';
import {main, parseArgs} from '../scripts/release/cli.mjs';
import {captureOnlineSnapshot} from '../scripts/release/lib/online-snapshot.mjs';
import * as recovery from '../scripts/release/lib/failed-build-recovery.mjs';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';

const failedCommit='a'.repeat(40),failedId='b'.repeat(24),liveId='c'.repeat(24);
const ready={_id:liveId,tag:'v493',state:'READY',message:releaseMessage('0.90.17','d'.repeat(40))};
const failed={_id:failedId,tag:'v494',type:'DEPLOY',state:'FAILED',createdAt:'2026-12-05T20:44:20.309Z',finishedAt:null,message:releaseMessage('0.90.18',failedCommit)};
const approvedFailed={releaseId:failedId,tag:failed.tag,commit:failedCommit,version:'0.90.18'};
const approvedBaseline={release:liveId,tag:ready.tag,message:ready.message,version:'0.90.17',commit:'d'.repeat(40)};
const recoveryHistory=(rows=[failed,ready],current=liveId)=>({
  history:{releases:rows,currentRelease:current},
  provider:{currentRelease:current,allRecentTerminal:rows.every(row=>['READY','FAILED','CANCELED','CANCELLED'].includes(row.state)),
    latest:{id:rows[0]._id,tag:rows[0].tag,state:rows[0].state,message:rows[0].message}},
});

test('one exact unfinished terminal build is recoverable while the same prior release serves live',()=>{
  assert.deepEqual(recovery.exactFailedBuild(recoveryHistory(),{...failed},approvedFailed,approvedBaseline),ready);
  for(const [context,direct] of [
    [recoveryHistory([failed,ready],failedId),failed],
    [recoveryHistory([{...failed,state:'READY'},ready]),{...failed,state:'READY'}],
    [recoveryHistory([{...failed,finishedAt:'2026-12-05T20:45:00Z'},ready]),failed],
    [recoveryHistory([failed,{...failed,_id:'e'.repeat(24)},ready]),failed],
    [recoveryHistory([failed,{...ready,tag:'v492'}]),failed],
    [recoveryHistory(),{...failed,_id:'e'.repeat(24)}],
    [recoveryHistory(),{...failed,state:'BUILDING'}],
  ]) assert.throws(()=>recovery.exactFailedBuild(context,direct,approvedFailed,approvedBaseline),/EXACT_FAILED_BUILD_REQUIRED/);
});

test('ordinary guards do not permit the failed newest release as a baseline',()=>{
  assert.equal(recovery.normalPublicationBaseline(recoveryHistory([ready])).id,liveId);
  assert.throws(()=>recovery.normalPublicationBaseline(recoveryHistory()),/BASELINE_RELEASE_CHANGED/);
});

test('frozen recovery presence cannot be changed after preflight',async t=>{
  const restore=process.env.BPA_RELEASE_FAILED_BUILD_RECEIPT;
  t.after(()=>{
    if(restore===undefined) delete process.env.BPA_RELEASE_FAILED_BUILD_RECEIPT;
    else process.env.BPA_RELEASE_FAILED_BUILD_RECEIPT=restore;
  });
  delete process.env.BPA_RELEASE_FAILED_BUILD_RECEIPT;
  await assert.rejects(recovery.publicationBaseline(recoveryHistory(),{},{sha256:'f'.repeat(64)}),/FAILED_BUILD_RECEIPT_REQUIRED/);
  process.env.BPA_RELEASE_FAILED_BUILD_RECEIPT='/simulated-terminal-receipt.json';
  await assert.rejects(recovery.publicationBaseline(recoveryHistory([ready]),{},null),/FAILED_BUILD_RECOVERY_NOT_FROZEN/);
});

test('a fresh candidate requires the same clean receipt, parked locks and reviewed tool-only source changes',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-recovered-candidate-test-'));
  const prior=process.env.BPA_RELEASE_FAILED_BUILD_RECEIPT;
  t.after(async()=>{
    if(prior===undefined) delete process.env.BPA_RELEASE_FAILED_BUILD_RECEIPT;
    else process.env.BPA_RELEASE_FAILED_BUILD_RECEIPT=prior;
    await fs.rm(dir,{recursive:true,force:true});
  });
  const git=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.com',...args],{cwd:dir,encoding:'utf8'}).trim();
  git('init','-q');
  git('commit','--allow-empty','-qm','failed candidate');
  const original=git('rev-parse','HEAD');
  await fs.mkdir(path.join(dir,'docs'));
  await fs.writeFile(path.join(dir,'docs','review.md'),'synthetic approval');
  git('add','docs/review.md');
  git('commit','-qm','reviewed recovery');
  const candidate={repo:dir,version:'0.90.18',commit:git('rev-parse','HEAD'),app:'synthetic'};
  const lock=Buffer.from('synthetic failed-intent lock');
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  const lockIdentity={sha256:digest(lock),dev:1,ino:2,uid:1000};
  const file=path.join(dir,'terminal.json'),localArchive=path.join(dir,'original-publication.lock');
  process.env.BPA_RELEASE_FAILED_BUILD_RECEIPT=file;
  await fs.writeFile(localArchive,lock,{mode:0o600});
  const row={...failed,message:releaseMessage(candidate.version,original)};
  const evidence={state:'FAILED_BUILD_RETIRED',app:candidate.app,failed:{...approvedFailed,commit:original},
    baseline:approvedBaseline,providerConfig:'config',providerEnvironment:'environment',
    lock:{intentId:'a'.repeat(64),sha256:digest(lock),remote:lockIdentity}};
  await fs.writeFile(file,JSON.stringify(evidence),{mode:0o600});
  const context=recoveryHistory([row,ready]);
  Object.assign(context.provider,{configFingerprint:'config',envFingerprint:'environment'});
  context.api=async()=>({release:row});
  context.remote=async()=>({ok:true,identity:lockIdentity});
  const preflight=await recovery.publicationBaseline(context,candidate);
  assert.equal(preflight.latest.id,liveId);
  assert.deepEqual(await recovery.publicationBaseline(context,candidate,preflight.recovery),preflight);
  await assert.rejects(recovery.publicationBaseline(context,{...candidate,commit:original}),/FAILED_BUILD_RETIREMENT_RECEIPT_INVALID/);
  await fs.appendFile(file,'\n');
  await assert.rejects(recovery.publicationBaseline(context,candidate,preflight.recovery),/FAILED_BUILD_RETIREMENT_RECEIPT_INVALID/);
  await fs.writeFile(path.join(dir,'unreviewed.mjs'),'synthetic runtime change');
  git('add','unreviewed.mjs');
  git('commit','-qm','unrelated source');
  await assert.rejects(recovery.publicationBaseline(context,{...candidate,commit:git('rev-parse','HEAD')}),/FAILED_BUILD_RECOVERY_SOURCE_CHANGED/);
  await fs.writeFile(localArchive,'changed lock');
  await assert.rejects(recovery.publicationBaseline(context,candidate),/FAILED_BUILD_LOCAL_LOCK_ARCHIVE_CHANGED/);
});

test('failed-build retirement parks only the exact private ordinary lock and supports an interrupted handoff',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-retired-build-test-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const source=path.join(dir,'publication.lock'),archive=path.join(dir,'archive');
  await fs.mkdir(archive,{mode:0o700});
  const destination=path.join(archive,'original-publication.lock');
  const original=Buffer.from('exact synthetic lock');
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  await fs.writeFile(source,original,{mode:0o600});
  const stat=await fs.lstat(source);
  const identity={sha256:digest(original),dev:stat.dev,ino:stat.ino,uid:stat.uid};
  const park=(extra={})=>recovery.parkOriginalPublicationLock({source,destination,identity,...extra},fs,constants,digest);
  await assert.rejects(park({identity:{...identity,ino:stat.ino+1}}),/PUBLICATION_LOCK_IDENTITY_CHANGED/);
  assert.deepEqual(await fs.readFile(source),original);
  await fs.link(source,destination);
  assert.equal((await park()).ino,stat.ino);
  await assert.rejects(fs.lstat(source),{code:'ENOENT'});
  assert.deepEqual(await fs.readFile(destination),original);
  assert.equal((await park()).ino,stat.ino);
  await fs.writeFile(source,'replacement',{mode:0o600});
  await assert.rejects(park(),/PUBLICATION_LOCK_IDENTITY_CHANGED/);
  assert.equal(await fs.readFile(source,'utf8'),'replacement');
});

test('changed push adapter requires the exact source fingerprint in the release', () => {
  const delta = {files: []};
  const sha = 'a'.repeat(64);
  assert.equal(expectedRuntimeChanges(delta).allowed.has('push.mjs'), false);
  assert.equal(expectedRuntimeChanges(delta, {stagedPushSha256: sha, sourcePushSha256: 'b'.repeat(64)}).allowed.has('push.mjs'), false);
  assert.equal(expectedRuntimeChanges(delta, {stagedPushSha256: '', sourcePushSha256: ''}).allowed.has('push.mjs'), false);
  const exact = expectedRuntimeChanges(delta, {stagedPushSha256: sha, sourcePushSha256: sha});
  assert.equal(exact.allowed.has('push.mjs'), true);
  assert.equal(exact.allowed.has('other.mjs'), false);
});

test('changed existing disk backup runtime must match the exact reviewed Git blob', async()=>{
  const {execFileSync}=await import('node:child_process');
  const {createHash}=await import('node:crypto');
  const file='deployment/node-host/disk-backups.mjs';
  const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  const bytes=execFileSync('git',['show',commit+':'+file]);
  const committed=committedDiskBackupDigest(process.cwd(),commit);
  const base={previousDiskBackupSha256:'1'.repeat(64),stagedDiskBackupSha256:digest(bytes),committedDiskBackupSha256:committed};
  const allowed=override=>expectedRuntimeChanges({files:[]},{...base,...override}).allowed;
  assert.equal(allowed({}).has('disk-backups.mjs'),true);
  assert.equal(allowed({}).has('unknown.mjs'),false);
  assert.equal(allowed({stagedDiskBackupSha256:digest(Buffer.concat([bytes,Buffer.from(' ')]))}).has('disk-backups.mjs'),false);
  for(const key of Object.keys(base))assert.equal(allowed({[key]:undefined}).has('disk-backups.mjs'),false);
  assert.throws(()=>committedDiskBackupDigest(process.cwd(),'HEAD'),/RELEASE_COMMIT_INVALID/);
});

test('release message is version-agnostic and parses the live Liara format', () => {
  const commit = 'a'.repeat(40);
  assert.equal(releaseCode('0.43.0'), '0430');
  assert.equal(releaseCode('1.2.10'), '1210');
  assert.equal(releaseMessage('0.44.1', commit), 'BPA0441 ' + commit);
  assert.deepEqual(parseReleaseMessage('BPA0441 ' + commit), {code: '0441', commit});
  assert.throws(() => parseReleaseMessage('release 0.43.0'), /LIVE_RELEASE_MESSAGE_INVALID/);
  assert.throws(() => releaseCode('0.43'), /RELEASE_VERSION_INVALID/);
  assert.throws(() => releaseMessage('0.43.0', 'abc'), /RELEASE_COMMIT_INVALID/);
});

test('gate receipts accept only the documented shape and allowed path drift', () => {
  const receipt = {schema: 1, gate: 'verify:release', commit: 'b'.repeat(40), tree: 'c'.repeat(40), distSha: 'd'.repeat(64), nodeMajor: '24', tests: {tests: 10, pass: 10, fail: 0, cancelled: 0, skipped: 0}};
  assert.equal(receiptShapeValid(receipt), true);
  assert.equal(receiptShapeValid({...receipt, tests: {...receipt.tests, fail: 1}}), false);
  assert.equal(receiptShapeValid({...receipt, schema: 2}), false);
  assert.equal(gatePathAllowed('scripts/release/cli.mjs'), true);
  assert.equal(gatePathAllowed('docs/operations/development-and-deployment.md'), true);
  assert.equal(gatePathAllowed('scripts/deploy-liara-current.ps1'), true);
  assert.equal(gatePathAllowed('tests/release-tool.test.mjs'), true);
  assert.equal(gatePathAllowed('app/page.tsx'), false);
  assert.equal(currentNodeMajor('v24.11.0'), '24');
});

test('reusable gate receipt matches dist, node major, and allowed tree drift', async () => {
  const repo = findGitRoot();
  const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], {cwd: repo, encoding: 'utf8'}).trim();
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bpa-gate-'));
  const previous = process.env.BPA_RELEASE_GATE_DIR;
  process.env.BPA_RELEASE_GATE_DIR = directory;
  try {
    const receipt = {schema: 1, gate: 'verify:release', commit: 'e'.repeat(40), tree, distSha: 'f'.repeat(64), nodeMajor: '24', tests: {tests: 3, pass: 3, fail: 0, cancelled: 0, skipped: 0}};
    await fs.writeFile(path.join(directory, 'head.json'), JSON.stringify(receipt));
    const found = await findReusableGateReceipt(repo, {headTree: tree, nodeMajor: '24', distSha: receipt.distSha});
    assert.equal(found.exact, true);
    assert.equal(await findReusableGateReceipt(repo, {headTree: tree, nodeMajor: '24', distSha: '0'.repeat(64)}), null);
    assert.equal(treeDifferencesAllowed(repo, tree, tree), true);
  } finally {
    if (previous === undefined) delete process.env.BPA_RELEASE_GATE_DIR;
    else process.env.BPA_RELEASE_GATE_DIR = previous;
    await fs.rm(directory, {recursive: true, force: true});
  }
});

test('backup names require one manual pair and well-formed daily pairs', () => {
  const files = ['manual-abc.bpaenc', 'manual-abc.bpaenc.json', 'daily-2026-11-20.bpaenc', 'daily-2026-11-20.bpaenc.json'];
  assert.deepEqual(classifyBackupNames(files, 'manual-abc.bpaenc'), {protectedPair: true, dailyPairs: 1});
  assert.throws(() => classifyBackupNames(['manual-abc.bpaenc', 'manual-abc.bpaenc.json', 'extra.txt'], 'manual-abc.bpaenc'), /EXACT_PROTECTED_PAIR_REQUIRED/);
  assert.throws(() => classifyBackupNames(['daily-1.bpaenc', 'daily-1.bpaenc.json'], 'manual-missing.bpaenc'), /EXACT_PROTECTED_PAIR_REQUIRED/);
});

test('migration delta rejects reorder and treats new publisher migrations as a distinct class', () => {
  const prior = [{id: 'a', mode: 'additive', file: 'a.sql'}];
  const next = [...prior, {id: 'b', mode: 'additive', file: 'b.sql'}];
  const delta = migrationDelta(prior, next);
  assert.deepEqual(delta.ids, ['b']);
  assert.equal(delta.publisher.length, 0);
  assert.throws(() => migrationDelta(prior, [{id: 'b', mode: 'additive', file: 'b.sql'}, {id: 'a', mode: 'additive', file: 'a.sql'}]), /MIGRATION_REGISTRY_REORDERED/);
  assert.throws(() => migrationDelta(next, prior), /UNEXPECTED_MIGRATION_REGISTRY/);
  const publisher = migrationDelta(prior, [...prior, {id: 'c', mode: 'publisher', file: 'c.sql'}]);
  assert.deepEqual(publisher.publisher.map(row => row.id), ['c']);
  const expected = expectedRuntimeChanges(delta);
  assert.ok(expected.required.includes('private-config.json'));
  assert.ok(expected.required.includes('release-migrations/b.sql'));
  for(const file of ['routes.mjs','backup.mjs','files.mjs','sqlite.mjs'])assert.ok(expected.allowed.has(file));
  assert.ok(!expected.allowed.has('unexpected-backup.mjs'));
  assert.deepEqual(expectedRuntimeChanges({files: []}).required, ['private-config.json']);
});

test('release metadata guard is version-agnostic and requires an exact READY history row', () => {
  const commit = '1'.repeat(40);
  const releaseId = 'a'.repeat(24);
  const message = releaseMessage('0.44.0', commit);
  const row = {_id: releaseId, state: 'READY', message, tag: 'v440'};
  const history = {releases: [row], currentRelease: releaseId};
  const provider = {currentRelease: releaseId, latest: {id: releaseId, state: 'READY', message, tag: 'v440'}};
  const identity = exactReadyMetadata({releaseResponse: {release: {state: 'READY', _id: releaseId, message, tag: 'v440'}}, history, provider, expected: {version: '0.44.0', commit, releaseId}});
  assert.equal(identity.message, message);
  assert.equal(identity.version, '0.44.0');
  assert.throws(() => exactReadyMetadata({releaseResponse: {release: {state: 'READY', _id: releaseId}}, history, provider, expected: {version: '0.43.0', commit, releaseId}}), /HISTORY_IDENTITY_MISMATCH/);
});

test('hidden package assets are classified without freezing per-version hashes', () => {
  const ignore = 'a'.repeat(64), manifestSha = 'b'.repeat(64), script = 'c'.repeat(64);
  const policy = classifyPackageAssets({
    'public/.assetsignore': ignore,
    'public/.vite/manifest.json': manifestSha,
    'public/_next/static/chunk.js': script,
    'routes.mjs': 'd'.repeat(64),
  });
  assert.equal(policy.privateMetadata.length, 2);
  assert.equal(policy.publicAssets.length, 1);
  const hidden = checkAssetObservation(policy.privateMetadata[0], {status: 404, bodyBytes: 0, actualSha256: emptySha256}, {path: 'public/.assetsignore', regular: true, noSynlink: true, stableFile: true, actualSha256: ignore});
  assert.equal(hidden.matches, false);
  const hiddenOk = checkAssetObservation(policy.privateMetadata[0], {status: 404, bodyBytes: 0, actualSha256: emptySha256}, {path: 'public/.assetsignore', regular: true, noSymlink: true, stableFile: true, actualSha256: ignore});
  assert.equal(hiddenOk.matches, true);
  const leaked = checkAssetObservation(policy.privateMetadata[0], {status: 200, bodyBytes: 12, actualSha256: ignore}, {path: 'public/.assetsignore', regular: true, noSymlink: true, stableFile: true, actualSha256: ignore});
  assert.equal(leaked.matches, false);
  assert.throws(() => classifyPackageAssets({'public/.secret': ignore, 'public/.assetsignore': ignore, 'public/.vite/manifest.json': manifestSha}), /UNKNOWN_HIDDEN_PACKAGE_ASSET/);
});

test('Node 24 resolver honors BPA_NODE24 and rejects other majors', () => {
  assert.equal(isNode24('v24.11.0'), true);
  assert.equal(isNode24('v26.13.1'), false);
  if (isNode24(process.version)) {
    assert.equal(resolveNode24(), process.execPath);
  } else {
    assert.throws(() => resolveNode24({env: {PATH: '', BPA_NODE24: process.execPath}, execPath: process.execPath, version: process.version}), /NODE24_REQUIRED/);
  }
});

test('safe provider receipts never include account or token fields', () => {
  const provider = safeProvider({provider: {account: 'ghaffaripaypal', token: 'secret', configFingerprint: 'abc'}, token: 'secret'});
  assert.equal(provider.account, undefined);
  assert.equal(provider.token, undefined);
  assert.equal(provider.configFingerprint, 'abc');
  assert.ok(!JSON.stringify(provider).includes('secret'));
});

test('CLI defaults to help and does not dispatch', async () => {
  const lines = [];
  const result = await main([], {stdout: line => lines.push(line)});
  assert.equal(result.command, 'help');
  assert.match(lines.join('\n'), /does not dispatch/);
  await assert.rejects(() => main(['dispatch']), /EXACT_ARGUMENTS_REQUIRED/);
  await assert.rejects(() => main(['all', 'extra']), /EXACT_ARGUMENTS_REQUIRED/);
});


function stubReleaseSteps({migrations = []} = {}) {
  const calls = [];
  const prepared = {ready: true, id: 'ab'.repeat(32), commit: 'c'.repeat(40)};
  const record = (name, result) => async () => {
    calls.push(name);
    return result;
  };
  return {
    calls,
    prepared,
    steps: {
      preflight: record('preflight', {candidate: {version: '0.44.0'}, baseline: {commit: 'd'.repeat(40)}}),
      build: record('build', {stage: 'output/release-stage'}),
      seal: record('seal', {id: 's'.repeat(64), startupMigrationIds: migrations, proof: {startupMigrationIds: migrations}}),
      backup: record('backup', {backedUp: true, sha256: 'b'.repeat(64)}),
      scratchRestore: record('scratchRestore', {independent: true, restored: true}),
      rehearse: record('rehearse', {ok: true}),
      prepare: record('prepare', prepared),
      dispatch: record('dispatch', {state: 'SUBMITTED', id: prepared.id}),
      verify: record('verify', {locksReleased: true, id: prepared.id}),
    },
  };
}

test('deploy --dry-run with no new migrations stops after prepare and never dispatches', async () => {
  const {calls, steps} = stubReleaseSteps({migrations: []});
  const result = await main(['deploy', '--dry-run'], {stdout() {}, steps});
  assert.equal(result.stoppedAfter, 'prepare');
  assert.equal(result.dispatched, false);
  assert.equal(result.migrations, false);
  assert.deepEqual(calls, ['preflight', 'build', 'seal', 'backup', 'prepare']);
});

test('deploy --stop-after-prepare is an alias of --dry-run', async () => {
  const {calls, steps} = stubReleaseSteps({migrations: ['m1']});
  const result = await main(['--stop-after-prepare', 'deploy'], {stdout() {}, steps});
  assert.equal(result.stoppedAfter, 'prepare');
  assert.equal(result.dispatched, false);
  assert.deepEqual(calls, ['preflight', 'build', 'seal', 'backup', 'scratchRestore', 'rehearse', 'prepare']);
});

test('all is deploy with stop-after-prepare', async () => {
  const {calls, steps} = stubReleaseSteps({migrations: []});
  const result = await main(['all'], {stdout() {}, steps});
  assert.equal(result.command, 'all');
  assert.equal(result.stoppedAfter, 'prepare');
  assert.deepEqual(calls, ['preflight', 'build', 'seal', 'backup', 'prepare']);
});

test('deploy without new migrations runs backup, prepare, dispatch, and verify', async () => {
  const {calls, steps, prepared} = stubReleaseSteps({migrations: []});
  const result = await main(['deploy'], {stdout() {}, steps});
  assert.equal(result.command, 'deploy');
  assert.equal(result.migrations, false);
  assert.equal(result.dispatched.id, prepared.id);
  assert.equal(result.verified.locksReleased, true);
  assert.deepEqual(calls, ['preflight', 'build', 'seal', 'backup', 'prepare', 'dispatch', 'verify']);
});

test('deploy with new migrations also scratch-restores and rehearses', async () => {
  const {calls, steps} = stubReleaseSteps({migrations: ['20261121-example']});
  const result = await main(['deploy'], {stdout() {}, steps});
  assert.equal(result.migrations, true);
  assert.deepEqual(calls, ['preflight', 'build', 'seal', 'backup', 'scratchRestore', 'rehearse', 'prepare', 'dispatch', 'verify']);
});

test('deploy stops when a phase throws and does not continue', async () => {
  const {calls, steps} = stubReleaseSteps({migrations: []});
  steps.seal = async () => {
    calls.push('seal');
    throw Error('SEAL_FAILED');
  };
  await assert.rejects(() => main(['deploy'], {stdout() {}, steps}), /SEAL_FAILED/);
  assert.deepEqual(calls, ['preflight', 'build', 'seal']);
});

test('parseArgs lets pnpm deploy:production forward a subcommand after the baked-in deploy', () => {
  assert.deepEqual(parseArgs([]), {command: 'help', id: undefined, extra: [], flags: new Set()});
  assert.deepEqual(parseArgs(['deploy', '--dry-run']), {command: 'deploy', id: undefined, extra: [], flags: new Set(['stop-after-prepare'])});
  assert.deepEqual(parseArgs(['deploy', 'build', '--force-gate']), {command: 'build', id: undefined, extra: [], flags: new Set(['force-gate'])});
  const id = 'ab'.repeat(32);
  assert.deepEqual(parseArgs(['deploy', 'dispatch', id]), {command: 'dispatch', id, extra: [], flags: new Set()});
});

test('online snapshot stays valid when Live changes after a consistent capture', async (t) => {
  const {SqliteBinding} = await import('../deployment/node-host/sqlite.mjs');
  const {FileBucket} = await import('../deployment/node-host/files.mjs');
  const {verifyFullBackup} = await import('../deployment/node-host/backup.mjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bpa-online-snap-'));
  const dbFile = path.join(dir, 'erp.sqlite');
  const objectsDir = path.join(dir, 'objects');
  const target = path.join(dir, 'target');
  const live = new SqliteBinding(dbFile);
  let snapshot;
  t.after(async () => {
    try { snapshot?.close(); } catch { /* already closed */ }
    try { live.close(); } catch { /* already closed */ }
    await fs.rm(dir, {recursive: true, force: true});
  });
  await live.exec("CREATE TABLE items(id TEXT PRIMARY KEY, n INTEGER); INSERT INTO items VALUES ('a', 1);");
  const liveObjects = new FileBucket(objectsDir);
  await liveObjects.put('keep.txt', Buffer.from('keep-v1'));
  const hostUrl = new URL('./', pathToFileURL(path.join(process.cwd(), 'deployment', 'node-host', 'package.json'))).href;
  const proof = await captureOnlineSnapshot({
    hostUrl,
    sourceDatabase: dbFile,
    sourceObjects: objectsDir,
    target,
  }, async (phase) => {
    if (phase !== 'after-copy') return;
    live.database.prepare('INSERT INTO items VALUES (?, ?)').run('b', 2);
    live.database.prepare('UPDATE items SET n = ? WHERE id = ?').run(99, 'a');
    await liveObjects.put('added-after.txt', Buffer.from('new'));
    await liveObjects.put('keep.txt', Buffer.from('keep-v2'));
  });
  assert.equal(proof.stable, true);
  assert.equal(proof.integrity, 'ok');
  assert.equal(proof.fk, 0);
  assert.equal(proof.tables, 1);
  assert.equal(proof.rows, 1);
  assert.equal(proof.objects, 1);
  const validated = await verifyFullBackup(target);
  assert.equal(validated.ok, true);
  assert.equal(validated.tables, 1);
  assert.equal(validated.objects, 1);
  snapshot = new SqliteBinding(path.join(target, 'erp.sqlite'), {readonly: true});
  assert.deepEqual(snapshot.database.prepare('SELECT id, n FROM items ORDER BY id').all(), [{id: 'a', n: 1}]);
  const restored = new FileBucket(path.join(target, 'objects'));
  assert.equal(Buffer.from(await (await restored.get('keep.txt')).arrayBuffer()).toString(), 'keep-v1');
  assert.equal(await restored.get('added-after.txt'), null);
});


test('archive check accepts only this dispatch\'s matching remote lock', () => {
  const lock = {id: 'a'.repeat(64), commit: 'b'.repeat(40), version: '0.44.0'};
  assert.equal(publicationLockConflict(lock, lock), false);
  assert.equal(publicationLockConflict(lock, undefined), true);
  assert.equal(publicationLockConflict(lock, {...lock, id: 'c'.repeat(64)}), true);
  assert.equal(publicationLockConflict(lock, {...lock, commit: 'd'.repeat(40)}), true);
  assert.equal(publicationLockConflict(lock, {...lock, version: '0.43.0'}), true);
});

test('seal treats a registered migration that differs only by CRLF as unchanged and lists it; real changes still stop', async () => {
  const before = {
    'release-migrations/a.sql': 'CREATE TABLE IF NOT EXISTS a(id TEXT);\r\nCREATE INDEX IF NOT EXISTS a_i ON a(id);\r\n',
    'release-migrations/b.sql': 'CREATE TABLE IF NOT EXISTS b(id TEXT);\n',
    'release-migrations/u.sql': 'CREATE TABLE IF NOT EXISTS u(id TEXT);\r\n',
    'jobs.mjs': 'export const x=1;\r\n',
  };
  const after = {
    'release-migrations/a.sql': 'CREATE TABLE IF NOT EXISTS a(id TEXT);\nCREATE INDEX IF NOT EXISTS a_i ON a(id);\n',
    'release-migrations/b.sql': 'CREATE TABLE IF NOT EXISTS b(id TEXT, extra TEXT);\n',
    'release-migrations/u.sql': 'CREATE TABLE IF NOT EXISTS u(id TEXT);\n',
    'release-migrations/c.sql': 'CREATE TABLE IF NOT EXISTS c(id TEXT);\n',
    'jobs.mjs': 'export const x=1;\n',
  };
  const digest = text => text.length + ':' + Buffer.from(text).toString('base64');
  const previous = Object.fromEntries(Object.entries(before).map(([k, v]) => [k, digest(v)]));
  const current = Object.fromEntries(Object.entries(after).map(([k, v]) => [k, digest(v)]));
  const changed = Object.keys({...previous, ...current}).filter(name => previous[name] !== current[name]).sort();
  const result = await splitLineEndingOnlyMigrations({changed, registered: ['a.sql', 'b.sql'], newFiles: ['c.sql'], previous, current,
    readPrevious: async name => Buffer.from(before[name]), readCurrent: async name => Buffer.from(after[name])});
  // CRLF-only difference on a registered migration passes and is listed by name.
  assert.deepEqual(result.lineEndingOnly, ['release-migrations/a.sql']);
  assert.ok(!result.runtime.includes('release-migrations/a.sql'));
  // A real content change on a registered migration stays in the delta, so the seal still stops.
  assert.ok(result.runtime.includes('release-migrations/b.sql'));
  const expected = expectedRuntimeChanges({files: ['c.sql']});
  assert.ok(result.runtime.some(name => !expected.allowed.has(name)));
  // A new migration and an unregistered file are handled exactly as before (never filtered).
  assert.ok(result.runtime.includes('release-migrations/c.sql'));
  assert.ok(expected.required.includes('release-migrations/c.sql'));
  assert.ok(result.runtime.includes('release-migrations/u.sql'));
  // Non-migration runtime files are never filtered, even for CRLF-only differences.
  assert.ok(result.runtime.includes('jobs.mjs'));
  // Without the content change, the same delta is accepted by the allowlist.
  const clean = result.runtime.filter(name => name !== 'release-migrations/b.sql' && name !== 'release-migrations/u.sql');
  assert.ok(clean.every(name => expected.allowed.has(name)));
});

test('terminal abandonment parks the original identical lock only before upload, once',async t=>{
 const {abandonLocalDispatch}=await import('../scripts/release/publish.mjs');
 const repo=await fs.mkdtemp(path.join(os.tmpdir(),'dispatch-abort-'));
 t.after(()=>fs.rm(repo,{recursive:true,force:true}));
 const out=path.join(repo,'output','release');await fs.mkdir(out,{recursive:true});
 const id='a'.repeat(64),commit='b'.repeat(40),version='0.65.7',at=new Date().toISOString();
 const lock={id,version,commit,at},start={...lock,retry:false};
 const started=path.join(out,'dispatch-started.json'),local=path.join(repo,'output','production-publication.lock');
 const abort=(probe=async()=>({absent:true}))=>abandonLocalDispatch(repo,{out,version,commit},id,{at},probe);
 await fs.writeFile(started,JSON.stringify(start));await fs.writeFile(local,JSON.stringify({...lock,at:'changed'}));
 await assert.rejects(abort(),/LINEAGE_CHANGED/);
 await fs.writeFile(local,JSON.stringify(lock));
 await assert.rejects(abort(async()=>({absent:false})),/REMOTE_LOCK_NOT_ABSENT/);
 for(const name of ['source-upload','immediate-pre-dispatch','dispatch-attempt','dispatch-result','dispatch-continuation-started']){
  const file=path.join(out,name+'.json');await fs.writeFile(file,'{}');
  await assert.rejects(abort(),/ALREADY_ADVANCED/);await fs.unlink(file);
 }
 const raced=await Promise.allSettled([abort(),abort()]);
 assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);
 const archive=path.join(out,'terminal-abandon-before-upload');
 assert.deepEqual(await fs.readFile(path.join(archive,'original-publication.lock'),'utf8'),JSON.stringify(lock));
 assert.deepEqual(JSON.parse(await fs.readFile(started,'utf8')),start);
 assert.equal(JSON.parse(await fs.readFile(path.join(archive,'terminal.json'),'utf8')).state,'ABANDONED_BEFORE_UPLOAD');
 await assert.rejects(fs.lstat(local),{code:'ENOENT'});
 await assert.rejects(abort());
});

test('scratch capture read retries transient disconnects with backoff and fails closed otherwise',async()=>{
 const {retryScratchRead}=await import('../scripts/release/scratch-restore.mjs');
 const pauses=[];let attempts=0;
 const disconnect=Object.assign(Error('closed'),{reason:'missing-result'});
 const result=await retryScratchRead(()=>{if(++attempts<=3)throw disconnect;return 'same chunk';},ms=>pauses.push(ms));
 assert.equal(result,'same chunk');assert.deepEqual(pauses,[1000,2000,4000]);
 const paused=[];await assert.rejects(retryScratchRead(()=>{throw disconnect},ms=>paused.push(ms)),e=>e===disconnect);
 assert.deepEqual(paused,[1000,2000,4000,8000,16000]);
 await assert.rejects(retryScratchRead(()=>{throw Object.assign(Error('bad'),{reason:'invalid-result'})},()=>assert.fail('invalid result was retried')),/bad/);
});
