import test from 'node:test';
import assert from 'node:assert/strict';
import * as scopeClient from '../app/lib/report-plan-scope-client.mjs';
test('progress keeps exact achievement separate from bounded width and percent surplus',()=>{
 assert.equal(typeof scopeClient.scopeProgress,'function','bounded progress calculation is missing');
 for(const [target,produced,want] of [
  [1000,1166,{percent:116.6,visualPercent:100,surplusPercent:16.6,exactPercent:116.6}],
  [1000,1400,{percent:140,visualPercent:100,surplusPercent:40,exactPercent:140}],
  [1000,500,{percent:50,visualPercent:50,surplusPercent:0,exactPercent:50}],
  [1000,1000,{percent:100,visualPercent:100,surplusPercent:0,exactPercent:100}],
  [1000,0,{percent:0,visualPercent:0,surplusPercent:0,exactPercent:0}],
  [3,1,{percent:33.3,visualPercent:33.3,surplusPercent:0,exactPercent:33.3333333333333}],
 ])assert.deepEqual(scopeClient.scopeProgress(target,produced),want);
});
test('missing target, production, zero target or partial cohort never become a zero progress',()=>{
 assert.equal(typeof scopeClient.scopeProgress,'function','bounded progress calculation is missing');
 for(const [target,produced,complete] of [[null,1166,true],[1000,null,true],[0,10,true],[1000,1166,false]])assert.equal(scopeClient.scopeProgress(target,produced,complete),null);
});
