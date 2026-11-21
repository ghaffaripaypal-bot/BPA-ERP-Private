import test from 'node:test';
import assert from 'node:assert/strict';
import {hasIndividualStandard,performanceReviewState,performanceIneligibilityReason,performanceIneligibilityLabel,nextPerformanceState} from '../app/lib/assembly-performance-review.mjs';

test('team, support and missing standards are not individually reviewed',()=>{
  assert.equal(hasIndividualStandard({activityType:'support',performanceMaxPerHour:120,helpers:[]}),false);
  assert.equal(hasIndividualStandard({activityType:'production',performanceMaxPerHour:120,helpers:[{name:'helper'}]}),false);
  assert.equal(hasIndividualStandard({activityType:'production',performanceMaxPerHour:0,helpers:[]}),false);
  assert.equal(hasIndividualStandard({activityType:'production',performanceMaxPerHour:120,helpers:[]}),true);
});

test('filter state keeps pending only for individually scored records',()=>{
  const pendingTeam={activityType:'production',performanceMaxPerHour:120,helpers:[{name:'h'}],performanceState:'pending_supervisor'};
  assert.equal(performanceReviewState(pendingTeam),'not_applicable');
  assert.equal(performanceIneligibilityReason(pendingTeam),'team');
  assert.equal(performanceIneligibilityLabel('team'),'ثبت گروهی؛ بدون ارزیابی فردی');
  const pendingSolo={activityType:'production',performanceMaxPerHour:90,helpers:[],performanceState:'pending_supervisor'};
  assert.equal(performanceReviewState(pendingSolo),'pending_supervisor');
  assert.equal(performanceIneligibilityReason(pendingSolo),null);
});

test('next review state matches create rules, including support with a standard',()=>{
  assert.equal(nextPerformanceState({activityType:'production',helperCount:0,maxPerHour:80}),'pending_supervisor');
  assert.equal(nextPerformanceState({activityType:'support',helperCount:0,maxPerHour:80}),'not_applicable');
  assert.equal(nextPerformanceState({activityType:'production',helperCount:1,maxPerHour:80}),'not_applicable');
  assert.equal(nextPerformanceState({activityType:'production',helperCount:0,maxPerHour:0}),'not_applicable');
});
