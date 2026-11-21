import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {spawnSync} from 'node:child_process';
import {routePushNotice} from '../db/push-routing.mjs';

const reminders=await import('../db/purchase-stage-reminders.mjs').catch(()=>({}));
test('stage clock counts complete Tehran working days and refuses unknown calendar years',()=>{
 assert.equal(typeof reminders.purchaseStageClock,'function');
 const clock=reminders.purchaseStageClock;
 assert.deepEqual(clock('2026-10-17 06:00:00',new Date('2026-10-20T05:59:59Z')),{known:true,days:2});
 assert.deepEqual(clock('2026-10-17 06:00:00',new Date('2026-10-20T06:00:00Z')),{known:true,days:3});
 assert.deepEqual(clock('2026-10-21 06:00:00',new Date('2026-10-24T06:00:00Z')),{known:true,days:1});
 assert.equal(clock('2027-03-19 06:00:00',new Date('2027-03-24T06:00:00Z')).known,false);
 assert.equal(clock('2026-02-30 06:00:00',new Date('2026-10-20T06:00:00Z')).known,false);
});

const ids={buyer:'usr-saghian',manager:'usr-milad-zamani',delivery:'usr-ghavamzadeh'};
function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 for(const name of readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>/^\d{4}_.+\.sql$/.test(n)).sort())sql.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));

 for(const id of [...Object.values(ids),'wrong-person'])sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile) VALUES(?,?,?,?,?)').run(id,id,id,'مدیر','09120000000');
 let beforeBatch=null,beforeSend=null;const denied=new Set(),sent=[];
 const db={prepare(q){let args=[];return {bind(...v){args=v;return this;},async first(){return sql.prepare(q).get(...args)||null;},async all(){return {results:sql.prepare(q).all(...args)};},execute(){return {meta:{changes:Number(sql.prepare(q).run(...args).changes)}};},async run(){return this.execute();}};},async batch(statements){if(beforeBatch){const h=beforeBatch;beforeBatch=null;h();}sql.exec('BEGIN');try{const r=statements.map(s=>s.execute());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const resolver=async id=>denied.has(id)?null:{user:{id,mobile:'09120000000'},scope:{sql:'1',args:[]},guard:{sql:"EXISTS(SELECT 1 FROM factory_users WHERE id=? AND is_active=1)",args:[id]}};
 const sendSms=async(user,message,event)=>{if(beforeSend)await beforeSend();sent.push({user,message,event});return {sent:true};};
 const purchase=(status='approved',stamp='2026-10-17 06:00:00')=>{sql.prepare(`INSERT INTO purchase_requests(id,request_no,status,subject,requested_by_user_id,requested_by_name,items,approved_at,approved_by_user_id,purchased_at,buyer_user_id,receipt_tracking_version) VALUES('P-1','DRK-1',?,'قطعه','other','همکار',?,?,'usr-milad-zamani',?,'usr-saghian',1)`).run(status,JSON.stringify([{lineId:'L-1',itemName:'قطعه',unit:'عدد',quantity:10,warehouseId:'WH-1'}]),stamp,['purchased','partially_received'].includes(status)?stamp:'');history('approval','approve','pending','approved',stamp,ids.manager);if(['purchased','partially_received'].includes(status))history('purchased','mark-purchased','purchasing','purchased',stamp,ids.buyer);};
 function history(id,action,before,after,stamp,actor){sql.prepare("INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,before_data,after_data,created_at,created_by_user_id,created_by_name) VALUES(?,'P-1','DRK-1',?,?,?,?,?,?)").run(id,action,JSON.stringify({status:before}),JSON.stringify({status:after}),stamp,actor,actor);}
 const run=(date='2026-11-04T06:00:00Z',send=sendSms)=>reminders.createPurchaseStageReminders(db,{resolveRecipient:resolver,sendSms:send},new Date(date));
 return {sql,db,purchase,history,run,denied,sent,resolver,beforeBatch:f=>{beforeBatch=f;},notices:()=>sql.prepare("SELECT * FROM user_notifications WHERE dedupe_key LIKE 'purchase-stage:%'").all()};
}

test('approved purchasing stage catches only current buyer cycle and one manager escalation, replay and concurrency never duplicate SMS',async t=>{
 assert.equal(typeof reminders.createPurchaseStageReminders,'function');
 const f=fixture(t);f.purchase();await Promise.all([f.run(),f.run(),f.run()]);
 assert.equal(f.sent.length,2);assert.deepEqual(f.sent.map(s=>s.user.id).sort(),[ids.manager,ids.buyer].sort());assert.equal(f.notices().length,2);
 assert.ok(f.sent.every(s=>s.event.startsWith('purchase_stage_reminder_')));
 assert.ok(f.notices().every(n=>n.detail.includes('DRK-1')));
 await f.run();assert.equal(f.sent.length,2);
 await f.run('2026-11-09T06:00:00Z');assert.equal(f.sent.filter(s=>s.user.id===ids.manager).length,1);assert.equal(f.sent.filter(s=>s.user.id===ids.buyer).length,2);
});

test('under review never sends stage SMS and wrong broad-role account is never substituted',async t=>{
 const f=fixture(t);f.purchase('under_review');await f.run();assert.equal(f.sent.length,0);
 f.sql.exec("UPDATE purchase_requests SET status='approved'; UPDATE factory_users SET is_active=0 WHERE id='usr-saghian'");f.denied.add(ids.manager);await f.run();assert.equal(f.sent.length,0);
});

test('unproven approval and unknown dates produce diagnostics without inventing creation-date clocks',async t=>{
 const f=fixture(t);f.purchase();f.sql.exec('DELETE FROM purchase_request_history');await f.run();assert.equal(f.sent.length,0);
 assert.ok(f.sql.prepare('SELECT COUNT(*) n FROM purchase_stage_reminder_events').get().n>0);
});

test('status and episode changes before atomic claim cause no reminder',async t=>{
 const f=fixture(t);f.purchase();f.beforeBatch(()=>f.sql.exec("UPDATE purchase_requests SET status='purchased'"));await f.run();assert.equal(f.sent.length,0);assert.equal(f.notices().length,0);
});

test('SMS rejection or ambiguous acceptance is consumed once with immutable attempted-before-send evidence',async t=>{
 const f=fixture(t);f.purchase();const send=async()=>{assert.ok(f.sql.prepare("SELECT COUNT(*) n FROM purchase_stage_reminder_events WHERE status='attempted'").get().n>0);throw Error('network after acceptance');};
 await f.run(undefined,send);await f.run(undefined,send);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM purchase_stage_reminder_claims').get().n,2);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM purchase_stage_reminder_events WHERE status='ambiguous'").get().n,2);
 assert.throws(()=>f.sql.exec("UPDATE purchase_stage_reminder_events SET status='accepted'"),/immutable/);
});

test('delivery uses purchase-done clock, sends Ghavam only, and stops after complete receipt',async t=>{
 const f=fixture(t);f.purchase('purchased');await f.run('2026-10-28T06:00:00Z');assert.equal(f.sent.length,0);await f.run('2026-11-04T06:00:00Z');assert.equal(f.sent.length,1);assert.equal(f.sent[0].user.id,ids.delivery);
 f.sql.exec("UPDATE purchase_requests SET status='received'");await f.run('2026-11-25T06:00:00Z');assert.equal(f.sent.length,1);
});

test('adapter resolves effective permissions and scope, then atomically rejects access revoked before claim',async t=>{
 const f=fixture(t);f.purchase();f.sql.exec("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('usr-saghian','purchase',1,1,0,0,'usr-milad-zamani')");
 const mod={exports:{}},mocks={'./purchase-stage-reminders.mjs':reminders,'./sms':{sendWorkflowSms:async()=>{throw Error('real SMS forbidden');}},'./purchase-access':{purchaseReadScope:async()=>({sql:'p.status IN (\'approved\',\'purchasing\',\'purchased\',\'partially_received\')',args:[]})},'./auth':{permissionsForUser:async()=>[{canView:1,canRecord:1,canApprove:1}],hasRolePermission:async()=>true}};
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../db/purchase-stage-reminders.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:mod,exports:mod.exports,require:id=>{assert.ok(id in mocks,id);return mocks[id];},Date});
 const resolve=mod.exports.purchaseStageRecipientResolver(f.db),recipient=await resolve(ids.buyer,'buyer');assert.ok(recipient);
 f.beforeBatch(()=>f.sql.exec("UPDATE user_permission_overrides SET can_view=0,can_record=0 WHERE user_id='usr-saghian'"));
 let sends=0;await reminders.createPurchaseStageReminders(f.db,{resolveRecipient:async(id)=>id===ids.buyer?recipient:null,sendSms:async()=>{sends++;return {sent:true};}},new Date('2026-11-04T06:00:00Z'));assert.equal(sends,0);assert.equal(f.notices().length,0);
});

