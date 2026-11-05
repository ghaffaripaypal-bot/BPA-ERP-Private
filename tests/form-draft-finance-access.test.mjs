import test from 'node:test';
import assert from 'node:assert/strict';
import {projectAccessDraft,updateAccessDraft} from '../app/lib/access-draft.mjs';
import {emptyAccess,permissionAllows,validateAccessRows} from '../app/lib/access-policy.mjs';

test('restoring an unrelated field edit never regrants export revoked by another administrator',()=>{
 const old={viewId:'finance',...emptyAccess,canView:1,canExport:1};
 const changes=updateAccessDraft({},'finance','canRecord',true,old,old);
 assert.deepEqual(changes,{finance:{canRecord:1}});
 const fresh={...old,canExport:0};
 const projected=projectAccessDraft([fresh],[fresh],changes);
 assert.equal(projected[0].canRecord,1);assert.equal(projected[0].canExport,0);
 const persisted=validateAccessRows(projected);
 assert.equal(permissionAllows({id:'fixture',roleTitle:'کارمند اداری',permissions:persisted},'finance','export'),false);
 assert.equal(permissionAllows({id:'fixture',roleTitle:'کارمند اداری',permissions:persisted},'finance','record'),true);
});
test('new user override projects untouched permissions from the current inherited role',()=>{
 const old={viewId:'finance',...emptyAccess,canView:1,canExport:1};
 const changes=updateAccessDraft({},'finance','canRecord',true,old,old);
 const freshInherited={...old,canExport:0,canPrint:1};
 const projected=projectAccessDraft([], [freshInherited], changes);
 assert.deepEqual(projected,[{...freshInherited,canRecord:1}]);
});
test('return to inheritance, explicit view disable and reverting an edit keep their intended scope',()=>{
 const base={viewId:'finance',...emptyAccess,canView:1,canExport:1};
 assert.deepEqual(projectAccessDraft([base],[base],{finance:null}),[]);
 const changes=updateAccessDraft({},'finance','canView',false,base,base);
 const projected=projectAccessDraft([{...base,canPrint:1}],[base],changes);
 assert.deepEqual(projected,[{viewId:'finance',...emptyAccess}]);
 const draft=updateAccessDraft({},'finance','canRecord',true,base,base);
 assert.deepEqual(updateAccessDraft(draft,'finance','canRecord',false,base,{...base,canRecord:1}),{});
});
