import test from 'node:test';
import assert from 'node:assert/strict';
import * as policy from '../app/lib/access-policy.mjs';

const row=(viewId,flags={})=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1,...flags});
test('BASE14 new actions are independent, deny by default and unknown actions fail closed',()=>{
 const user={roleTitle:'مسئول',permissions:[row('payroll')]};
 for(const action of ['delete','export','print','made-up'])assert.equal(policy.permissionAllows(user,'payroll',action),false,action);
 user.permissions=[row('payroll',{canExport:1})];
 assert.equal(policy.permissionAllows(user,'payroll','export'),true);
 assert.equal(policy.permissionAllows(user,'payroll','print'),false);
});
test('BASE14 seven fields retain parent inheritance and explicit personal denial',()=>{
 assert.equal(policy.accessFields.length,7);
 const permissions=policy.resolveAccess('مسئول',[row('warehouse',{canExport:1,canPrint:1})],[row('warehouse:history',{canExport:0,canPrint:1})]);
 assert.equal(policy.permissionAllows({roleTitle:'مسئول',permissions},'warehouse:history','export'),false);
 assert.equal(policy.permissionAllows({roleTitle:'مسئول',permissions},'warehouse:history','print'),true);
});
test('BASE14 unsupported operations are disabled and cannot be granted by a forged matrix',()=>{
 assert.equal(policy.scopeFields('dashboard').includes('canDelete'),false);
 assert.throws(()=>policy.validateAccessRows([row('dashboard',{canDelete:1,canExport:0,canPrint:0})]));
 assert.equal(policy.permissionAllows({roleTitle:'مسئول',permissions:[row('dashboard',{canDelete:1})]},'dashboard','delete'),false);
});


test('BASE14 editing a normal child flag does not inherit unsupported output operations',()=>{
 const rows=policy.resolveAccess('مسئول',[row('warehouse',{canExport:1,canPrint:1,canDelete:1})]);
 const child=rows.find(r=>r.viewId==='warehouse:in');assert.equal(child.canExport,0);assert.equal(child.canPrint,0);assert.equal(child.canDelete,0);
 assert.doesNotThrow(()=>policy.validateAccessRows([{...child,canRecord:0}]));
});
