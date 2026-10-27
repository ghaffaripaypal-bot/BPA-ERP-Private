import test from 'node:test';
import assert from 'node:assert/strict';
const policy = await import('../app/lib/password-policy.mjs');
test('ordinary and each trusted sensitive authority use exact boundaries', () => {
 assert.equal(typeof policy.evaluateNewPassword, 'function');
 for (const authority of [{}, {isOwner:true}, {financeView:true}, {financeRecord:true}, {financeEdit:true}, {purchaseApprove:true}]) {
  const min = Object.values(authority).some(Boolean) ? 12 : 10;
  assert.equal(policy.evaluateNewPassword('vZ!qR7tN2xYm'.slice(0, min-1), {authority}).valid, false);
  assert.equal(policy.evaluateNewPassword('vZ!qR7tN2xYm'.slice(0,min), {authority}).valid, true);
 }
});
test('weak common and contextual passwords fail including localized digits', () => {
 for (const password of ['Password123!', '۱۲۳۴۵۶۷۸۹۰', 'abc.synthetic.user.Z', 'xy۰۹۱۲۳۴۵۶۷۸۹z']) {
  assert.equal(policy.evaluateNewPassword(password,{username:'synthetic.user',mobile:'09123456789'}).valid,false);
 }
});
test('count codepoints and do not return or normalize credential text', () => {
 const value='🪴'.repeat(5);
 assert.equal(policy.evaluateNewPassword(value).length,5);
 assert.equal(policy.evaluateNewPassword(value).valid,false);
 const result=policy.evaluateNewPassword('  Zq!mR8vT6x  ');
 assert.equal(result.length,14);
 assert.equal(result.valid,true);
 assert.equal(JSON.stringify(result).includes('Zq!mR8vT6x'),false);
});
test('unknown privilege is not inferred from arbitrary role labels', () => {
 assert.equal(policy.evaluateNewPassword('vZ!qR7tN2x',{roleTitle:'مدیر جامع',authority:{financeView:'false'}}).minLength,10);
});


test('blank and country-prefix/mobile formatting cannot bypass weak context checks', () => {
 for (const password of ['          ', 'zz+98 (912) 000-0000zz', 'zz9120000000zz']) {
  assert.equal(policy.evaluateNewPassword(password,{mobile:'09120000000'}).valid,false);
 }
});
