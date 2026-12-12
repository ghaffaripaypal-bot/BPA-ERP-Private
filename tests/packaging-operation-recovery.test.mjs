import * as moduleCancellationState from '../app/lib/module-cancellation-state.mjs';
import * as rawPartsCleanroom from '../app/lib/raw-parts-cleanroom.mjs';
import * as injectionMaterialRequestAccess from '../app/lib/injection-material-request-access.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {operationScopeDefinition} from '../app/lib/operation-scopes.mjs';
const source=readFileSync(new URL('../app/api/operation-requests/route.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;

for(const [scope,warehouseId] of [['packaging:receive','WH-PACK'],['packaging:carton:receive-carton','WH-FP'],['packaging:carton:complete-carton','WH-FP']])test(scope+' recovery checks live custody and queries only the acting user',async()=>{
 const actor={id:warehouseId==='WH-FP'?'usr-ghavamzadeh':'delegated-operator'},operations=[];
 let assigned=false,record=true;
 const mod={exports:{}};
 const mocks={
  '../../lib/module-cancellation-state.mjs':moduleCancellationState,
  '../../lib/raw-parts-cleanroom.mjs':rawPartsCleanroom,
  '../../lib/injection-material-request-access.mjs':injectionMaterialRequestAccess,
  '../../../db':{getD1:()=>({})},
  '../../../db/auth':{
   requireSessionUser:async()=>actor,hasRolePermission:async()=>true,
   requireRolePermission:async(_u,view,permission)=>{if(view==='packaging:batches'&&permission==='record'&&!record)throw Error('ROLE_PERMISSION_DENIED');},
  },
  '../../lib/cleanroom-custody.mjs':{},
  '../../lib/purchase-stage-access.mjs':{purchaseActionStage:()=>null},
  '../../lib/packaging-custody.mjs':{
   physicalPackagingCustody:async(_db,id)=>assigned&&id===actor.id?{id:'WH-PACK'}:null,
   cartonWarehouseCustody:async(_db,id)=>assigned&&id===actor.id?{id:'WH-FP'}:null,
  },
  '../../lib/monthly-plan-policy.mjs':{}, '../../lib/operation-scopes.mjs':{operationScopeDefinition},
  '../../lib/operation-state.mjs':{
   operationErrorResponse:()=>null,
   readOperation:async(_db,id)=>{operations.push(['read',id]);return {status:'committed'};},
   cancelOperation:async(_db,id)=>{operations.push(['cancel',id]);return {status:'cancelled'};},
  },
 };
 vm.runInNewContext(compiled,{module:mod,exports:mod.exports,require:id=>{assert.ok(id in mocks,id);return mocks[id];},Request,Response,URL,Object,Error});
 const fields={scope,requestKey:'fixture-operation-1',payloadHash:'a'.repeat(64),userId:'someone-else'};
 const url='http://localhost/api/operation-requests',get=()=>mod.exports.GET(new Request(url+'?'+new URLSearchParams(fields)));
 const cancel=()=>mod.exports.POST(new Request(url,{method:'POST',body:JSON.stringify(fields)}));
 assert.equal((await get()).status,403);assert.deepEqual(operations,[]);
 assigned=true;record=false;assert.equal((await get()).status,403);assert.deepEqual(operations,[]);
 record=true;assert.equal((await get()).status,200);assert.equal((await cancel()).status,200);
 assert.deepEqual(operations,[['read',actor.id],['cancel',actor.id]]);
});