test('official holiday and device timezone cannot move a stage deadline',()=>{
 assert.deepEqual(reminders.purchaseStageClock('2026-12-22 06:00:00',new Date('2026-12-26T06:00:00Z')),{known:true,days:1});
 const script="import {purchaseStageClock as c} from './db/purchase-stage-reminders.mjs';process.stdout.write(JSON.stringify(c('2026-10-17 21:30:00',new Date('2026-10-20T21:30:00Z'))))";
 const values=['UTC','Europe/Berlin','Asia/Tehran'].map(TZ=>{const p=spawnSync(process.execPath,['--input-type=module','-e',script],{env:{...process.env,TZ},encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout;});assert.equal(new Set(values).size,1);
});

test('partial receipt retains its purchase-done episode and stops with exact zero remaining',async t=>{
 const f=fixture(t);f.purchase('purchased');
 f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,item_name) VALUES('INV','WH-1','قطعه'); INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,movement_date,created_by_user_id,created_by_name) VALUES('MOV','in','WH-1','INV','قطعه','عدد',4,'1405/08/01','usr-ghavamzadeh','قوام')");
 f.sql.exec("INSERT INTO purchase_receipts(id,request_id,receipt_no,operation_key,received_by_user_id,received_by_name,movement_date) VALUES('R','P-1','R-1','operation','usr-ghavamzadeh','قوام','1405/08/01')");
 f.sql.exec("INSERT INTO purchase_receipt_lines(id,receipt_id,request_id,request_line_id,item_name,unit,warehouse_id,quantity,quantity_text,inventory_item_id,movement_id) VALUES('RL','R','P-1','L-1','قطعه','عدد','WH-1',4,'4','INV','MOV')");
 f.sql.exec("UPDATE purchase_requests SET status='partially_received'");await f.run();assert.equal(f.sent.length,1);assert.equal(f.sent[0].user.id,ids.delivery);
 const key=f.notices()[0].dedupe_key;assert.equal(await reminders.currentPurchaseStageReminder(f.db,{id:ids.delivery},key,f.resolver,new Date('2026-11-04T06:00:00Z')),true);
 f.sql.exec("UPDATE purchase_receipt_lines SET quantity=10,quantity_text='10'");await f.run('2026-11-25T06:00:00Z');assert.equal(f.sent.length,1);assert.equal(await reminders.currentPurchaseStageReminder(f.db,{id:ids.delivery},key,f.resolver,new Date('2026-11-25T06:00:00Z')),false);
});

