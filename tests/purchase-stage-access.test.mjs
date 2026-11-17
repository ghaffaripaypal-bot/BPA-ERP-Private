import test from 'node:test';
import assert from 'node:assert/strict';
import {purchaseStageAssigned,purchaseStageScopes,legacyPurchaseStages,permissionAllows,resolveAccess} from '../app/lib/access-policy.mjs';
import {purchaseStageAllowsAsync} from '../app/lib/purchase-stage-access.mjs';

test('old identity-only purchase fixtures do not reproduce actual role stage permissions',async()=>{
 const allow=async()=>true;
 assert.equal(await purchaseStageAllowsAsync({id:'usr-milad-zamani',roleTitle:'ممیز جامع سامانه'},'decision',allow),false);
 assert.equal(await purchaseStageAllowsAsync({id:'other-owner',roleTitle:'ممیز جامع سامانه',permissions:[{viewId:'purchase:decision',canView:1}]},'decision',allow),true);
 for(const [id,stage] of [['usr-saghian','buy'],['usr-ghavamzadeh','receive']]){
  assert.equal(purchaseStageAssigned({id},stage),false);
  assert.equal(purchaseStageAssigned({id:'other-user',permissions:[{viewId:`purchase:${stage}`,canView:1}]},stage),true);
 }
});

const row=(viewId,v,r=0,e=0,a=0)=>({viewId,canView:v,canRecord:r,canEdit:e,canApprove:a});

function user(id, roleTitle, grants, accessResolved=true){
  return {id, roleTitle, accessResolved, permissions:resolveAccess(roleTitle, grants)};
}

const auditor='ممیز جامع سامانه';
const clerk='کارمند اداری';
const warehouse='سرپرست انبارها';
const purchase=[row('purchase',1,1,1,1)];

test('purchase stages follow role grants, not the historic account id',()=>{
  const decision=user('usr-other-auditor',auditor,[...purchase,row('purchase:decision',1)]);
  const buy=user('usr-other-clerk',clerk,[row('purchase',1,1,0,0),row('purchase:buy',1)]);
  const receive=user('usr-other-keeper',warehouse,[row('purchase',1,1,0,0),row('purchase:receive',1)]);
  assert.equal(purchaseStageAssigned(decision,'decision'),true);
  assert.equal(purchaseStageAssigned(decision,'buy'),false);
  assert.equal(purchaseStageAssigned(decision,'receive'),false);
  assert.equal(purchaseStageAssigned(buy,'buy'),true);
  assert.equal(purchaseStageAssigned(buy,'decision'),false);
  assert.equal(purchaseStageAssigned(receive,'receive'),true);
  assert.equal(permissionAllows(decision,purchaseStageScopes.decision,'view'),true);
  assert.equal(permissionAllows(buy,purchaseStageScopes.buy,'view'),true);
  assert.equal(permissionAllows(receive,purchaseStageScopes.receive,'view'),true);
});

test('historic account ids without a stage grant are denied once access is resolved',()=>{
  const milad=user('usr-milad-zamani',auditor,purchase);
  const saghian=user('usr-saghian',clerk,[row('purchase',1,1,0,0)]);
  const ghavam=user('usr-ghavamzadeh',warehouse,[row('purchase',1,1,0,0)]);
  for(const [actor,stage] of [[milad,'decision'],[saghian,'buy'],[ghavam,'receive']]){
    assert.equal(purchaseStageAssigned(actor,stage),false,`${actor.id}:${stage}`);
  }
  assert.equal(legacyPurchaseStages(milad).length,0);
  assert.equal(legacyPurchaseStages(saghian).length,0);
  assert.equal(legacyPurchaseStages(ghavam).length,0);
});

test('purchase canApprove and canEdit are read from the grant, canView of a stage is not approve',()=>{
  const approver=user('usr-other-auditor',auditor,[row('purchase',1,1,1,1),row('purchase:decision',1)]);
  const clerkUser=user('usr-saghian',clerk,[row('purchase',1,1,0,0),row('purchase:buy',1)]);
  assert.equal(permissionAllows(approver,'purchase','approve'),true);
  assert.equal(permissionAllows(approver,'purchase','edit'),true);
  assert.equal(permissionAllows(approver,purchaseStageScopes.decision,'approve'),false);
  assert.equal(permissionAllows(clerkUser,'purchase','approve'),false);
  assert.equal(permissionAllows(clerkUser,'purchase','edit'),false);
  assert.equal(permissionAllows(clerkUser,'purchase','record'),true);
  assert.equal(permissionAllows(clerkUser,purchaseStageScopes.buy,'view'),true);
  assert.equal(permissionAllows(clerkUser,purchaseStageScopes.buy,'record'),false);
});
