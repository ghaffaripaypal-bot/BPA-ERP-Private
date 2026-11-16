import assert from 'node:assert/strict';
import {test} from 'node:test';
import {permissionAllows} from '../app/lib/access-policy.mjs';
import {isQaOwner} from '../app/lib/qa-role.mjs';
import {isFactoryManager,isSystemOwner,isProductionManager,isProductionPlanner} from '../app/lib/system-access.mjs';
import {
  systemOwnerScope,systemOwnerLabel,factoryManagerRole,factoryManagerScope,
  cleanroomKeeperRole,materialsKeeperRole,packagingKeeperRole,
  cleanroomCustodyScope,materialsCustodyScope,packagingCustodyScope,assemblyCustodyScope,
  cleanroomCustodyWarehouses,materialsCustodyWarehouses,packagingCustodyWarehouses,assemblyCustodyWarehouses,
  custodyScopeForWarehouse,provisionalAccessNames,
  dailyReportCopyAuthorScope,dailyReportCopyRecipientScope,
  leaveManageAllScope,injectionExecutorScope,
} from '../app/lib/jk4-access-names.mjs';

const flags=(viewId,canView=1,canRecord=0,canEdit=0,canApprove=0)=>({viewId,canView,canRecord,canEdit,canApprove});
const actor=(id,roleTitle,permissions)=>({id,roleTitle,accessResolved:true,permissions});

const momayez='ممیز جامع سامانه';
const ownerPerms=[flags('admin',1,1,1,1),flags(systemOwnerScope,1),flags('plan',1,1,1,1),flags('plan:monthly',1,1,1,1),flags('daily-reports',1,1,0,1)];
const managerPerms=[flags(factoryManagerScope,1),flags('injection-plan',1,1,0,0),flags('injection-plan:manual',1),flags('injection-plan:manage-others',1)];
const plannerPerms=[flags('plan',1,0,0,0),flags('plan:monthly',1)];

test('confirmed warehouse titles and custody scopes are centralized',()=>{
  assert.equal(provisionalAccessNames.pendingOwnerApproval,false);
  assert.equal(systemOwnerLabel,'صاحب سیستم');
  assert.equal(factoryManagerRole,'مدیر کارخانه');
  assert.deepEqual(provisionalAccessNames.roles.map(r=>r.title),[factoryManagerRole,cleanroomKeeperRole,materialsKeeperRole,packagingKeeperRole]);
  assert.ok(provisionalAccessNames.permissions.find(p=>p.scope===factoryManagerScope).roles.includes(momayez));
  assert.equal(custodyScopeForWarehouse('WH-CLEAN'),cleanroomCustodyScope);
  assert.equal(cleanroomKeeperRole,'انباردار کلین‌روم');
  assert.equal(materialsKeeperRole,'انباردار کل');
  assert.equal(packagingKeeperRole,'انباردار بسته‌بندی');
  assert.equal(custodyScopeForWarehouse('WH-INJECTION'),'');
  assert.equal(custodyScopeForWarehouse('WH-FP'),materialsCustodyScope);
  assert.equal(custodyScopeForWarehouse('WH-PACK'),packagingCustodyScope);
  assert.equal(custodyScopeForWarehouse('PACKING'),packagingCustodyScope);
  assert.equal(custodyScopeForWarehouse('WH-ASSEMBLY'),assemblyCustodyScope);
  assert.equal(custodyScopeForWarehouse('UNKNOWN'),'');
  assert.ok(cleanroomCustodyWarehouses.includes('WH-CLEAN'));
  assert.ok(!materialsCustodyWarehouses.includes('WH-PACK'));
  assert.ok(!packagingCustodyWarehouses.includes('WH-FP'));
});

test('صاحب سیستم is a role permission, not a user id',()=>{
  const milad=actor('usr-milad-zamani',momayez,ownerPerms);
  const otherMomayez=actor('usr-someone-else',momayez,ownerPerms);
  const miladWithout=actor('usr-milad-zamani',momayez,[flags('admin',1,1,1,1)]);
  const unresolved=actor('usr-milad-zamani',momayez,undefined);
  unresolved.accessResolved=false;
  assert.equal(isSystemOwner(milad),true);
  assert.equal(isQaOwner(milad),true);
  assert.equal(permissionAllows(milad,systemOwnerScope,'view'),true);
  assert.equal(permissionAllows(milad,systemOwnerScope,'record'),false);
  assert.equal(isSystemOwner(otherMomayez),true);
  assert.equal(isQaOwner(otherMomayez),true);
  assert.equal(isSystemOwner(miladWithout),false);
  assert.equal(isQaOwner(miladWithout),false);
  assert.equal(isSystemOwner({id:'usr-milad-zamani'}),false);
});

test('factory manager is a separate role capability and cannot use production-manager privileges',()=>{
  const vacant=actor('usr-nobody',factoryManagerRole,managerPerms);
  const miladWithout=actor('usr-milad-zamani',momayez,ownerPerms);
  const milad=actor('usr-milad-zamani',momayez,[...ownerPerms,...managerPerms]);
  const otherMomayez=actor('usr-someone-else',momayez,[...ownerPerms,...managerPerms]);
  const unusedTitle=actor('usr-x','مدیر تولید',[flags('admin',1,1,1,1)]);
  const adminTitle=actor('usr-y','ادمین سیستم',[flags('admin',1,1,1,1)]);
  assert.equal(isFactoryManager(vacant),true);
  assert.equal(isProductionManager(vacant),false);
  assert.equal(isProductionManager(miladWithout),false);
  assert.equal(isProductionManager(milad),true);
  assert.equal(isProductionManager(otherMomayez),true);
  assert.equal(isProductionManager(unusedTitle),false);
  assert.equal(isProductionManager(adminTitle),false);
  assert.equal(isProductionPlanner(vacant),false);
  assert.equal(isProductionPlanner(actor('usr-abdoli','مسئول برنامه‌ریزی',plannerPerms)),true);
  assert.equal(isProductionPlanner(milad),true);
  assert.equal(isProductionPlanner(miladWithout),true);
  assert.equal(isProductionPlanner(unusedTitle),false);
});

test('canView of صاحب سیستم is not canRecord and factory-manager is not purchase approve',()=>{
  const owner=actor('usr-milad-zamani',momayez,ownerPerms);
  const factory=actor('usr-nobody',factoryManagerRole,[...managerPerms,flags('purchase',1,1,1,0)]);
  assert.equal(permissionAllows(owner,systemOwnerScope,'view'),true);
  assert.equal(permissionAllows(owner,systemOwnerScope,'approve'),false);
  assert.equal(permissionAllows(factory,'purchase','approve'),false);
  assert.equal(permissionAllows(factory,factoryManagerScope,'view'),true);
});