test('malformed history, wrong actor, mismatched canonical stamp and future date fail closed',async t=>{
 const f=fixture(t);f.purchase();
 for(const statement of ["UPDATE purchase_request_history SET before_data='{bad'","UPDATE purchase_request_history SET before_data='{}',created_by_user_id='wrong-person'","UPDATE purchase_request_history SET before_data='{\"status\":\"pending\"}',created_by_user_id='usr-milad-zamani'; UPDATE purchase_requests SET approved_at='2026-10-18 06:00:00'","UPDATE purchase_requests SET approved_at='2027-03-24 06:00:00'; UPDATE purchase_request_history SET created_at='2027-03-24 06:00:00'"]){f.sql.exec(statement);await f.run();assert.equal(f.sent.length,0);}
});

function staff(sql,id,role,active=1){sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile,is_active) VALUES(?,?,?,?,?,?)').run(id,id,id,role,'09120000000',active);}
function approvedRequest(sql,id,requestNo,approver,stamp='2026-10-17 06:00:00'){
 const items=JSON.stringify([{lineId:'L-1',itemName:'قطعه',unit:'عدد',quantity:10,warehouseId:'WH-1'}]);
 sql.prepare(`INSERT INTO purchase_requests(id,request_no,status,subject,requested_by_user_id,requested_by_name,items,approved_at,approved_by_user_id,purchased_at,buyer_user_id,receipt_tracking_version) VALUES(?,?,'approved','قطعه','other','همکار',?,?,?,'','usr-saghian',1)`).run(id,requestNo,items,stamp,approver);
 sql.prepare(`INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,before_data,after_data,created_at,created_by_user_id,created_by_name) VALUES(?,?,?,'approve',?,?,?,?,?)`).run('approval-'+id,id,requestNo,JSON.stringify({status:'pending'}),JSON.stringify({status:'approved'}),stamp,approver,approver);
}
function messages(sent,userId){return sent.filter(row=>row.user.id===userId).map(row=>row.message);}

