import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import test from 'node:test';
import {main, runProductionRelease} from '../scripts/release/cli.mjs';
import {environmentFingerprint, planDeepSeekActivation, readActivationKey, verifyDeepSeekActivation} from '../scripts/release/lib/deepseek-activation.mjs';

const providerName = 'BPA_ERP_ASSISTANT_PROVIDER';
const keyName = 'BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY';
const sampleKey = 'sk-' + 'x'.repeat(32);
const original = {BPA_ENVIRONMENT: 'liara-production', BPA_ERP_ASSISTANT_ENABLED: '1', UNRELATED: 'keep-this-test-value'};
function context(values, history = ['new', 'old']) {
  const vars = new Map(Object.entries(values));
  return {
    app: 'bpa-erp-copy-20261015', vars,
    project: {envs: Array.from(vars, ([key,value]) => ({key,value}))},
    provider: {envFingerprint: environmentFingerprint(vars)},
    history: {releases: history.map(_id => ({_id}))},
  };
}
for (const selector of [null, 'openai']) {
  test('activation adds exactly the intended settings and reverses the fingerprint with prior selector ' + selector, () => {
    const values = selector === null ? original : {...original, [providerName]: selector};
    const before = context(values);
    const {proof,envs} = planDeepSeekActivation(before, sampleKey);
    assert.deepEqual(Object.fromEntries(before.vars), values);
    assert.deepEqual(envs, {...values, [providerName]: 'deepseek', [keyName]: sampleKey});
    assert.deepEqual(Object.keys(proof).sort(), ['after','before','previousProvider','type']);
    assert.equal(JSON.stringify(proof).includes(sampleKey), false);
    assert.equal(JSON.stringify(proof).includes(original.UNRELATED), false);
    const baseline = {envFingerprint: before.provider.envFingerprint, baseline: {release: 'old'}};
    verifyDeepSeekActivation(context(envs), proof, baseline, 'new');
    assert.throws(() => verifyDeepSeekActivation(context({...envs,UNRELATED:'concurrent edit'}), proof, baseline, 'new'), /CONFIG_OR_ENV_DRIFT/);
    assert.throws(() => verifyDeepSeekActivation(context(envs,['new','intervening','old']), proof, baseline, 'new'), /CONCURRENT_PROVIDER_RELEASE/);
  });
}
test('scope, change of baseline, duplicate environment names and malformed/reused keys fail closed', () => {
  assert.throws(() => planDeepSeekActivation({...context(original), app:'other'}, sampleKey), /ASSISTANT_PRODUCTION_ENV_REQUIRED/);
  assert.throws(() => planDeepSeekActivation(context({...original,[providerName]:'deepseek'}), sampleKey), /BASELINE_CHANGED/);
  assert.throws(() => planDeepSeekActivation(context({...original,[keyName]:'existing'}), sampleKey), /BASELINE_CHANGED/);
  assert.throws(() => planDeepSeekActivation(context({...original,OTHER_KEY:sampleKey}), sampleKey), /DISTINCT_DEEPSEEK_KEY_REQUIRED/);
  assert.throws(() => planDeepSeekActivation(context(original), 'invalid'), /DISTINCT_DEEPSEEK_KEY_REQUIRED/);
  const duplicate = context(original);
  duplicate.project.envs.push(duplicate.project.envs[0]);
  assert.throws(() => planDeepSeekActivation(duplicate, sampleKey), /ASSISTANT_ENV_SNAPSHOT_INVALID/);
});
test('a bounded private pipe is accepted only for activation phases', async () => {
  assert.equal(await readActivationKey(Readable.from([Buffer.from(sampleKey)])), sampleKey);
  await assert.rejects(readActivationKey({isTTY:true}), /PRIVATE_KEY_PIPE_REQUIRED/);
  await assert.rejects(readActivationKey(Readable.from([Buffer.alloc(257)])), /INVALID_KEY_INPUT/);
  await assert.rejects(readActivationKey(Readable.from(['sk-project-fake'])), /INVALID_KEY_INPUT/);
  const forbidden = {[Symbol.asyncIterator]() { throw Error('INPUT_WAS_READ'); }};
  for (const phase of ['help','build','verify']) {
    const args = phase === 'verify' ? ['verify','1'.repeat(64)] : [phase];
    await assert.rejects(main([...args,'--activate-deepseek'], {privateInput:forbidden}), /ACTIVATION_PHASE_REQUIRED/);
  }
});
test('only prepare and dispatch receive the value; the returned release summary is safe to persist', async () => {
  const phases = [];
  const steps = Object.fromEntries(['preflight','build','seal','backup','prepare','dispatch','verify'].map(name => [
    name, async (...args) => {
      phases.push([name,JSON.stringify(args).includes(sampleKey)]);
      return name === 'prepare' ? {id:'1'.repeat(64)} : {};
    },
  ]));
  const summary = await runProductionRelease('test', {deepSeekKey:sampleKey,steps});
  assert.deepEqual(phases.filter(([,received]) => received).map(([name]) => name), ['prepare','dispatch']);
  assert.ok(!JSON.stringify(summary).includes(sampleKey));
});
