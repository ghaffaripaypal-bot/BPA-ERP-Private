import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import ts from 'typescript';
import {setup} from './helpers/production-supply-db.mjs';
import {supplyModuleSources,UNKNOWN_SUPPLY_MODULE} from '../app/lib/purchase-shortage-modules.mjs';
import {summarizeSupply} from '../app/lib/production-supply-summary.mjs';
const mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
test('read-only material-needs API provides issued BOM sources while shared-stock shortage remains canonical',async()=>{
 const {sql,db}=setup();
 try{
  globalThis.__moduleSourceDb=db;
  const url=new URL('../app/api/material-needs/route.ts',import.meta.url);let source=readFileSync(url,'utf8');
  source=source.replace("'../../../db/purchase-access'",JSON.stringify(mod('export const purchaseReadScope=async()=>({sql:"0",args:[]});')))
   .replace('"../../../db/runtime-schema"',JSON.stringify(mod('export const getRuntimeD1=()=>globalThis.__moduleSourceDb;')))
   .replace('"../../../db/auth"',JSON.stringify(mod('export const requireSessionUser=async()=>({id:"manager",roleTitle:"مدیر"});export const requireRolePermission=async()=>{};export const isProductionManager=()=>true;export const isProductionPlanner=()=>true;export const hasRolePermission=async()=>true;')))
   .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,path)=>JSON.stringify(new URL(path,url).href));
  const api=await import(mod(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
  const before=sql.prepare('SELECT total_changes() n').get().n,response=await api.GET(new Request('http://test/api/material-needs'));
  assert.equal(response.status,200,await response.clone().text());const data=await response.json();
  const [row]=summarizeSupply(data.supplyOrders),sources=supplyModuleSources(data.supplyOrders,data.lines).get('C|عدد');
  assert.equal(row.shortage,30);assert.equal(row.required,130);assert.equal(row.purchaseUncoveredQuantity,30);
  assert.deepEqual(sources.map(s=>[s.orderCode,s.bomRevisionId,s.lineIds,s.section]),[['DT1','R1',['L1'],UNKNOWN_SUPPLY_MODULE],['DT2','R1',['L1'],UNKNOWN_SUPPLY_MODULE]]);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);assert.equal(response.headers.get('cache-control'),'private, no-store');
 }finally{sql.close();delete globalThis.__moduleSourceDb;}
});
