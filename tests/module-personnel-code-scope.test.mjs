import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
const esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
const built=await esbuild.build({stdin:{contents:"export {GET} from './app/api/module-records/route.ts';",resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm',logLevel:'silent',plugins:[{name:'module-scope-test',setup(b){
 b.onResolve({filter:/runtime-schema$/},()=>({path:'runtime',namespace:'scope-test'}));
 b.onResolve({filter:/^(?:\.\.\/)+db$/},()=>({path:'runtime',namespace:'scope-test'}));
 b.onResolve({filter:/^(?:\.\.\/)+db\/auth$/},()=>({path:'auth',namespace:'scope-test'}));
 b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'scope-test'}));
 b.onLoad({filter:/.*/,namespace:'scope-test'},a=>({contents:a.path==='auth'?`export const requireSessionUser=async()=>globalThis.__moduleScope.user;export const requireRolePermission=async()=>{if(!globalThis.__moduleScope.module)throw Error('ROLE_PERMISSION_DENIED')};export const hasRolePermission=async()=>globalThis.__moduleScope.reports;export const isProductionManager=()=>false;`:a.path==='env'?'export const env={};':'export const getD1=()=>globalThis.__moduleScope.db;export const getRuntimeD1=getD1;export const RUNTIME_SCHEMA_MISSING="RUNTIME_SCHEMA_MISSING";export const runtimeSchemaErrorMessage=(error,fallback)=>error.message||fallback;'}));
}}]});
const api=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
test('module-only viewers receive neither personnel-number lookup nor enriched fields',async()=>{
 const statements=[];const db={prepare(sql){statements.push(sql);return{bind(){return this},async all(){if(/FROM module_records\s/i.test(sql))return{results:[{id:'R1',operatorUserId:'P1',operatorName:'Synthetic',createdAt:'2026-01-01'}]};if(/FROM module_record_helpers\s/i.test(sql))return{results:[{recordId:'R1',personnelId:'P2',name:'Helper'}]};if(/FROM personnel\s/i.test(sql))return{results:[{id:'P1',personnelNo:'0012'},{id:'P2',personnelNo:'0023'}]};return{results:[]}},async first(){return /COUNT|SUM/i.test(sql)?{n:0}:null},async run(){throw Error('write forbidden')}}}};
 globalThis.__moduleScope={db,user:{id:'TEST'},module:true,reports:false};
 const get=async suffix=>{statements.length=0;const response=await api.GET(new Request('http://local/api/module-records'+suffix));assert.equal(response.status,200,await response.clone().text());return{body:await response.json(),queries:[...statements]}};
 for(const [suffix,canReports] of [['',true],['?report=1',false]]){globalThis.__moduleScope.reports=canReports;const {body,queries}=await get(suffix);assert.ok(!queries.some(q=>/FROM personnel\s/i.test(q)));assert.ok(!('operatorPersonnelNumber' in body.records[0]));assert.ok(!('verifiedPersonnelNumber' in body.records[0].helpers[0]));}
 globalThis.__moduleScope.reports=true;const {body,queries}=await get('?report=1');const lookup=queries.find(q=>/FROM personnel\s/i.test(q));assert.match(lookup,/SELECT id, personnel_no AS personnelNo FROM personnel/i);assert.doesNotMatch(lookup,/salary|iban|birth|mobile/i);assert.equal(body.records[0].operatorPersonnelNumber,'0012');assert.equal(body.records[0].helpers[0].verifiedPersonnelNumber,'0023');
 globalThis.__moduleScope.module=false;assert.equal((await api.GET(new Request('http://local/api/module-records?report=1'))).status,403);
});
