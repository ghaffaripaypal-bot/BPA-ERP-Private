import * as purchaseStageReminders from '../db/purchase-stage-reminders.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as targets from '../app/lib/notification-target.mjs';
import * as purchaseReviewReminders from '../db/purchase-review-reminders.mjs';

async function fixture() {
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE user_notifications(id TEXT PRIMARY KEY,dedupe_key TEXT UNIQUE,user_id TEXT,title TEXT,detail TEXT DEFAULT '',target_view TEXT,is_read INTEGER DEFAULT 0,read_at TEXT DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE purchase_requests(id TEXT PRIMARY KEY,request_no TEXT,subject TEXT,requested_by_name TEXT,status TEXT,created_at TEXT);
 CREATE TABLE warehouses(id TEXT PRIMARY KEY,is_active INTEGER,keeper_user_id TEXT);
 CREATE TABLE warehouse_user_access(warehouse_id TEXT,user_id TEXT,can_approve INTEGER);
 CREATE TABLE cleanroom_material_requests(id TEXT PRIMARY KEY,request_no TEXT,requested_by_name TEXT,status TEXT,cleanroom_warehouse_id TEXT,created_at TEXT);
 INSERT INTO warehouses VALUES('w',1,'usr-milad-zamani');`);
 let writes=0;
 const adapter={prepare(sql){let args=[];return {bind(...values){assert.ok(values.length<=100);args=values;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},async run(){writes++;return db.prepare(sql).run(...args);}};},async batch(statements){return Promise.all(statements.map(s=>s.run()));}};
 const user={id:'usr-milad-zamani',roleTitle:'مدیر'};
 const mocks={'../../lib/cleanroom-custody.mjs':{activeCleanroomCustody:async()=>({id:'w',keeperUserId:user.id})},'../../../db':{getD1:()=>adapter},'../../../db/runtime-schema':{getRuntimeD1:()=>adapter},'../../../db/auth':{isProductionManager:()=>false,requireSessionUser:async()=>user,hasRolePermission:async(_u,view)=>['purchase','cleanroom-requests'].includes(view)},'../../lib/notification-target.mjs':targets,'../../lib/assigned-notifications.mjs':{pendingAssignments:async()=>[]},'../../lib/injection-workflow-policy.mjs':{injectionExecutorUserId:async()=>''}};
 mocks['../../../db/purchase-review-reminders.mjs']=purchaseReviewReminders;
 mocks['../../../db/purchase-stage-reminders.mjs']=purchaseStageReminders;
 mocks['../../../db/purchase-stage-reminders']={currentPurchaseStageReminderForUser:async()=>false};
 const source=ts.transpileModule(readFileSync(new URL('../app/api/notifications/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};
 // Resolve pure shared helpers while keeping authentication/database boundaries local.
 for(const match of source.matchAll(/require\("(\.\.\/\.\.\/lib\/[^\"]+\.mjs)"\)/g))if(!(match[1] in mocks))mocks[match[1]]=await import(new URL(match[1],new URL('../app/api/notifications/route.ts',import.meta.url)));
 vm.runInNewContext(source,{module:m,exports:m.exports,require:id=>{if(!(id in mocks))throw Error('Unexpected import '+id);return mocks[id];},Response,Request,Date,Intl,console});
 return {db,adapter,user,api:m.exports,writes:()=>writes};
}
function saved(f,id,time,isRead=0){f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,target_view,created_at,is_read) VALUES(?,?,'usr-milad-zamani',?,'purchase',?,?)").run(id,'purchase-approve-'+id+'-usr-milad-zamani',id,time,isRead);}
function purchase(f,id,time){f.db.prepare("INSERT INTO purchase_requests VALUES(?,?,?,'همکار','pending',?)").run(id,id,id,time);}
function cleanroom(f,id,time){f.db.prepare("INSERT INTO cleanroom_material_requests VALUES(?,?,'همکار','requested','w',?)").run(id,id,time);}
test('purchase under review recovers the original manager approval notice without creating a second notice',async()=>{
 const f=await fixture();try{purchase(f,'review','2026-10-20 10:00:00');f.db.exec("UPDATE purchase_requests SET status='under_review'");
 let rows=await f.api.notificationList(f.adapter,f.user);assert.equal(rows.length,1);assert.equal(rows[0].targetRecordId,'review');
 await f.api.POST(new Request('http://local/api/notifications',{method:'POST',body:JSON.stringify({action:'read',id:rows[0].id})}));
 rows=await f.api.notificationList(f.adapter,f.user);assert.equal(rows.length,1);assert.equal(rows[0].isRead,1);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,1);
 }finally{f.db.close();}
});

test('merged notices use actual newest instant, not pending priority, string order or read status',async()=>{
 const f=await fixture();try{
 saved(f,'sqlite','2026-10-20 13:00:00',1);saved(f,'iso','2026-10-20T12:00:00Z');saved(f,'future-date-offset','2026-10-21T00:30:00+14:00');saved(f,'bad','not-a-date');
 purchase(f,'pending','2026-10-20T11:00:00Z');cleanroom(f,'cr','2026-10-20 12:30:00');
 const rows=await f.api.notificationList(f.adapter,f.user);
 assert.deepEqual(Array.from(rows,r=>r.id),['sqlite','CR-ACTION:cr:usr-milad-zamani','iso','PURCHASE-ACTION:pending:usr-milad-zamani','future-date-offset','bad']);assert.equal(f.writes(),0);
 }finally{f.db.close();}
});
test('saved newest 100 are selected by instant before the SQL limit',async()=>{
 const f=await fixture();try{for(let i=0;i<100;i++)saved(f,'old-'+i,'2026-10-20T12:00:00Z');saved(f,'actually-newest','2026-10-20 13:00:00');
 const rows=await f.api.notificationList(f.adapter,f.user);assert.equal(rows.length,100);assert.equal(rows[0].id,'actually-newest');assert.equal(f.writes(),0);
 }finally{f.db.close();}
});
for(const action of ['read','read-all'])test(action+' preserves original event time when materializing pending purchase and cleanroom notices',async()=>{
 const f=await fixture();try{purchase(f,'p','2026-10-19T10:00:00Z');cleanroom(f,'cr','2026-10-18 09:30:00');
 const ids=action==='read'?['PURCHASE-ACTION:p:usr-milad-zamani','CR-ACTION:cr:usr-milad-zamani']:[null];
 for(const id of ids){const response=await f.api.POST(new Request('http://local/api/notifications',{method:'POST',body:JSON.stringify({action,id})}));assert.equal(response.status,200,await response.clone().text());}
 assert.equal(f.db.prepare("SELECT created_at FROM user_notifications WHERE target_view='purchase'").get().created_at,'2026-10-19T10:00:00Z');assert.equal(f.db.prepare("SELECT created_at FROM user_notifications WHERE target_view='cleanroom-requests'").get().created_at,'2026-10-18 09:30:00');
 const rows=await f.api.notificationList(f.adapter,f.user);assert.equal(rows.length,2);assert.ok(rows.every(r=>r.isRead===1));assert.equal(rows.find(r=>r.targetView==='cleanroom-requests').targetRecordId,'cr');
 }finally{f.db.close();}
});
import {pendingAssignments} from '../app/lib/assigned-notifications.mjs';
test('dynamic assignment candidates select newest 100 instants before limiting',async()=>{
 const db=new DatabaseSync(':memory:');let writes=0;
 try{db.exec(`CREATE TABLE factory_users(id TEXT,display_name TEXT,is_active INTEGER,role_title TEXT);CREATE TABLE user_notifications(user_id TEXT,dedupe_key TEXT);CREATE TABLE production_orders(id TEXT,order_code TEXT,product_name TEXT,created_at TEXT,status TEXT,responsible_name TEXT);INSERT INTO factory_users VALUES('operator','کاربر',1,'سرپرست تولید');`);
 const insert=db.prepare("INSERT INTO production_orders VALUES(?,?,'محصول',?,'released','کاربر')");for(let i=0;i<100;i++)insert.run('old-'+i,'old-'+i,'2026-10-20T12:00:00Z');insert.run('new','new','2026-10-20 13:45:00');
 const adapter={prepare(sql){let args=[];return{bind(...values){assert.ok(values.length<=100);args=values;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async run(){writes++;throw Error('Unexpected write');}};}};
 const rows=await pendingAssignments(adapter,{id:'operator',displayName:'کاربر',roleTitle:'سرپرست تولید'},async view=>view==='work-orders',null);
 assert.equal(rows.length,100);assert.equal(rows[0].targetRecordId,'new');assert.equal(writes,0);
 }finally{db.close();}
});
