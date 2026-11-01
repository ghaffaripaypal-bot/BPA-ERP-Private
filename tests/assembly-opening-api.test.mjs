import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const root=new URL('../',import.meta.url),moduleUrl=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let sql,user,allowed;
const db={prepare(q){let args=[];return{bind(...v){args=v;return this},async first(){return sql.prepare(q).get(...args)||null},async all(){return{results:sql.prepare(q).all(...args)}},async run(){return sql.prepare(q).run(...args)}}},async batch(ss){sql.exec('BEGIN');try{for(const s of ss)await s.run();sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e}}};
globalThis.__assemblyApi={db,get user(){return user},get allowed(){return allowed}};
let source=readFileSync(new URL('app/api/assembly-opening/route.ts',root),'utf8');
source=source.replaceAll("'../../../db/runtime-schema'",JSON.stringify(moduleUrl('export const getRuntimeD1=()=>globalThis.__assemblyApi.db'))).replaceAll("'../../../db/auth'",JSON.stringify(moduleUrl("export const requireSessionUser=async()=>{if(!globalThis.__assemblyApi.user)throw Error('AUTH_REQUIRED');return globalThis.__assemblyApi.user;};export const isSystemOwner=u=>u.id==='usr-milad-zamani';export const hasRolePermission=async()=>globalThis.__assemblyApi.allowed;"))).replace("'../../lib/assembly-opening-ledger.mjs'",JSON.stringify(new URL('app/lib/assembly-opening-ledger.mjs',root).href));
const api=await import(moduleUrl(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
function setup(){sql?.close();sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('drizzle/0088_assembly_opening.sql',root),'utf8'));user={id:'reader',displayName:'reader'};allowed=false;}
const req=()=>new Request('http://test/api/assembly-opening');
const post=input=>api.POST(new Request(req(),{method:'POST',body:JSON.stringify(input)}));
test('unauthenticated and denied readers cannot inspect baseline; module view alone cannot alter it',async()=>{
 setup();assert.equal((await api.GET(req())).status,403);assert.equal((await post({action:'count'})).status,403);
 allowed=true;assert.equal((await api.GET(req())).status,200);assert.equal((await(await api.GET(req())).json()).canCount,false);
 assert.equal((await post({action:'import',manifest:{}})).status,403);user=null;assert.equal((await api.GET(req())).status,401);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_opening_batches').get().n,0);
});
test('owner invalid JSON/action fails and successful reads write zero rows',async()=>{
 setup();user={id:'usr-milad-zamani',displayName:'مدیر'};assert.equal((await post({action:'unknown'})).status,400);
 assert.equal((await api.POST(new Request(req(),{method:'POST',body:'broken'}))).status,400);
 const before=sql.prepare('SELECT total_changes() n').get().n;const r=await api.GET(req());assert.equal(r.status,200);assert.equal((await r.json()).operationallyLinked,false);assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
});
