import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {setup} from './helpers/production-supply-db.mjs';

const asModule=value=>'data:text/javascript;base64,'+Buffer.from(value).toString('base64');
const route=new URL('../app/api/catalog/route.ts',import.meta.url);
const state={
 db:null,
 signedIn:true,
 canViewBom:true,
 calls:[],
};
globalThis.__bomWeightReferenceFixture=state;
const deps={
 '../../../db':'export const getD1=()=>globalThis.__bomWeightReferenceFixture.db',
 '../../../db/runtime-schema':'export const getRuntimeD1=()=>globalThis.__bomWeightReferenceFixture.db',
 '../../../db/audit':'export const writeAudit=()=>{throw Error("UNEXPECTED_WRITE")}',
 '../../../db/auth':`const s=globalThis.__bomWeightReferenceFixture;
  export const isProductionPlanner=()=>false,hasRolePermission=async()=>s.canViewBom;
  export async function requireSessionUser(){if(!s.signedIn)throw Error('AUTH_REQUIRED');return {id:'fixture-user'};}
  export async function requireRolePermission(_user,view,action){s.calls.push([view,action]);if(!s.canViewBom)throw Error('ROLE_PERMISSION_DENIED');}`,
};
const source=readFileSync(route,'utf8').replace(/(["'])([^"'\n]+)\1/g,(match,_quote,dependency)=>{
 if(deps[dependency])return JSON.stringify(asModule(deps[dependency]));
 if(dependency.startsWith('../../lib/')&&dependency.endsWith('.mjs'))return JSON.stringify(new URL(dependency,route).href);
 return match;
});
const {GET}=await import(asModule(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const get=(suffix='?injectionReferenceCatalogId=C')=>GET(new Request('https://fixture.invalid/api/catalog'+suffix));

test('BOM lookup returns only exact workbook evidence and does not edit a frozen BOM',async()=>{
 const {sql,db}=setup({itemCode:'ET014'});
 state.db=db;
 try{
  sql.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('MD','mold','TM01','آپرکپ')");
  const fingerprint=sql.prepare('SELECT total_changes() AS n, (SELECT group_concat(quantity) FROM bom_lines) AS bom');
  const before=fingerprint.get();
  const ok=await get();
  assert.equal(ok.status,200);
  assert.equal(ok.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(state.calls,[['bom','view']]);
  const {references}=await ok.json();
  assert.deepEqual(references.map(({partCode,moldCode,gramsPerPiece,sourceRow})=>({partCode,moldCode,gramsPerPiece,sourceRow})),[{partCode:'ET014',moldCode:'TM01',gramsPerPiece:5.19,sourceRow:4}]);
  assert.deepEqual(fingerprint.get(),before);
  assert.deepEqual(await (await get('?injectionReferenceCatalogId=ET014')).json(),{references:[]});
  assert.equal((await get('?injectionReferenceCatalogId=C&injectionReferenceCatalogId=C')).status,400);
  state.canViewBom=false;
  assert.equal((await get()).status,403);
  state.canViewBom=true;
  state.signedIn=false;
  assert.equal((await get()).status,401);
  state.signedIn=true;
  sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('DUP','et014','کد مبهم','عدد')");
  assert.deepEqual(await (await get()).json(),{references:[]});
  sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='DUP'; UPDATE master_definitions SET is_active=0 WHERE id='MD'");
  assert.deepEqual(await (await get()).json(),{references:[]});
 }finally{sql.close();}
});
