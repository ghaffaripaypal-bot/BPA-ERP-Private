import test from 'node:test';
import assert from 'node:assert/strict';
import {planningViews, planningEntry, planningScopeFromUrl, withPlanningScope, matchesPlanningScope, planningOptions} from '../app/lib/planning-workspace.mjs';

test('workspace navigation retains only original authorized routes', () => {
  const allowed = new Set(['ppc', 'progress', 'material-needs']);
  assert.deepEqual(planningViews.filter(view => allowed.has(view)), ['material-needs', 'progress', 'ppc']);
  assert.equal(planningEntry(view => allowed.has(view)), 'material-needs');
  assert.equal(planningEntry(() => false), undefined);
});

test('shared selection round-trips on historical links and preserves direct plan ID', () => {
  const scope = {product: 'فورسپس & ۲۳', month: '1405/08'};
  const query = withPlanningScope('?view=plan&plan=AP1', scope);
  assert.deepEqual(planningScopeFromUrl(query), scope);
  assert.equal(new URLSearchParams(query).get('plan'), 'AP1');
  assert.deepEqual(planningScopeFromUrl('?planningMonth=1405%2F13'), {product:'',month:''});
});

test('order month prefers document plan month and filters by exact product', () => {
  const scope = {product:'هندل',month:'1405/08'};
  const months = new Map([['p','آبان ۱۴۰۵']]);
  const row = {productName:'هندل',planId:'p',workDate:'1405/09/01'};
  assert.equal(matchesPlanningScope(row,scope,months), true);
  assert.equal(matchesPlanningScope(row,scope,new Map()), false);
  assert.equal(matchesPlanningScope({...row,productName:'هندل ۲'},scope,months), false);
  assert.equal(matchesPlanningScope({productName:'هندل'},scope,months), false);
  assert.equal(matchesPlanningScope({...row,planMonth:'آبان 1405'},scope,new Map()), true);
  assert.equal(matchesPlanningScope({...row,planMonth:'ماه نامعتبر',workDate:'1405/08/20'},scope,new Map()), false);
  assert.equal(matchesPlanningScope({...row,workDate:'2026-11-17'},scope,new Map()), true);
  assert.deepEqual(planningOptions([row,{productName:'هندل',planMonth:'1405-08'},{productName:'ب',workDate:'1405/07/12'}],months).months,['1405/08','1405/07']);
});
