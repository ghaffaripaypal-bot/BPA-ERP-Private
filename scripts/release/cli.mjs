import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {findGitRoot} from './lib/identity.mjs';
import {preflight} from './preflight.mjs';
import {buildCandidate} from './build.mjs';
import {sealCandidate} from './seal.mjs';
import {encryptedBackup, scratchRestore} from './scratch-restore.mjs';
import {rehearseMigrations} from './rehearse.mjs';
import {abandonBeforeUpload, retireFailedBuild, prepare, dispatch, status, verify} from './publish.mjs';
import {readActivationKey} from './lib/deepseek-activation.mjs';

const help = `BPA ERP production release tool (scripts/release)

Usage:
  pnpm run deploy:production [-- --dry-run | --stop-after-prepare]
  pnpm run deploy:production -- <command> [id]

Commands:
  help              Show this message (also the default for this CLI without a command)
  deploy            One-shot: preflight → build → seal → backup → (scratch-restore + rehearse only if the seal reports new migrations vs Live) → prepare → dispatch → verify
  preflight         Read-only live checks; write initial-readonly-preflight.json
  build             Reuse a valid verify:release gate receipt, build with Node 24, stage the release
  seal              Compare the stage to the live baseline and write the canonical seal
  backup            Encrypted online scratch backup and private transfer (always used by deploy)
  scratch-restore   Encrypted backup (if needed), then independent restore
  rehearse          Apply additive migrations on a copy of the restored database
  prepare           Bind receipts and write a one-time deployment intent (no provider write)
  dispatch <id>     Upload once and create the Liara release for a prepared intent id
  status <id>       Read-only status of a dispatched release
  verify <id>       Confirm the live release, then release the publication locks
  abandon-before-upload <id>  Permanently retire a stopped local-only intent; no upload or dispatch
  retire-failed-build <id>   Park this terminal failed build's exact locks; no deploy or provider write
  all               Same as deploy --stop-after-prepare (preflight through prepare; does not dispatch)

Flags:
  --dry-run, --stop-after-prepare   Stop after prepare; never dispatch or verify
  --force-gate                      Build only accepts a receipt whose tree matches HEAD exactly
  --resume                          Resume a scratch backup transfer
  --activate-deepseek               Enable the ERP provider with this code release. Read the dedicated key from a private stdin pipe.

Safety:
  \`pnpm run deploy:production\` runs the one-shot deploy command, including dispatch and verify.
  Use --dry-run or --stop-after-prepare to stop after prepare with no provider write.
  Bare \`node scripts/release/cli.mjs\` still prints this help and does not dispatch.
  Requires a clean master checkout, a bumped package version, and the designated Liara account.
  Baseline is the latest READY Liara release message: BPA<version-without-dots> <40-char-commit>.
  A valid output/release-gate receipt is reused; otherwise run pnpm verify:release first (build, typecheck, and focused unit/browser tests since the Live tag). Full unit and browser suites belong to the 1 AM nightly routine.
  Gate rules: verify:release runs browser tests one job at a time (BPA_BROWSER_JOBS=1). When a gate test fails, fix only that file and run pnpm verify:release -- --resume-from <commit> so only failed or changed files run again; never restart the whole suite. Record the cause of every release delay in the release notes. A new drizzle migration must be added to deployment/node-host/release-migrations and release-migrations.mjs in the same commit.
  Encrypted backup always runs. scratch-restore and rehearse run only when the seal lists new startup migrations versus the Live baseline.
  Tokens and backup keys are never written to receipts.
`;

const PHASE_COMMANDS = new Set(['help', '--help', '-h', 'deploy', 'preflight', 'build', 'seal', 'backup', 'scratch-restore', 'rehearse', 'prepare', 'dispatch', 'abandon-before-upload', 'retire-failed-build', 'status', 'verify', 'all']);

export function parseArgs(argv) {
  const flags = new Set();
  const rest = [];
  for (const argument of argv) {
    if (argument === '--force-gate' || argument === '-ForceGate') flags.add('force-gate');
    else if (argument === '--resume') flags.add('resume');
    else if (argument === '--activate-deepseek') flags.add('activate-deepseek');
    else if (argument === '--dry-run' || argument === '--stop-after-prepare') flags.add('stop-after-prepare');
    else rest.push(argument);
  }
  let command = rest[0] || 'help';
  let id = rest[1];
  let extra = rest.slice(2);
  // pnpm run deploy:production prepends the deploy command; allow -- <phase> [id] through.
  if (command === 'deploy' && id && PHASE_COMMANDS.has(id) && id !== 'deploy') {
    command = id;
    id = extra[0];
    extra = extra.slice(1);
  }
  return {command, id, extra, flags};
}

