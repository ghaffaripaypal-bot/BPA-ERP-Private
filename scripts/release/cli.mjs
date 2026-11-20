import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {findGitRoot} from './lib/identity.mjs';
import {preflight} from './preflight.mjs';
import {buildCandidate} from './build.mjs';
import {sealCandidate} from './seal.mjs';
import {scratchRestore} from './scratch-restore.mjs';
import {rehearseMigrations} from './rehearse.mjs';
import {prepare, dispatch, status, verify} from './publish.mjs';

const help = `BPA ERP production release tool (scripts/release)

Usage:
  pnpm run deploy:production -- <command> [id]

Commands:
  help              Show this message (also the default)
  preflight         Read-only live checks; write initial-readonly-preflight.json
  build             Reuse a valid verify:release gate receipt, build with Node 24, stage the release
  seal              Compare the stage to the live baseline and write the canonical seal
  scratch-restore   Encrypted online scratch backup, private transfer, independent restore
  rehearse          Apply additive migrations on a copy of the restored database
  prepare           Bind receipts and write a one-time deployment intent (no provider write)
  dispatch <id>     Upload once and create the Liara release for a prepared intent id
  status <id>       Read-only status of a dispatched release
  verify <id>       Confirm the live release, then release the publication locks
  all               preflight through prepare; does not dispatch

Safety:
  Requires a clean master checkout, a bumped package version, and the designated Liara account.
  Baseline is the latest READY Liara release message: BPA<version-without-dots> <40-char-commit>.
  A valid output/release-gate receipt is reused; otherwise run pnpm verify:release first.
  --force-gate accepts only a receipt whose tree matches HEAD exactly.
  Dispatch is never implied. Tokens and backup keys are never written to receipts.
`;

function parseArgs(argv) {
  const flags = new Set();
  const rest = [];
  for (const argument of argv) {
    if (argument === '--force-gate' || argument === '-ForceGate') flags.add('force-gate');
    else if (argument === '--resume') flags.add('resume');
    else rest.push(argument);
  }
  return {command: rest[0] || 'help', id: rest[1], extra: rest.slice(2), flags};
}

export async function main(argv = process.argv.slice(2), {cwd = process.cwd(), stdout = console.log, stderr = console.error} = {}) {
  const {command, id, extra, flags} = parseArgs(argv);
  const needsId = ['dispatch', 'status', 'verify'].includes(command);
  if (extra.length || (id && !needsId) || (needsId && !/^[a-f0-9]{64}$/.test(id || ''))) throw Error('EXACT_ARGUMENTS_REQUIRED');
  if (command === 'help' || command === '--help' || command === '-h') {
    stdout(help);
    return {ok: true, command: 'help'};
  }
  const repo = findGitRoot(cwd);
  const forceGate = flags.has('force-gate');
  if (command === 'preflight') return preflight(repo);
  if (command === 'build') return buildCandidate(repo, {forceGate});
  if (command === 'seal') return sealCandidate(repo);
  if (command === 'scratch-restore') return scratchRestore(repo, {resume: flags.has('resume')});
  if (command === 'rehearse') return rehearseMigrations(repo);
  if (command === 'prepare') return prepare(repo);
  if (command === 'dispatch' && /^[a-f0-9]{64}$/.test(id || '')) return dispatch(repo, id);
  if (command === 'status' && /^[a-f0-9]{64}$/.test(id || '')) return status(repo, id);
  if (command === 'verify' && /^[a-f0-9]{64}$/.test(id || '')) return verify(repo, id);
  if (command === 'all') {
    const evidence = await preflight(repo);
    const built = await buildCandidate(repo, {forceGate});
    const sealed = await sealCandidate(repo);
    const restored = await scratchRestore(repo);
    const rehearsal = await rehearseMigrations(repo);
    const prepared = await prepare(repo);
    return {ok: true, command: 'all', evidence: {version: evidence.candidate.version, baseline: evidence.baseline.commit}, built: built.stage, sealed: sealed.id, restored: restored.restored, rehearsal: rehearsal.commit, prepared};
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
