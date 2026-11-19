import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url),url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let sql,user,allowed,beforeBatch;
const db={prepare(q){let args=[];return{q,bind(...a){args=a;return this},async all(){return{results:sql.prepare(q).all(...args)}},async first(){return sql.prepare(q).get(...args)||null},async run(){return{meta:{changes:sql.prepare(q).run(...args).changes}}}}},async batch(st){if(st.some(s=>s.q.includes('INSERT INTO production_plans'))&&beforeBatch){const hook=beforeBatch;beforeBatch=null;hook()}sql.exec('BEGIN');try{const r=[];for(const s of st)r.push(await s.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
globalThis.__monthlyNotice={db,user:()=>user,permission:()=>{if(!allowed)throw Error('ROLE_PERMISSION_DENIED')}};
let source=readFileSync(new URL('app/api/production-plans/route.ts',root),'utf8');
source=source.replace(/["'](?:\.\.\/)+db(?:\/runtime-schema)?["']/g,JSON.stringify(url('export {runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';export const getD1=()=>globalThis.__monthlyNotice.db;export const getRuntimeD1=getD1;'))).replace(/["'](?:\.\.\/)+db\/auth["']/g,JSON.stringify(url('export const requireSessionUser=async()=>globalThis.__monthlyNotice.user();export const requireRolePermission=async()=>globalThis.__monthlyNotice.permission();export const isProductionPlanner=()=>true;export const canViewProductionData=()=>true;'))).replace(/["'](?:\.\.\/)+db\/audit["']/g,JSON.stringify(url('export const writeAudit=async()=>{};'))).replace(/["']((?:\.\.\/)+lib\/[^"']+\.mjs)["']/g,(_,r)=>JSON.stringify(new URL(r,new URL('app/api/production-plans/route.ts',root)).href));
const route=await import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
function setup(){sql?.close();sql=new DatabaseSync(':memory:');for(const file of readdirSync(new URL('drizzle/',root)).filter(file=>/^\d{4}_.+\.sql$/.test(file)).sort())sql.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
sql.exec("INSERT INTO products(id,code,name,is_active) VALUES('SYN-A','SYN-A','الف',1),('SYN-B','SYN-B','ب',1);INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title,pin_hash,is_active) VALUES('usr-abdoli','synthetic.abdoli','آزمون عبدلی','برنامه‌ریز','fixture',1),('other-planner','synthetic.planner','آزمون','برنامه‌ریز','fixture',1)");user={id:'usr-milad-zamani',displayName:'میلاد زمانی',roleTitle:'مدیر',accessResolved:true,permissions:[{viewId:'plan',canView:1,canRecord:1,canEdit:1,canApprove:1},{viewId:'plan:monthly',canView:1,canRecord:1,canEdit:1,canApprove:1}]};allowed=true;beforeBatch=null;}
const payload=()=>({action:'create',planMonth:'مهر 1405',startDate:'2026-09-23',dueDate:'2026-10-22',productId:'SYN-A',productName:'محصول',targetCount:100,recipientUserId:'other-planner'});
const post=p=>route.POST(new Request('http://test/api',{method:'POST',body:JSON.stringify(p)}));
const count=table=>sql.prepare('SELECT COUNT(*) n FROM '+table).get().n;
for(const batch of [false,true])test(`creates one private actionable notification for ${batch?'batch':'single'} plan`,async()=>{setup();const p=payload();if(batch){p.action='create-batch';p.lines=[{productId:'SYN-A',productName:'الف',targetCount:10},{productId:'SYN-B',productName:'ب',targetCount:20}]};const r=await post(p);assert.equal(r.status,201);const body=await r.json(),id=batch?body.plans[0].id:body.plan.id;assert.equal(count('production_plans'),batch?2:1);assert.equal(count('user_notifications'),1);const n=sql.prepare('SELECT * FROM user_notifications').get();assert.equal(n.user_id,'usr-abdoli');assert.equal(n.target_view,'plan');assert.equal(n.dedupe_key,`monthly-plan:${id}:usr-abdoli`);assert.match(n.title,/برنامه/);assert.match(n.detail,/BOM/);assert.match(n.detail,/دستور/);assert.equal(n.is_read,0)});
for(const state of ['missing','inactive','race'])test(`fails clearly and inserts no plans when Abdoli is ${state}`,async()=>{setup();if(state==='missing')sql.exec("DELETE FROM factory_users WHERE id='usr-abdoli'");if(state==='inactive')sql.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-abdoli'");if(state==='race')beforeBatch=()=>sql.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-abdoli'");const r=await post({...payload(),action:'create-batch',lines:[{productId:'SYN-A',productName:'الف',targetCount:10},{productId:'SYN-B',productName:'ب',targetCount:20}]});assert.equal(r.status,409);assert.match((await r.json()).error,/عبدلی/);assert.equal(count('production_plans'),0);assert.equal(count('user_notifications'),0)});
test('notification insertion failure rolls back all plan rows',async()=>{setup();sql.exec(`CREATE TRIGGER deny_notification BEFORE INSERT ON user_notifications BEGIN SELECT RAISE(ABORT,'notification storage unavailable');END;`);const r=await post({...payload(),action:'create-batch',lines:[{productId:'SYN-A',productName:'الف',targetCount:10},{productId:'SYN-B',productName:'ب',targetCount:20}]});assert.equal(r.status,500);assert.equal(count('production_plans'),0);assert.equal(count('user_notifications'),0)});
test('fixed account and role permissions are preserved before writes',async()=>{
 setup();
 const schema=()=>sql.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all();
 const rows=()=>({plans:sql.prepare('SELECT * FROM production_plans ORDER BY id').all(),notifications:sql.prepare('SELECT * FROM user_notifications ORDER BY id').all()});
 const beforeSchema=schema(),beforeRows=rows();
 const viewOnly=[{viewId:'plan',canView:1,canRecord:0,canEdit:0,canApprove:0},{viewId:'plan:monthly',canView:1,canRecord:0,canEdit:0,canApprove:0}];
 for(const id of ['usr-abdoli','other-planner']){user={...user,id,permissions:viewOnly};assert.equal((await post(payload())).status,403)}
 user={...user,id:'usr-milad-zamani',permissions:[{viewId:'plan',canView:1,canRecord:1,canEdit:1,canApprove:1},{viewId:'plan:monthly',canView:1,canRecord:1,canEdit:1,canApprove:1}]};allowed=false;assert.equal((await post(payload())).status,403);
 assert.deepEqual(schema(),beforeSchema,'denied requests must not change the migrated fixture schema');
 assert.deepEqual(rows(),beforeRows,'denied requests must not change plan or notification rows');
 assert.equal(count('production_plans'),0);assert.equal(count('user_notifications'),0);
});

test('changing a delivery deadline invalidates existing shared supply snapshots',async()=>{
 setup();
 const create=await post(payload());assert.equal(create.status,201,await create.clone().text());
 const {plan}=await create.json();
 const revision=()=>sql.prepare('SELECT revision FROM production_supply_revision WHERE id=1').get().revision;
 const before=revision();
 const response=await post({...payload(),action:'update',planId:plan.id,dueDate:'2026-10-21'});
 assert.equal(response.status,200,await response.clone().text());
 assert.equal(revision(),before+1);
});
