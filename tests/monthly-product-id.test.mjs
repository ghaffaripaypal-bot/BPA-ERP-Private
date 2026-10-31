import test from 'node:test';import assert from 'node:assert/strict';
import {monthlyFixture,monthlyInput} from './fixtures/monthly-product-api.mjs';
import {parsePlanScope,readPlanKpis} from '../app/lib/report-plan-scope.mjs';
import {scopeIssueLabel} from '../app/lib/report-plan-scope-client.mjs';
const withFixture=fn=>async()=>{const f=monthlyFixture();try{await fn(f);}finally{f.close();}};
for(const status of ['archived','draft'])test(`new monthly plans reject ${status} BOM definitions without a plan or notification write`,withFixture(async f=>{
 f.raw.prepare("UPDATE bom_revisions SET status=? WHERE id='SYN-RA'").run(status);
 const r=await f.post(monthlyInput({bomRevisionId:'SYN-RA',bomRevisionNo:1}));assert.equal(r.status,400);
 assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM production_plans').get().n,0);assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,0);
}));
test('a concurrent retirement blocks a new monthly plan and its handoff atomically',withFixture(async f=>{
 f.setHook(()=>f.raw.exec("UPDATE bom_revisions SET status='archived' WHERE id='SYN-RA'"));
 assert.equal((await f.post(monthlyInput({bomRevisionId:'SYN-RA',bomRevisionNo:1}))).status,409);
 assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM production_plans').get().n,0);assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,0);
}));
for(const batch of [false,true]){
 const input=extra=>batch?monthlyInput({action:'create-batch',lines:[{productId:'SYN-A',targetCount:10,...extra}]}):monthlyInput(extra);
 test(`new ${batch?'batch':'single'} plan persists selected active ID before BOM, KPI same ID, canonical name and one private handoff`,withFixture(async f=>{const r=await f.post(input({}));assert.equal(r.status,201,await r.clone().text());const body=await r.json(),p=batch?body.plans[0]:body.plan;assert.equal(p.productId,'SYN-A');assert.equal(p.productName,'نام مشترک');assert.equal(p.bomRevisionId,'');const k=await(await f.report('&product_id=SYN-A')).json();assert.equal(k.plan_count,1);assert.equal(k.target,10);assert.equal(k.plans[0].id,p.id);assert.equal(k.plans[0].product_id,'SYN-A');assert.equal(k.plans[0].product_resolution,'explicit_plan_product');assert.equal(k.complete,true);assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,1);}));
 for(const [id,message] of [[undefined,/شناسه.*محصول/],['',/شناسه.*محصول/],['missing',/محصول/],['SYN-INACTIVE',/محصول/],[42,/شناسه.*محصول/]])test(`${batch?'batch':'single'} rejects invalid selected product ${id} atomically`,withFixture(async f=>{const p=input({productId:id}),r=await f.post(p);assert.equal(r.status,400,await r.clone().text());assert.match((await r.json()).error,message);assert.equal(f.raw.prepare('SELECT count(*) n FROM production_plans').get().n,0);assert.equal(f.raw.prepare('SELECT count(*) n FROM user_notifications').get().n,0);}));
}
test('actual cookie auth and effective permission reject anonymous, foreign manager and Abdoli before writes',withFixture(async f=>{for(const [session,status] of [['',401],['SYN-other',403],['SYN-abdoli',403]])assert.equal((await f.post(monthlyInput(),session)).status,status);f.raw.exec("UPDATE role_permissions SET can_record=0 WHERE id='SYN-PERM'");assert.equal((await f.post(monthlyInput())).status,403);assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM production_plans').get().n,0);}));
test('single BOM must match selected canonical ID despite identical names',withFixture(async f=>{const r=await f.post(monthlyInput({bomRevisionId:'SYN-RB',bomRevisionNo:1}));assert.equal(r.status,400);assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM production_plans').get().n,0);}));
test('invalid second batch line prevents all writes and active-product race rolls back handoff',withFixture(async f=>{assert.equal((await f.post(monthlyInput({action:'create-batch',lines:[{productId:'SYN-A',targetCount:10},{productId:'missing',targetCount:5}]}))).status,400);f.setHook(()=>f.raw.exec("UPDATE products SET is_active=0 WHERE id='SYN-A'"));assert.equal((await f.post(monthlyInput())).status,409);assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM production_plans').get().n,0);assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,0);}));
test('explicit ID conflict/dangling stays unknown; legacy valid parent keeps authority and legacy unknown never guessed',withFixture(async f=>{
 const add=f.raw.prepare(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES(?,?,'آبان 1405','نام مشترک',10,'2026-10-23','2026-11-21','synthetic','synthetic')`);
 for(const id of ['EXPLICIT','LEGACY','UNKNOWN','DANGLING'])add.run(id,id);
 f.raw.exec("UPDATE production_plans SET product_id='SYN-A',bom_revision_id='SYN-RB' WHERE id='EXPLICIT';UPDATE production_plans SET bom_revision_id='SYN-RA' WHERE id='LEGACY'");
 f.raw.exec("PRAGMA foreign_keys=OFF;UPDATE production_plans SET product_id='missing' WHERE id='DANGLING';PRAGMA foreign_keys=ON");
 f.raw.exec("INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,target_count,work_date,responsible_name,created_by_user_id,created_by_name) VALUES('SYN-O','SYN-O','LEGACY','LEGACY','نام مشترک','SYN-RB',1,10,'2026-10-23','synthetic','synthetic','synthetic')");
 const result=await readPlanKpis(f.db,parsePlanScope(new URLSearchParams('period=1405/08'))),by=Object.fromEntries(result.plans.map(p=>[p.id,p]));assert.equal(by.EXPLICIT.product_id,null);assert.equal(by.EXPLICIT.product_lineage.explicit_product_id,'SYN-A');assert.equal(by.DANGLING.product_id,null);assert.equal(by.UNKNOWN.product_id,null);assert.equal(by.LEGACY.product_id,'SYN-A');assert.equal(by.LEGACY.product_resolution,'plan_bom');assert.equal(result.complete,false);const filtered=await readPlanKpis(f.db,parsePlanScope(new URLSearchParams('period=1405/08&product_id=SYN-A')));assert.equal(filtered.plan_count,1);assert.equal(filtered.cohort_complete,false);
}));
test('update and close keep selected ID and legacy unknown unchanged while retaining actual audit',withFixture(async f=>{const p=await(await f.post(monthlyInput())).json();f.raw.exec("UPDATE production_plans SET product_id=NULL WHERE id='"+p.plan.id+"'");const update=await f.post(monthlyInput({action:'update',planId:p.plan.id,productId:'SYN-B',targetCount:20}));assert.equal(update.status,200,await update.clone().text());assert.equal((await update.json()).plan.productId,null);assert.equal((await f.post({action:'close',planId:p.plan.id,productId:'SYN-B'})).status,200);assert.equal(f.raw.prepare('SELECT product_id FROM production_plans').get().product_id,null);assert.equal(f.raw.prepare('SELECT count(*) n FROM audit_events WHERE entity_id=?').get(p.plan.id).n,2);}));
test('update and close cannot remap a nonnull selected product through a conflicting payload',withFixture(async f=>{
 const created=await f.post(monthlyInput());assert.equal(created.status,201);const {plan}=await created.json();assert.equal(plan.productId,'SYN-A');
 const update=await f.post(monthlyInput({action:'update',planId:plan.id,productId:'SYN-B',targetCount:20}));assert.equal(update.status,200,await update.clone().text());assert.equal((await update.json()).plan.productId,'SYN-A');
 assert.equal(f.raw.prepare('SELECT product_id FROM production_plans WHERE id=?').get(plan.id).product_id,'SYN-A');
 const closed=await f.post({action:'close',planId:plan.id,productId:'SYN-B'});assert.equal(closed.status,200,await closed.clone().text());
 assert.deepEqual({...f.raw.prepare('SELECT product_id,status,target_count FROM production_plans WHERE id=?').get(plan.id)},{product_id:'SYN-A',status:'closed',target_count:20});
 assert.equal(f.raw.prepare('SELECT count(*) n FROM audit_events WHERE entity_id=?').get(plan.id).n,2);
 assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,1,'update/close retain original handoff only');
}));
test('new explicit plan with matching parent but conflicting child is unknown and message never claims legacy authority retained',withFixture(async f=>{
 const r=await f.post(monthlyInput({bomRevisionId:'SYN-RA',bomRevisionNo:1}));assert.equal(r.status,201);const {plan}=await r.json();
 f.raw.prepare(`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,target_count,work_date,responsible_name,created_by_user_id,created_by_name) VALUES('SYN-CONFLICT','SYN-CONFLICT',?,?,'نام مشترک','SYN-RB',1,10,'2026-10-23','synthetic','synthetic','synthetic')`).run(plan.id,plan.planCode);
 const result=await(await f.report('&product_id=SYN-A')).json();assert.equal(result.plan_count,0);assert.equal(result.cohort_complete,false);assert.ok(result.issues.some(i=>i.reason==='conflicting_explicit_plan_order_product_id'));assert.ok(!result.issues.some(i=>i.reason==='conflicting_plan_order_product_id'));
 assert.match(scopeIssueLabel('conflicting_explicit_plan_order_product_id'),/نامشخص/);assert.match(scopeIssueLabel('invalid_explicit_plan_product_id'),/نامعتبر/);
}));
