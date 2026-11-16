import test from 'node:test';
import assert from 'node:assert/strict';
import {canReadMonthlyPlan,canManageMonthlyPlan,monthlyPlanPermission,monthlyPlanScope} from '../app/lib/monthly-plan-policy.mjs';
import {permissionAllows,resolveAccess,emptyAccess} from '../app/lib/access-policy.mjs';

const flags=(canView,canRecord=0,canEdit=0,canApprove=0)=>({canView,canRecord,canEdit,canApprove});
const row=(viewId,v,r=0,e=0,a=0)=>({viewId,...flags(v,r,e,a)});

function user(id, roleTitle, grants){
  return {id, roleTitle, accessResolved:true, permissions:resolveAccess(roleTitle, grants)};
}

const auditorRole='ممیز جامع سامانه';
const plannerRole='مسئول برنامه‌ریزی';
const warehouseRole='سرپرست انبارها';

const auditorGrants=[row('plan',1,1,1,1),row('plan:monthly',1,1,1,1)];
const plannerGrants=[row('plan',1,0,0,0),row('plan:monthly',1,0,0,0)];
const parentOnly=[row('plan',1,1,1,1)];

test('monthly plan canView is role-permission based and ignores account id',()=>{
  const milad=user('usr-milad-zamani',auditorRole,auditorGrants);
  const abdoli=user('usr-abdoli',plannerRole,plannerGrants);
  const otherAuditor=user('usr-other-auditor',auditorRole,auditorGrants);
  const otherPlanner=user('usr-other-planner',plannerRole,plannerGrants);
  for(const actor of [milad,abdoli,otherAuditor,otherPlanner]){
    assert.equal(canReadMonthlyPlan(actor),true,actor.id);
    assert.equal(monthlyPlanPermission(actor,'view'),true);
    assert.equal(permissionAllows(actor,monthlyPlanScope,'view'),true);
  }
});

test('monthly plan canRecord stays with the managing role only, even for a second account',()=>{
  const milad=user('usr-milad-zamani',auditorRole,auditorGrants);
  const otherAuditor=user('usr-other-auditor',auditorRole,auditorGrants);
  const abdoli=user('usr-abdoli',plannerRole,plannerGrants);
  const otherPlanner=user('usr-other-planner',plannerRole,plannerGrants);
  assert.equal(canManageMonthlyPlan(milad),true);
  assert.equal(canManageMonthlyPlan(otherAuditor),true);
  assert.equal(monthlyPlanPermission(milad,'record'),true);
  assert.equal(monthlyPlanPermission(milad,'edit'),true);
  assert.equal(monthlyPlanPermission(milad,'approve'),true);
  for(const actor of [abdoli,otherPlanner]){
    assert.equal(canReadMonthlyPlan(actor),true,actor.id);
    assert.equal(canManageMonthlyPlan(actor),false,actor.id);
    assert.equal(monthlyPlanPermission(actor,'record'),false);
    assert.equal(monthlyPlanPermission(actor,'edit'),false);
    assert.equal(monthlyPlanPermission(actor,'approve'),false);
    assert.equal(permissionAllows(actor,monthlyPlanScope,'record'),false);
  }
});

test('parent plan grant and manager title without plan:monthly stay denied',()=>{
  const ghavam=user('usr-ghavamzadeh',warehouseRole,parentOnly);
  const titled=user('usr-ghavamzadeh','مدیر تولید',parentOnly);
  const unknown=user('unknown','مدیر تولید',parentOnly);
  const miladWithoutGrant=user('usr-milad-zamani',auditorRole,parentOnly);
  for(const actor of [ghavam,titled,unknown,miladWithoutGrant]){
    assert.equal(canReadMonthlyPlan(actor),false,`${actor.id}:${actor.roleTitle}`);
    assert.equal(canManageMonthlyPlan(actor),false);
  }
});

test('plan:monthly cannot inherit from the plan parent and is closed when omitted',()=>{
  const inherited=resolveAccess(auditorRole,[row('plan',1,1,1,1)]);
  const monthly=inherited.find(r=>r.viewId==='plan:monthly');
  assert.deepEqual({...emptyAccess,...flags(monthly.canView,monthly.canRecord,monthly.canEdit,monthly.canApprove)},emptyAccess);
  assert.equal(permissionAllows({roleTitle:auditorRole,permissions:inherited},monthlyPlanScope,'view'),false);
});
