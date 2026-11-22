import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const backup=await import('../app/lib/purchase-stage-backup.mjs').catch(()=>({}));
const tables=['purchase_requests','purchase_request_history','purchase_stage_reminder_claims','purchase_stage_reminder_events'];
const key='purchase-stage:P-1:H-1:buyer:1:usr-saghian',stamp='2026-10-20T06:00:00.000Z';
const claim={dedupe_key:key,request_id:'P-1',episode_id:'H-1',stage:'buyer',recipient_user_id:'usr-saghian',cycle:1,attempted_at:stamp};
const attempted={id:key+':attempted',claim_key:key,request_id:'P-1',status:'attempted',reason:'',created_at:stamp};
const accepted={...attempted,id:key+':accepted',status:'accepted'};
function snapshot(claims=[],events=[]){return {tables:[...tables],data:{purchase_requests:[{id:'P-1',request_no:'DRK-1'}],purchase_request_history:[{id:'H-1',purchase_request_id:'P-1',request_no:'DRK-1',action:'approve',created_by_user_id:'usr-milad-zamani',before_data:'{"status":"pending"}',after_data:'{"status":"approved"}'}],purchase_stage_reminder_claims:claims,purchase_stage_reminder_events:events}};}

test('old target cannot delete current consumed SMS claim or its accepted evidence',()=>{
 assert.equal(typeof backup.mergePurchaseStageReminderSnapshot,'function');
 const target=snapshot(),current=snapshot([claim],[attempted,accepted]),before=JSON.stringify({target,current});
 const merged=backup.mergePurchaseStageReminderSnapshot(target,current,tables);
 assert.deepEqual(merged.data.purchase_stage_reminder_claims,[claim]);assert.deepEqual(merged.data.purchase_stage_reminder_events,[attempted,accepted]);assert.equal(JSON.stringify({target,current}),before);
});

test('genuine pre108 snapshot gains both empty ledgers then preserves current highwater',()=>{
 const old=snapshot();old.tables=old.tables.slice(0,2);delete old.data.purchase_stage_reminder_claims;delete old.data.purchase_stage_reminder_events;
 const merged=backup.mergePurchaseStageReminderSnapshot(old,snapshot([claim],[attempted]),tables);
 assert.deepEqual([...merged.tables].sort(),[...tables].sort());assert.deepEqual(merged.data.purchase_stage_reminder_claims,[claim]);
 const half=snapshot();delete half.data.purchase_stage_reminder_events;assert.throws(()=>backup.mergePurchaseStageReminderSnapshot(half,snapshot(),tables),/یادآور|reminder/i);
});

test('same-key conflicting target claim or event fails before any SQL work',()=>{
 const current=snapshot([claim],[attempted,accepted]);
 for(const target of [snapshot([{...claim,cycle:2}],[attempted]),snapshot([claim],[{...attempted,reason:'changed'}])])assert.throws(()=>backup.mergePurchaseStageReminderSnapshot(target,current,tables),/یادآور|reminder/i);
});

test('claim union accepts target additions and identical evidence independent of object field order',()=>{
 const second={...claim,dedupe_key:key.replace(':1:',':2:'),cycle:2},secondAttempt={...attempted,id:second.dedupe_key+':attempted',claim_key:second.dedupe_key};
 const current=snapshot([claim],[attempted]),target=snapshot([Object.fromEntries(Object.entries(claim).reverse()),second],[attempted,secondAttempt]);
 const merged=backup.mergePurchaseStageReminderSnapshot(target,current,tables);assert.equal(merged.data.purchase_stage_reminder_claims.length,2);assert.equal(merged.data.purchase_stage_reminder_events.length,2);
});

test('foreign request or episode links and an outcome without attempted evidence are refused',()=>{
 const current=snapshot([claim],[attempted,accepted]);
 for(const mutate of [s=>s.data.purchase_requests.splice(0),s=>s.data.purchase_request_history.splice(0),s=>s.data.purchase_request_history[0].purchase_request_id='foreign',s=>{s.data.purchase_stage_reminder_claims[0]={...claim,episode_id:'foreign'};},s=>s.data.purchase_stage_reminder_events.splice(0,1)]){
  const target=structuredClone(current);mutate(target);assert.throws(()=>backup.mergePurchaseStageReminderSnapshot(target,snapshot(),tables),/یادآور|reminder/i);
 }
});

test('finance-only recovery has no stage effects and partial stage selections fail closed',()=>{
 const target={tables:['finance_transactions'],data:{finance_transactions:[]}},current={tables:['finance_transactions'],data:{finance_transactions:[]}};
 assert.equal(backup.mergePurchaseStageReminderSnapshot(target,current,['finance_transactions']),target);
 assert.throws(()=>backup.mergePurchaseStageReminderSnapshot(snapshot(),snapshot(),tables.slice(0,3)),/یادآور|reminder/i);
});

