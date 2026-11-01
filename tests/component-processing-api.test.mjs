import test from 'node:test';import assert from 'node:assert/strict';import ts from 'typescript';import {readFileSync,readdirSync} from 'node:fs';import {DatabaseSync} from 'node:sqlite';
let user=null,allowed=false,sql;const root=new URL('../',import.meta.url),url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const db={prepare(q){let a=[];return{bind(...v){a=v;return this},async first(){return sql.prepare(q).get(...a)||null},async all(){return{results:sql.prepare(q).all(...a)}},async run(){return sql.prepare(q).run(...a)}}},async batch(ss){sql.exec('BEGIN');try{for(const s of ss)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
globalThis.__processingApi={db,get user(){return user},get allowed(){return allowed}};
let s=readFileSync(new URL('app/api/component-processing/route.ts',root),'utf8').replaceAll("'../../../db/runtime-schema'",JSON.stringify(url('export const getRuntimeD1=()=>globalThis.__processingApi.db;'))).replaceAll("'../../../db/auth'",JSON.stringify(url("export const requireSessionUser=async()=>{if(!globalThis.__processingApi.user)throw Error('AUTH_REQUIRED');return globalThis.__processingApi.user;};export const hasRolePermission=async()=>globalThis.__processingApi.allowed;export const isSystemOwner=u=>u.id==='usr-milad-zamani';export const requireRolePermission=async()=>{if(!globalThis.__processingApi.allowed)throw Error('ROLE_PERMISSION_DENIED');};"))).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('app/api/component-processing/route.ts',root)).href));
const api=await import(url(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
test('processing read permissions never grant record permission or widen Arefnia access',async()=>{
 sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 const req=()=>new Request('http://test/api/component-processing'),post=()=>api.POST(new Request(req(),{method:'POST',body:JSON.stringify({})}));
 user=null;assert.equal((await api.GET(req())).status,401);user={id:'usr-arefnia',displayName:'عارف‌نیا'};assert.equal((await api.GET(req())).status,403);
 allowed=true;let r=await api.GET(req());assert.equal(r.status,200);assert.equal((await r.json()).canRecord,false);const before=sql.prepare('SELECT total_changes() n').get().n;
 assert.equal((await post()).status,403);assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
 user={id:'usr-yazdan',displayName:'یزدان'};r=await api.GET(req());assert.equal((await r.json()).canRecord,true);allowed=false;assert.equal((await post()).status,403);
});
