import {hash} from './identity.mjs';
import {assert} from './io.mjs';

const keyName = 'BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY';
const providerName = 'BPA_ERP_ASSISTANT_PROVIDER';
const validKey = /^sk-[A-Za-z0-9]{16,128}$/;

export function environmentFingerprint(vars) {
  return hash(JSON.stringify([...vars].sort(([left], [right]) => left.localeCompare(right))));
}

// Only the two approved settings can be changed. The intent receives proof, never variables.
export function planDeepSeekActivation(context, key) {
  assert(context.app === 'bpa-erp-copy-20261015' && context.vars.get('BPA_ENVIRONMENT') === 'liara-production' &&
    context.vars.get('BPA_ERP_ASSISTANT_ENABLED') === '1', 'ASSISTANT_PRODUCTION_ENV_REQUIRED');
  const rows = context.project.envs;
  assert(Array.isArray(rows) && rows.every(row => typeof row.key === 'string' && typeof row.value === 'string') &&
    rows.length === context.vars.size && environmentFingerprint(context.vars) === context.provider.envFingerprint, 'ASSISTANT_ENV_SNAPSHOT_INVALID');
  const previousProvider = context.vars.get(providerName) ?? null;
  assert(!context.vars.has(keyName) && (previousProvider === null || previousProvider === 'openai'), 'ASSISTANT_PROVIDER_BASELINE_CHANGED');
  assert(typeof key === 'string' && validKey.test(key) && ![...context.vars.values()].includes(key), 'DISTINCT_DEEPSEEK_KEY_REQUIRED');
  const variables = new Map(context.vars);
  variables.set(keyName, key);
  variables.set(providerName, 'deepseek');
  assert(variables.size <= 200, 'LIARA_ENV_LIMIT_EXCEEDED');
  const proof = {type: 'enable-deepseek-v1', previousProvider, before: context.provider.envFingerprint, after: environmentFingerprint(variables)};
  return {proof, envs: Object.fromEntries(variables)};
}

export function verifyDeepSeekActivation(context, proof, initial, releaseId) {
  assert(proof.type === 'enable-deepseek-v1' && proof.before === initial.envFingerprint &&
    (proof.previousProvider === null || proof.previousProvider === 'openai') &&
    context.vars.get(providerName) === 'deepseek' && context.vars.has(keyName) &&
    context.project.envs.length === context.vars.size && context.provider.envFingerprint === proof.after, 'CONFIG_OR_ENV_DRIFT');
  const prior = new Map(context.vars);
  prior.delete(keyName);
  if (proof.previousProvider === null) prior.delete(providerName);
  else prior.set(providerName, proof.previousProvider);
  assert(environmentFingerprint(prior) === proof.before, 'UNRELATED_ENV_CHANGED');
  // Liara creates a release on any environment edit and does not document compare-and-swap.
  const [current, previous] = context.history.releases;
  assert(current?._id === releaseId && previous?._id === initial.baseline.release, 'CONCURRENT_PROVIDER_RELEASE');
}

export async function readActivationKey(input = process.stdin) {
  assert(!input.isTTY, 'PRIVATE_KEY_PIPE_REQUIRED');
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of input) {
      const bytes = Buffer.from(chunk);
      chunks.push(bytes);
      size += bytes.length;
      assert(size <= 256, 'INVALID_KEY_INPUT');
    }
    const bytes = Buffer.concat(chunks);
    try {
      const key = bytes.toString('utf8').trim();
      assert(validKey.test(key), 'INVALID_KEY_INPUT');
      return key;
    } finally { bytes.fill(0); }
  } finally { for (const chunk of chunks) chunk.fill(0); }
}