test('merged ledger plan uses additions only; immutable current claim blocks duplicate send claim after restore',t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec('PRAGMA foreign_keys=OFF; CREATE TABLE purchase_requests(id TEXT PRIMARY KEY); CREATE TABLE purchase_request_history(id TEXT PRIMARY KEY); CREATE TABLE factory_users(id TEXT PRIMARY KEY)');
 sql.exec(readFileSync(new URL('../drizzle/0108_purchase_stage_reminders.sql',import.meta.url),'utf8'));
 const insert=(table,row)=>sql.prepare(`INSERT OR IGNORE INTO ${table}(${Object.keys(row).join(',')}) VALUES(${Object.keys(row).map(()=>'?').join(',')})`).run(...Object.values(row));
 insert('purchase_stage_reminder_claims',claim);insert('purchase_stage_reminder_events',attempted);insert('purchase_stage_reminder_events',accepted);
 const merged=backup.mergePurchaseStageReminderSnapshot(snapshot(),snapshot([claim],[attempted,accepted]),tables);
 for(const table of tables.slice(2))for(const row of merged.data[table])insert(table,row);
 assert.equal(Number(insert('purchase_stage_reminder_claims',claim).changes),0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM purchase_stage_reminder_claims').get().n,1);
 assert.throws(()=>sql.exec('DELETE FROM purchase_stage_reminder_claims'),/immutable/);
});

function delegatedSnapshot(actor='delegate'){
 const target=snapshot([claim],[attempted,accepted]),request=target.data.purchase_requests[0],history=target.data.purchase_request_history[0];
 const at='2026-10-15 06:00:00';
 Object.assign(request,{status:'purchasing',approved_by_user_id:actor,approved_at:at});
 Object.assign(history,{created_by_user_id:actor,created_at:at,after_data:JSON.stringify({status:'approved',decisionAuthorized:true})});
 target.tables.push('operation_requests');target.data.operation_requests=[];
 return target;
}
test('backup keeps alternate approved episodes and preserves consumed claims on repeated import',()=>{
 const target=delegatedSnapshot(),current=structuredClone(target);
 const merge=(a,b)=>backup.mergePurchaseStageReminderSnapshot(a,b,tables);
 assert.deepEqual(merge(merge(target,current),current),target);
 const history=target.data.purchase_request_history[0];
 history.after_data='{"status":"approved"}';
 const receipt={scope:'purchase:approve',entity_id:'P-1',user_id:'delegate',created_at:history.created_at};
 target.data.operation_requests.push(receipt);
 assert.deepEqual(merge(target,target),target);
 for(const change of [{scope:'purchase:reject'},{entity_id:'other'},{user_id:'other'},{created_at:'2026-10-16 06:00:00'}]){
  const bad=structuredClone(target);Object.assign(bad.data.operation_requests[0],change);assert.throws(()=>merge(bad,current),/یادآور/);
 }
 for(const change of [{approved_by_user_id:'other'},{approved_at:'2026-10-16 06:00:00'}]){
  const bad=structuredClone(current);Object.assign(bad.data.purchase_requests[0],change);assert.throws(()=>merge(bad,current),/یادآور/);
 }
 const invalidDate=structuredClone(current);invalidDate.data.purchase_requests[0].approved_at=invalidDate.data.purchase_request_history[0].created_at='2026-02-30 06:00:00';
 assert.throws(()=>merge(invalidDate,current),/یادآور/);
 const bad=structuredClone(current);bad.data.purchase_request_history[0].after_data='{"status":"rejected","decisionAuthorized":true}';assert.throws(()=>merge(bad,current),/یادآور/);
});

test('historical superseded approval needs the next linked audit and never trusts submitted user roles',async()=>{
 const target=delegatedSnapshot(),current=structuredClone(target),history=target.data.purchase_request_history[0],request=target.data.purchase_requests[0];
 const later='2026-10-18 09:00:00';
 Object.assign(request,{approved_by_user_id:'successor',approved_at:later});
 target.data.purchase_request_history.push({id:'next',purchase_request_id:request.id,request_no:request.request_no,action:'reject',created_at:later,before_data:JSON.stringify({id:request.id,requestNo:request.request_no,status:'approved',approvedByUserId:history.created_by_user_id,approvedAt:history.created_at})});
 assert.deepEqual(backup.mergePurchaseStageReminderSnapshot(target,current,tables),target);
 target.data.purchase_request_history[1].purchase_request_id='foreign';
 assert.throws(()=>backup.mergePurchaseStageReminderSnapshot(target,current,tables),/یادآور/);
 const forged=delegatedSnapshot();forged.data.purchase_request_history[0].created_by_user_id='usr-milad-zamani';
 assert.throws(()=>backup.mergePurchaseStageReminderSnapshot(forged,current,tables),/یادآور/);

 const legacy=delegatedSnapshot();legacy.data.purchase_request_history[0].after_data='{"status":"approved"}';
 legacy.data.factory_users=[{id:'delegate',role_title:'مدیر کارخانه'}];
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec("CREATE TABLE factory_users(id,role_title);CREATE TABLE role_permissions(role_title,view_id,can_view,can_approve);CREATE TABLE user_permission_overrides(user_id,view_id,can_view,can_approve);INSERT INTO factory_users VALUES('delegate','fixture')");
  const db={prepare:q=>({bind:(...args)=>({all:async()=>({results:sql.prepare(q).all(...args)})})})};
  const plan=()=>backup.preparePurchaseStageReminderSnapshot(db,legacy,current,tables);
  await assert.rejects(plan(),/یادآور/);
  sql.exec("INSERT INTO user_permission_overrides VALUES('delegate','purchase:decision',1,0)");
  assert.deepEqual(await plan(),legacy);
 }finally{sql.close();}
});
