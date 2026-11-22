import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

const root=new URL('../',import.meta.url);
const url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let sql;
const adapter={
 prepare(q){let a=[];return{bind(...v){a=v;return this;},async first(){return sql.prepare(q).get(...a)||null;},async all(){return{results:sql.prepare(q).all(...a)};},async run(){return sql.prepare(q).run(...a);}};},
 async batch(ss){sql.exec('BEGIN');try{for(const s of ss)await s.run();sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}}
};
globalThis.__masterDefTest={adapter,user:{id:'usr-milad-zamani',displayName:'میلاد',roleTitle:'مدیر'}};
const source=readFileSync(new URL('app/api/master-definitions/route.ts',root),'utf8')
 .replaceAll('"../../../db"',JSON.stringify(url('export const getD1=()=>globalThis.__masterDefTest.adapter;')))
 .replaceAll('"../../../db/audit"',JSON.stringify(url('export const writeAudit=async()=>{};')))
 .replaceAll('"../../../db/auth"',JSON.stringify(url("export const requireSessionUser=async()=>globalThis.__masterDefTest.user;export const hasRolePermission=async()=>true;")))
 .replaceAll('"../../data/factory-source-data"',JSON.stringify(url('export const authoritativeInjectionMolds=[];')));
const api=await import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const req=()=>new Request('http://test.invalid/api/master-definitions');

function seedDb(){
 sql=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
}

test('deleted unused default master definitions stay removed on the next response',async()=>{
 seedDb();
 const first=await api.GET(req());
 assert.equal(first.status,200);
 const before=await first.json();
 assert.equal(before.definitions.some(row=>row.id==='MASTER-unit-PCS'),true);
 const deleted=await api.POST(new Request(req(),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'delete',id:'MASTER-unit-PCS'})}));
 assert.equal(deleted.status,200,await deleted.clone().text());
 const afterDelete=await deleted.json();
 assert.equal(afterDelete.definitions.some(row=>row.id==='MASTER-unit-PCS'),false);
 const again=await api.GET(req());
 assert.equal(again.status,200);
 const listed=await again.json();
 assert.equal(listed.definitions.some(row=>row.id==='MASTER-unit-PCS'),false);
 assert.equal(sql.prepare("SELECT id FROM master_definition_removed_seeds WHERE id='MASTER-unit-PCS'").get()?.id,'MASTER-unit-PCS');
});

test('the active injection color list includes grey masterbatch once and keeps it archived after an operator disables it',async()=>{
 seedDb();
 try{
  const activeGrey=async()=>((await (await api.GET(req())).json()).definitions).filter(row=>row.category==='color'&&row.name==='مستربچ طوسی'&&row.isActive);
  const first=await activeGrey();
  assert.equal(first.length,1);
  assert.deepEqual(await activeGrey(),first);
  const response=await api.POST(new Request(req(),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'set-active',id:first[0].id,isActive:false})}));
  assert.equal(response.status,200);
  assert.deepEqual(await activeGrey(),[]);
 }finally{sql.close();}
});

test('PPA2 is a distinct active material definition without creating an inventory item or stock movement',async()=>{
 seedDb();
 try{
  const stock=()=>['inventory_catalog','inventory_items','inventory_movements'].map(table=>sql.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);
  const before=stock();
  for(let i=0;i<2;i++){
   const response=await api.GET(req());assert.equal(response.status,200);
   const materials=(await response.json()).definitions.filter(row=>row.category==='material'&&row.isActive);
   assert.equal(materials.filter(row=>row.name==='PPA2'&&row.code==='PPA2').length,1);
   assert.ok(materials.some(row=>row.name==='PPA HTN51'));
  }
  assert.deepEqual(stock(),before);
 }finally{sql.close();}
});
