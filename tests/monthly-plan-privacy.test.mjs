import {loadReadApiForTest} from './helpers/api-v1-modules.mjs';
import {apiTokenUseStub} from './helpers/api-token-last-used.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {minimumCommitmentSnapshotSql} from '../app/lib/purchase-minimum.mjs';
const root=new URL('../',import.meta.url);
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const monthlyFlags=(canView,canRecord=0,canEdit=0,canApprove=0)=>({canView,canRecord,canEdit,canApprove});
function monthlyActor(id){
  if(id==='usr-milad-zamani')return {id,roleTitle:'ممیز جامع سامانه',accessResolved:true,permissions:[
    {viewId:'plan',...monthlyFlags(1,1,1,1)},{viewId:'plan:monthly',...monthlyFlags(1,1,1,1)},
    {viewId:'reports',...monthlyFlags(1)},{viewId:'backup',...monthlyFlags(1,1,0,1)},{viewId:'material-needs',...monthlyFlags(1,1,1,1)},{viewId:'monthly-closing',...monthlyFlags(1,1,1,1)}]};
  if(id==='usr-abdoli')return {id,roleTitle:'مسئول برنامه‌ریزی',accessResolved:true,permissions:[
    {viewId:'plan',...monthlyFlags(1)},{viewId:'plan:monthly',...monthlyFlags(1)},
    {viewId:'reports',...monthlyFlags(1)},{viewId:'material-needs',...monthlyFlags(1,1,1,1)},{viewId:'monthly-closing',...monthlyFlags(1)}]};
  return {id,roleTitle:'مدیر تولید',accessResolved:true,permissions:[
    {viewId:'plan',...monthlyFlags(1,1,1,1)},{viewId:'reports',...monthlyFlags(1)},{viewId:'backup',...monthlyFlags(1,1,1,1)},{viewId:'material-needs',...monthlyFlags(1)},{viewId:'monthly-closing',...monthlyFlags(1,1,1,1)}]};
}
globalThis.__monthlyPrivacy={user:monthlyActor('usr-ghavamzadeh'),queries:[],minimumCommitmentSnapshotSql};
async function load(name){
 let source=await readFile(new URL(`app/api/${name}/route.ts`,root),'utf8');
 source=source.replace("'../../../db/purchase-access'",JSON.stringify(data('export const purchaseReadScope=async()=>({sql:"0",args:[]});')));
  source=source.replace(/"\.\.\/_lib"/g,JSON.stringify(data(`export const apiUser=async()=>globalThis.__monthlyPrivacy.user;export const apiJson=(data,status=200)=>Response.json(data,{status});export const options=()=>new Response(null,{status:204});`)));
 source=source.replace(/"cloudflare:workers"/g,JSON.stringify(data('export const env={};'))).replace(/["'](?:\.\.\/)+db\/backups["']/g,JSON.stringify(data('export const backupRecordCount=()=>0; export const createBackupSnapshot=async()=>({}); export const listBackupTables=async()=>[]; export const listStoredBackups=async()=>[]; export const retainLatestBackups=async()=>{};export const storeBackup=async()=>""; export const readBackupHealth=async()=>({});')));
 const auth=data(`export const requireSessionUser=async()=>globalThis.__monthlyPrivacy.user; export const hasRolePermission=async()=>true; export const requireRolePermission=async()=>{}; export const isProductionPlanner=()=>true; export const canViewProductionData=()=>true; export const isProductionManager=()=>true;`);
 const db=data(`export const getD1=()=>({prepare(sql){globalThis.__monthlyPrivacy.queries.push(sql);return {bind(){return this},async all(){return {results:globalThis.__monthlyPrivacy.rows?.(sql)||[]}},async first(){if(sql.includes('FROM production_supply_revision')&&sql.includes('FROM operation_revision')){const responses=globalThis.__monthlyPrivacy.revisions;return responses?responses.shift():{supply:1,operation:1}}if(sql===globalThis.__monthlyPrivacy.minimumCommitmentSnapshotSql)return {snapshot:JSON.stringify({purchases:[],receipts:[],receiptLines:[]})};return globalThis.__monthlyPrivacy.first?.(sql)||null},async run(){return {meta:{changes:0}}}}},async batch(){return []}}); export const getRuntimeD1=getD1;export {runtimeSchemaErrorMessage} from ${JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)};`);
 // Load the actual audit exports against the monitored database. A forbidden
 // branch that prepares an audit statement will be visible to the query assertions.
 const auditSource=(await readFile(new URL('db/audit.ts',root),'utf8')).replace('from "."', 'from '+JSON.stringify(db));
 const audit=data(ts.transpileModule(auditSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
 source=source.replace(/["'](?:\.\.\/)+db(?:\/runtime-schema)?["']/g,JSON.stringify(db)).replace(/["'](?:\.\.\/)+db\/auth["']/g,JSON.stringify(auth)).replace(/["'](?:\.\.\/)+db\/audit["']/g,JSON.stringify(audit));
 source=source.replace(/["']((?:\.\.\/)+lib\/[^"']+\.mjs)["']/g,(_,rel)=>JSON.stringify(new URL(rel,new URL(`app/api/${name}/route.ts`,root)).href));
 return import(data(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
test('monthly parent reads deny other accounts even with manager title and grants',async()=>{
 const route=await load('production-plans');
 for(const id of ['usr-ghavamzadeh','usr-danesh','unknown']) {globalThis.__monthlyPrivacy.user=monthlyActor(id);assert.equal((await route.GET(new Request('http://test/api'))).status,403);}
 for(const id of ['usr-milad-zamani','usr-abdoli']) {globalThis.__monthlyPrivacy.user=monthlyActor(id);assert.equal((await route.GET(new Request('http://test/api'))).status,200);}
});
test('Abdoli cannot create or modify parent monthly plan despite grants',async()=>{
 const route=await load('production-plans');globalThis.__monthlyPrivacy.user=monthlyActor('usr-abdoli')
 for(const action of ['create-batch','update','close','correct-batch-month']) assert.equal((await route.POST(new Request('http://test/api',{method:'POST',body:JSON.stringify({action})}))).status,403);
});
test('ordinary progress parent summary denied before query',async()=>{
 const route=await load('production-progress');globalThis.__monthlyPrivacy.user=monthlyActor('usr-ghavamzadeh');globalThis.__monthlyPrivacy.queries=[];
 assert.equal((await route.GET(new Request('http://test/api?summary=plans'))).status,403);assert.equal(globalThis.__monthlyPrivacy.queries.length,0);
});

test('material needs reveals issued orders and stock only without querying monthly parents',async()=>{
 const route=await load('material-needs');globalThis.__monthlyPrivacy.user=monthlyActor('usr-ghavamzadeh');globalThis.__monthlyPrivacy.queries=[];
 globalThis.__monthlyPrivacy.rows=sql=>sql.includes('FROM production_orders')?[{id:'ORDER-issued',productName:'device',bomRevisionId:'R',bomRevisionNo:1,targetCount:40,status:'released'}]:[];
 globalThis.__monthlyPrivacy.first=sql=>sql.includes('FROM production_orders')?{id:'ORDER-issued',productName:'device',bomRevisionId:'R',bomRevisionNo:1,targetCount:40,status:'released'}:sql.includes('FROM bom_revisions')?{revision_no:1}:null;
 const response=await route.GET(new Request('http://test/api'));assert.equal(response.status,200);const body=await response.json();
 assert.deepEqual(body.plans,[]);assert.equal(body.parentPlanVisible,false);assert.equal(body.issuedOrders[0].targetCount,40);
 assert.ok(!globalThis.__monthlyPrivacy.queries.some(sql=>sql.includes('FROM production_plans')));
 delete globalThis.__monthlyPrivacy.rows;
 delete globalThis.__monthlyPrivacy.first;
});
test('both supply GETs fail closed on absent or changing revisions for ordinary and planning roles',async()=>{
 for(const name of ['material-needs','production-supply']){
  const route=await load(name);
  for(const actor of ['usr-ghavamzadeh','usr-abdoli']){
   globalThis.__monthlyPrivacy.user=monthlyActor(actor);
   for(const revisions of [[null],[{supply:1,operation:null}],[{supply:1,operation:1},null],[{supply:1,operation:1},{supply:1,operation:null}],[{supply:1,operation:1},{supply:2,operation:1}],[{supply:1,operation:1},{supply:1,operation:2}]]){
    globalThis.__monthlyPrivacy.revisions=[...revisions];const response=await route.GET(new Request('http://test/api'));assert.equal(response.status,409,`${name} ${actor} ${JSON.stringify(revisions)}`);assert.equal((await response.json()).rows,undefined);
   }
   globalThis.__monthlyPrivacy.revisions=[{supply:1,operation:1},{supply:1,operation:1}];const stable=await route.GET(new Request('http://test/api'));assert.equal(stable.status,200,`${name} ${actor} stable`);
  }
 }
 delete globalThis.__monthlyPrivacy.revisions;
});
test('monthly closing cannot expose saved snapshots to other granted accounts',async()=>{
 const route=await load('monthly-closing');globalThis.__monthlyPrivacy.user=monthlyActor('usr-ghavamzadeh');globalThis.__monthlyPrivacy.queries=[];
 assert.equal((await route.GET(new Request('http://test/api'))).status,403);assert.equal(globalThis.__monthlyPrivacy.queries.length,0);
 assert.equal((await route.POST(new Request('http://test/api',{method:'POST',body:'{}'}))).status,403);
});

test('token API uses account scope even when token itself is valid',async(t)=>{
 const directory=await mkdtemp(join(tmpdir(),'bpa-monthly-api-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const queries=[];
 const runtime={getRuntimeD1:()=>({prepare(sql){const usage=apiTokenUseStub(sql);if(usage){queries.push(sql);return usage;}assert.match(sql,/^\s*SELECT\b/i,'token privacy GET must only read');queries.push(sql);return {bind(){return this;},async first(){return {tokenId:'synthetic-key',userId:globalThis.__monthlyPrivacy.user.id,username:'synthetic',displayName:'Synthetic',roleTitle:'مدیر تولید',scopes:JSON.stringify(['production:read']),expiresAt:'2099-01-01T00:00:00.000Z'};},async all(){return {results:sql.includes('FROM role_permissions')?(globalThis.__monthlyPrivacy.user.id==='usr-abdoli'?[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1,canRecord:0,canEdit:0,canApprove:0}]:[{viewId:'plan',canView:1}]):[]};}};}})};
 const route=loadReadApiForTest({runtime,storage:new FileBucket(directory)});
 const request=()=>new Request('http://test/api/v1/production-plans',{headers:{authorization:'Bearer bpa_live_'+ 'a'.repeat(48)}});
 globalThis.__monthlyPrivacy.user=monthlyActor('usr-ghavamzadeh')
 assert.equal((await route.GET(request())).status,403);
 assert.equal(queries.filter(sql=>/FROM production_plans\b/i.test(sql)).length,0,'denied account cannot query monthly parent rows');
 assert.ok(queries.every(sql=>/^\s*SELECT\b/i.test(sql)),'denied account stays read-only');
 globalThis.__monthlyPrivacy.user=monthlyActor('usr-abdoli');assert.equal((await route.GET(request())).status,200);
});

test('authorized planning account retains active monthly material projection',async()=>{
 const route=await load('material-needs');globalThis.__monthlyPrivacy.user=monthlyActor('usr-abdoli')
 globalThis.__monthlyPrivacy.rows=sql=>sql.includes('FROM production_plans')?[{id:'PLAN-private',planCode:'AP-private',targetCount:900,status:'active'}]:[];
 const body=await (await route.GET(new Request('http://test/api'))).json();assert.equal(body.parentPlanVisible,true);assert.equal(body.plans[0].targetCount,900);assert.deepEqual(body.issuedOrders,[]);delete globalThis.__monthlyPrivacy.rows;
});

test('full backup export/download and restore are account-bound despite backup grants',async()=>{
 const backups=await load('admin/backups'),maintenance=await load('admin/system-maintenance');
 for(const id of ['usr-ghavamzadeh','usr-danesh']){globalThis.__monthlyPrivacy.user=monthlyActor(id);globalThis.__monthlyPrivacy.queries=[];
  assert.equal((await maintenance.GET(new Request('http://test/api?action=backup'))).status,403);
  for(const action of ['stored','export','restore'])assert.equal((await backups.POST(new Request('http://test/api',{method:'POST',body:JSON.stringify({action})}))).status,403);
  assert.equal(globalThis.__monthlyPrivacy.queries.length,0);
 }
});
test('Abdoli read scope does not authorize snapshot close/reopen or backup restore',async()=>{
 globalThis.__monthlyPrivacy.user=monthlyActor('usr-abdoli');const closing=await load('monthly-closing'),backups=await load('admin/backups');
 for(const action of ['close','reopen'])assert.equal((await closing.POST(new Request('http://test/api',{method:'POST',body:JSON.stringify({action})}))).status,403);
 assert.equal((await backups.POST(new Request('http://test/api',{method:'POST',body:'{"action":"restore"}'}))).status,403);
});

test('backup grants retain metadata listing without confidential snapshot payload',async()=>{
 globalThis.__monthlyPrivacy.user=monthlyActor('usr-ghavamzadeh');const backups=await load('admin/backups'),maintenance=await load('admin/system-maintenance');
 for(const response of [await backups.GET(new Request('http://test/api')),await maintenance.GET(new Request('http://test/api'))]){assert.equal(response.status,200);const body=await response.json();assert.equal(body.backup,undefined);}
});

// FIN-07: planning read is not authority to retrieve payroll/family backup rows.
test('FIN-07 every complete backup transport denies the planning reader before database access',async()=>{
 globalThis.__monthlyPrivacy.user=monthlyActor('usr-abdoli')
 const backups=await load('admin/backups'),maintenance=await load('admin/system-maintenance');
 for(const [name,run] of [
 ['legacy backup',()=>maintenance.GET(new Request('http://test/api?action=backup'))],
 ['JSON export',()=>backups.POST(new Request('http://test/api',{method:'POST',body:'{"action":"export"}'}))],
 ['stored JSON',()=>backups.POST(new Request('http://test/api',{method:'POST',body:'{"action":"stored","key":"backups/manual/test.json"}'}))],
 ['encrypted archive',()=>backups.GET(new Request('http://test/api?download=FULL-test'))]]){
 globalThis.__monthlyPrivacy.queries=[];const r=await run();assert.equal(r.status,403,name);assert.equal(globalThis.__monthlyPrivacy.queries.length,0,name);assert.equal((await r.text()).includes('CANARY-'),false);
 }
});
