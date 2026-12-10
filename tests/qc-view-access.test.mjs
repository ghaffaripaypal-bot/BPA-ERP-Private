import * as localeFormat from '../app/lib/locale-format.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import {permissionAllows} from '../app/lib/access-policy.mjs';
import * as qa from '../app/lib/qa-role.mjs';
import * as visits from '../app/lib/qc-visits.mjs';
import * as workspace from '../app/lib/qc-workspace.mjs';
import * as stops from '../app/lib/qc-stops.mjs';
import * as trace from '../app/lib/qc-trace-forms.mjs';
import * as hemoclipIdentities from '../app/lib/hemoclip-identities.mjs';
import * as reports from '../app/lib/qc-product-report.mjs';
import * as policies from '../app/lib/qc-incoming-policy.mjs';
import * as receiptPolicies from '../app/lib/qc-receipt-policy.mjs';
import * as ncrReinspection from '../app/lib/ncr-reinspection.mjs';
import * as moduleCancellationState from '../app/lib/module-cancellation-state.mjs';
import * as inboundInvoice from '../app/lib/inbound-invoice.mjs';
import * as operationState from '../app/lib/operation-state.mjs';
import * as operationGuard from '../app/lib/operation-guard.mjs';
import * as catalogChecklists from '../app/lib/qc-catalog-checklists.mjs';
import sources from '../app/data/qc-source-templates.json' with {type:'json'};

async function fixture(view=1){
 const user={id:'barikani-fixture',displayName:'مسئول فنی آزمون',roleTitle:'مسئول فنی',permissions:[{viewId:'qc-inspections',canView:view,canRecord:0,canEdit:0,canApprove:0}]};
 let reads=0,writes=0;
 const db={prepare(){const q={bind(){return q;},async all(){reads++;return {results:[]};},async first(){reads++;return null;},async run(){writes++;throw Error('UNEXPECTED_WRITE');}};return q;},async batch(){writes++;throw Error('UNEXPECTED_BATCH');}};
 const auth={requireSessionUser:async()=>user,requireRolePermission:async(u,id,action)=>{if(!permissionAllows(u,id,action))throw Error('ROLE_PERMISSION_DENIED');},hasRolePermission:async(u,id,action)=>permissionAllows(u,id,action),isProductionManager:()=>false};
 const mocks={'../../lib/locale-format.mjs':localeFormat,'../../../db/runtime-schema':{getRuntimeD1:()=>db},'../../../db/auth':auth,'../../lib/qa-role.mjs':qa,'../../lib/qc-visits.mjs':visits,'../../lib/qc-workspace.mjs':workspace,'../../lib/qc-stops.mjs':stops,'../../lib/qc-trace-forms.mjs':trace,'../../lib/qc-product-report.mjs':reports,'../../lib/qc-incoming-policy.mjs':policies,'../../data/qc-source-templates.json':{default:sources},'../../lib/qc-workspace-data.mjs':{qcLookups:async()=>({catalog:[],products:[],modules:[],parts:[],stock:[],definitions:[]})},'../../../db/qc-definitions':{QcDefinitionError:class extends Error{}}};
 mocks['../../lib/qc-receipt-policy.mjs']=receiptPolicies;
 mocks['../../lib/ncr-reinspection.mjs']=ncrReinspection;
 mocks['../../lib/module-cancellation-state.mjs']=moduleCancellationState;
 mocks['../../lib/inbound-invoice.mjs']=inboundInvoice;
 mocks['../../lib/operation-state.mjs']=operationState;
 mocks['../../lib/operation-guard.mjs']=operationGuard;
 mocks['../../lib/qc-catalog-checklists.mjs']=catalogChecklists;
 mocks['../../lib/hemoclip-identities.mjs']=hemoclipIdentities;
 const routes={};
 for(const name of ['qc-inspections','qc-trace-forms','qc-product-reports','qc-incoming-policies']){
  const source=await readFile(new URL(`../app/api/${name}/route.ts`,import.meta.url),'utf8'),mod={exports:{}};
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  vm.runInNewContext(code,{module:mod,exports:mod.exports,require:key=>{if(!(key in mocks))throw Error('Unexpected import '+key);return mocks[key];},crypto,TextEncoder,Uint8Array,Request,Response,Headers,URL,Date,Error,console:{error(){}}});routes[name]=mod.exports;
 }
 return {routes,user,counts:()=>({reads,writes})};
}

test('technical viewer can read QC workspace, every stage history, trace forms and product reports without writes',async()=>{
 const f=await fixture();
 const response=await f.routes['qc-inspections'].GET(new Request('http://localhost/api/qc-inspections?workspace=1'));
 assert.equal(response.status,200);const data=await response.json();assert.equal(data.permissions.canInspect,false);assert.equal(data.permissions.canManage,false);assert.equal(data.permissions.canApprove,false);assert.ok(data.lookups);
 for(const stage of ['incoming','imported','injection','in_process','final'])assert.equal((await f.routes['qc-inspections'].GET(new Request('http://localhost/api/qc-inspections?history=1&stage='+stage))).status,200,stage);
 const traceResponse=await f.routes['qc-trace-forms'].GET(new Request('http://localhost/api/qc-trace-forms'));
 assert.equal(traceResponse.status,200);assert.equal((await traceResponse.json()).canRecord,false);
 assert.equal((await f.routes['qc-product-reports'].GET(new Request('http://localhost/api/qc-product-reports'))).status,200);
 assert.ok(f.counts().reads>0);assert.equal(f.counts().writes,0);
});
test('view permission does not grant inspection, template changes, QC scope decisions, trace writes or report finalization',async()=>{
 const f=await fixture();
 for(const [route,actions] of [['qc-inspections',['inspect-entity','inspect-incoming','inspect-independent','inspect-release','create-template','approve-template','install-catalog-checklists']],['qc-product-reports',['create','finalize']],['qc-trace-forms',['create']],['qc-incoming-policies',['save']]])for(const action of actions){
  const response=await f.routes[route].POST(new Request('http://localhost/api/'+route,{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost'},body:JSON.stringify({action})}));assert.equal(response.status,403,route+':'+action);
 }
 assert.equal(f.counts().writes,0);
});
test('denied QC view stays denied at every read endpoint and does not query QC data',async()=>{
 const f=await fixture(0);
 for(const route of ['qc-inspections','qc-trace-forms','qc-product-reports'])assert.equal((await f.routes[route].GET(new Request('http://localhost/api/'+route))).status,403,route);
 assert.deepEqual(f.counts(),{reads:0,writes:0});
});