function hasNewMigrations(sealed) {
  const ids = sealed?.startupMigrationIds ?? sealed?.proof?.startupMigrationIds;
  return Array.isArray(ids) && ids.length > 0;
}

export async function runProductionRelease(repo, {
  forceGate = false,
  resume = false,
  stopAfterPrepare = false,
  deepSeekKey,
  steps = {},
} = {}) {
  const s = {
    preflight,
    build: (directory, options) => buildCandidate(directory, options),
    seal: sealCandidate,
    backup: (directory, options) => encryptedBackup(directory, options),
    scratchRestore,
    rehearse: rehearseMigrations,
    prepare,
    dispatch,
    verify,
    ...steps,
  };
  const evidence = await s.preflight(repo);
  const built = await s.build(repo, {forceGate});
  const sealed = await s.seal(repo);
  const backed = await s.backup(repo, {resume});
  const migrations = hasNewMigrations(sealed);
  let restored = null;
  let rehearsal = null;
  if (migrations) {
    restored = await s.scratchRestore(repo, {resume});
    rehearsal = await s.rehearse(repo);
  }
  const prepared = await s.prepare(repo, {deepSeekKey});
  const summary = {
    ok: true,
    command: stopAfterPrepare ? 'all' : 'deploy',
    migrations,
    evidence: {version: evidence.candidate?.version, baseline: evidence.baseline?.commit},
    built: built.stage ?? built,
    sealed: sealed.id ?? sealed,
    backup: backed,
    restored,
    rehearsal,
    prepared,
    dispatched: false,
  };
  if (stopAfterPrepare) {
    summary.stoppedAfter = 'prepare';
    return summary;
  }
  const id = prepared.id;
  if (!/^[a-f0-9]{64}$/.test(id || '')) throw Error('EXACT_PREPARED_INTENT_REQUIRED');
  summary.dispatched = await s.dispatch(repo, id, {deepSeekKey});
  summary.verified = await s.verify(repo, id);
  return summary;
}

export async function main(argv = process.argv.slice(2), {cwd = process.cwd(), stdout = console.log, steps, privateInput = process.stdin} = {}) {
  const {command, id, extra, flags} = parseArgs(argv);
  const needsId = ['dispatch', 'abandon-before-upload', 'retire-failed-build', 'status', 'verify'].includes(command);
  if (extra.length || (id && !needsId) || (needsId && !/^[a-f0-9]{64}$/.test(id || ''))) throw Error('EXACT_ARGUMENTS_REQUIRED');
  const activating = flags.has('activate-deepseek');
  if (activating && !['all', 'deploy', 'prepare', 'dispatch'].includes(command)) throw Error('ACTIVATION_PHASE_REQUIRED');
  if (command === 'help' || command === '--help' || command === '-h') {
    stdout(help);
    return {ok: true, command: 'help'};
  }
  if (!PHASE_COMMANDS.has(command)) throw Error('EXACT_ARGUMENTS_REQUIRED');
  const repo = findGitRoot(cwd);
  const deepSeekKey = activating ? await readActivationKey(privateInput) : undefined;
  const forceGate = flags.has('force-gate');
  const resume = flags.has('resume');
  const stopAfterPrepare = flags.has('stop-after-prepare') || command === 'all';
  if (command === 'preflight') return preflight(repo);
  if (command === 'build') return buildCandidate(repo, {forceGate});
  if (command === 'seal') return sealCandidate(repo);
  if (command === 'backup') return encryptedBackup(repo, {resume});
  if (command === 'scratch-restore') return scratchRestore(repo, {resume});
  if (command === 'rehearse') return rehearseMigrations(repo);
  if (command === 'prepare') return prepare(repo, {deepSeekKey});
  if (command === 'abandon-before-upload') return abandonBeforeUpload(repo,id);
  if (command === 'retire-failed-build') return retireFailedBuild(repo,id);
  if (command === 'dispatch' && /^[a-f0-9]{64}$/.test(id || '')) return dispatch(repo, id, {deepSeekKey});
  if (command === 'status' && /^[a-f0-9]{64}$/.test(id || '')) return status(repo, id);
  if (command === 'verify' && /^[a-f0-9]{64}$/.test(id || '')) return verify(repo, id);
  if (command === 'deploy' || command === 'all') {
    return runProductionRelease(repo, {forceGate, resume, stopAfterPrepare, steps, deepSeekKey});
  }
  throw Error('EXACT_ARGUMENTS_REQUIRED');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().then(result => {
    if (result && result.command !== 'help') console.log(JSON.stringify(result, null, 2));
  }).catch(error => {
    const code = /^[A-Z0-9_]+$/.test(error.message) ? error.message : 'RELEASE_PHASE_FAILED';
    console.error(JSON.stringify({code, retry: false, rawErrorSuppressed: true}));
    process.exitCode = 1;
  });
}