test('factory manager approval starts the same buyer and manager workday reminders as Milad, and an unrelated approver does not',async t=>{
 const f=fixture(t);f.purchase();
 assert.equal(f.sql.prepare("SELECT role_title AS role FROM factory_users WHERE id='usr-milad-zamani'").get().role,'مدیر');
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM role_permissions r JOIN factory_users u ON u.role_title=r.role_title WHERE u.id='usr-milad-zamani' AND ((r.view_id='purchase:decision' AND r.can_view=1) OR (r.view_id='purchase' AND r.can_approve=1))").get().n,0);
 staff(f.sql,'usr-factory-manager-fixture','مدیر کارخانه',0);
 f.sql.exec("DELETE FROM role_permissions WHERE role_title='مدیر کارخانه' AND view_id IN ('purchase','purchase:decision')");
 assert.equal(f.sql.prepare("SELECT is_active AS active FROM factory_users WHERE id='usr-factory-manager-fixture'").get().active,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM role_permissions WHERE role_title='مدیر کارخانه' AND ((view_id='purchase:decision' AND can_view=1) OR (view_id='purchase' AND can_approve=1))").get().n,0);
 approvedRequest(f.sql,'P-FM','DRK-FM','usr-factory-manager-fixture');
 staff(f.sql,'usr-unrelated-approver-fixture','نقش نامرتبط');
 f.sql.exec(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES
 ('RPERM-fx-no-purchase','نقش نامرتبط','purchase',1,1,1,0),
 ('RPERM-fx-no-decision','نقش نامرتبط','purchase:decision',0,0,0,1),
 ('RPERM-fx-no-reports','نقش نامرتبط','reports',1,0,0,1)`);
 f.sql.exec(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES
 ('usr-unrelated-approver-fixture','purchase',1,1,1,0,'usr-milad-zamani'),
 ('usr-unrelated-approver-fixture','purchase:decision',0,0,0,1,'usr-milad-zamani')`);
 approvedRequest(f.sql,'P-NO','DRK-NO','usr-unrelated-approver-fixture');
 await f.run('2026-10-20T06:00:00Z');
 const buyerDay3=messages(f.sent,ids.buyer);
 assert.equal(buyerDay3.length,2);
 assert.ok(buyerDay3.every(message=>message.includes('3 روز کاری')));
 assert.ok(buyerDay3.some(message=>message.includes('DRK-1'))&&buyerDay3.some(message=>message.includes('DRK-FM')));
 assert.equal(messages(f.sent,ids.manager).length,0);
 assert.equal(f.sent.some(row=>row.message.includes('DRK-NO')||row.user.id==='usr-factory-manager-fixture'||row.user.id==='usr-unrelated-approver-fixture'),false);
 await f.run('2026-10-26T06:00:00Z');
 const managerDay7=messages(f.sent,ids.manager);
 assert.equal(managerDay7.length,2);
 assert.ok(managerDay7.every(message=>message.includes('7 روز کاری')));
 assert.ok(managerDay7.some(message=>message.includes('DRK-1'))&&managerDay7.some(message=>message.includes('DRK-FM')));
 assert.equal(f.sent.some(row=>row.message.includes('DRK-NO')),false);
 assert.equal(f.notices().some(notice=>notice.detail.includes('DRK-NO')),false);
 assert.ok(f.sent.filter(row=>row.user.id===ids.buyer).every(row=>row.event==='purchase_stage_reminder_buyer'));
 assert.ok(f.sent.filter(row=>row.user.id===ids.manager).every(row=>row.event==='purchase_stage_reminder_manager'));
});

test('purchase decision view or purchase approve grant starts the reminder clock for a non-manager approver',async t=>{
 const f=fixture(t);
 staff(f.sql,'usr-decision-grant-fixture','نقش نامرتبط تصمیم');
 staff(f.sql,'usr-purchase-approve-fixture','نقش نامرتبط تأیید');
 f.sql.exec(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES
 ('usr-decision-grant-fixture','purchase:decision',1,0,0,0,'usr-milad-zamani')`);
 f.sql.exec(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES
 ('RPERM-fx-approve','نقش نامرتبط تأیید','purchase',0,0,0,1)`);
 approvedRequest(f.sql,'P-GD','DRK-GD','usr-decision-grant-fixture');
 approvedRequest(f.sql,'P-GA','DRK-GA','usr-purchase-approve-fixture');
 await f.run('2026-10-20T06:00:00Z');
 const buyerDay3=messages(f.sent,ids.buyer);
 assert.equal(buyerDay3.length,2);
 assert.ok(buyerDay3.every(message=>message.includes('3 روز کاری')));
 assert.ok(buyerDay3.some(message=>message.includes('DRK-GD'))&&buyerDay3.some(message=>message.includes('DRK-GA')));
 assert.equal(messages(f.sent,ids.manager).length,0);
 await f.run('2026-10-26T06:00:00Z');
 const managerDay7=messages(f.sent,ids.manager);
 assert.equal(managerDay7.length,2);
 assert.ok(managerDay7.every(message=>message.includes('7 روز کاری')));
 assert.ok(managerDay7.some(message=>message.includes('DRK-GD'))&&managerDay7.some(message=>message.includes('DRK-GA')));
 assert.ok(f.sent.every(row=>row.user.id===ids.buyer||row.user.id===ids.manager));
});

test('new approval episode at the same second supersedes old reminder with its own durable dedupe',async t=>{
 const f=fixture(t);f.purchase();await f.run();const key=f.notices()[0].dedupe_key;
 f.history('rejected','reject','approved','rejected','2026-10-17 06:00:00',ids.manager);
 f.history('approval-2','approve','pending','approved','2026-10-17 06:00:00',ids.manager);
 assert.equal(await reminders.currentPurchaseStageReminder(f.db,{id:ids.buyer},key,f.resolver,new Date('2026-11-04T06:00:00Z')),false);
 await f.run();assert.equal(f.sent.length,4);
});

test('a changed episode before claim yields no stale notice, and resolved or unauthorized reminders are hidden',async t=>{
 const f=fixture(t);f.purchase();f.beforeBatch(()=>f.history('fresh','approve','under_review','approved','2026-11-04 05:59:59',ids.manager));await f.run();assert.equal(f.sent.length,0);assert.equal(f.notices().length,0);
 f.sql.exec("DELETE FROM purchase_request_history WHERE id='fresh'");await f.run();const key=f.notices().find(n=>n.user_id===ids.buyer).dedupe_key;
 assert.equal(reminders.purchaseStageReminderTarget(key,'wrong-person'),null);
 assert.equal(await reminders.currentPurchaseStageReminder(f.db,{id:ids.buyer},key,async()=>({user:{id:ids.buyer},scope:{sql:'0',args:[]},guard:{sql:'1',args:[]}}),new Date('2026-11-04T06:00:00Z')),false);
 f.sql.exec("UPDATE purchase_requests SET status='received'");assert.equal(await reminders.currentPurchaseStageReminder(f.db,{id:ids.buyer},key,f.resolver,new Date('2026-11-04T06:00:00Z')),false);
});

test('state change after claim and before SMS consumes claim as skipped; new stage keys never force phone push',async t=>{
 const f=fixture(t);f.purchase();let resolutions=0;
 await reminders.createPurchaseStageReminders(f.db,{resolveRecipient:async(id,stage)=>{const r=await f.resolver(id,stage);if(++resolutions===2)f.sql.exec("UPDATE purchase_requests SET status='purchased'");return r;},sendSms:async()=>{throw Error('must not send');}},new Date('2026-11-04T06:00:00Z'));
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM purchase_stage_reminder_events WHERE status='skipped'").get().n,1);
 const notice=f.notices()[0];assert.equal(await routePushNotice(f.db,{id:ids.buyer},{dedupeKey:notice.dedupe_key,targetView:'purchase',targetRecordId:'P-1'},async()=>true),null);
});

test('false provider result logs failure once and never raises a manager failure alarm',async t=>{
 const f=fixture(t);f.purchase();f.denied.add(ids.manager);let sends=0;
 const send=async()=>{sends++;return {sent:false,reason:'timeout or rejected'};};await f.run(undefined,send);await f.run(undefined,send);
 assert.equal(sends,1);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM purchase_stage_reminder_events WHERE status='failed'").get().n,1);assert.equal(f.notices().length,1);assert.equal(f.notices()[0].user_id,ids.buyer);
});

test('migration refuses preexisting lookalike ledger without its durable uniqueness',t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec("CREATE TABLE purchase_stage_reminder_claims(dedupe_key TEXT,request_id TEXT,episode_id TEXT,stage TEXT,recipient_user_id TEXT,cycle INTEGER,attempted_at TEXT)");
 assert.throws(()=>sql.exec(readFileSync(new URL('../drizzle/0108_purchase_stage_reminders.sql',import.meta.url),'utf8')),/integer overflow|constraint|schema/i);
});
