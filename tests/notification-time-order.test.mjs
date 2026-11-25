import * as purchaseStageReminders from '../db/purchase-stage-reminders.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as targets from '../app/lib/notification-target.mjs';
import {purchaseBuyerNoteKey} from '../app/lib/purchase-buyer-notes.mjs';
import * as purchaseReviewReminders from '../db/purchase-review-reminders.mjs';
import {readAppPageSource} from './helpers/app-page-source.mjs';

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
 const user={id:'usr-milad-zamani',roleTitle:'مدیر',accessResolved:true,permissions:[{viewId:'purchase:decision',canView:1}]};
 const mocks={'../../lib/cleanroom-custody.mjs':{activeCleanroomCustody:async()=>({id:'w',keeperUserId:user.id})},'../../../db':{getD1:()=>adapter},'../../../db/runtime-schema':{getRuntimeD1:()=>adapter},'../../../db/auth':{isProductionManager:()=>false,requireSessionUser:async()=>user,hasRolePermission:async(actor,view,action)=>['purchase:decision','purchase:buy'].includes(view)?actor.permissions.some(row=>row.viewId===view&&row.canView===1):['purchase','cleanroom-requests'].includes(view)&&(view!=='purchase'||action!=='approve'||actor.roleTitle!=='مدیر کارخانه')},'../../lib/notification-target.mjs':targets,'../../lib/assigned-notifications.mjs':{pendingAssignments:async()=>[]},'../../lib/injection-workflow-policy.mjs':{injectionExecutorUserId:async()=>''}};
 mocks['../../../db/purchase-review-reminders.mjs']=purchaseReviewReminders;
 const standardPermission=mocks['../../../db/auth'].hasRolePermission;
 mocks['../../../db/auth'].hasRolePermission=(actor,view,action)=>view==='leave'
  ?actor.permissions.some(row=>row.viewId===view&&row.canView===1):standardPermission(actor,view,action);
 mocks['../../../db/purchase-stage-reminders.mjs']=purchaseStageReminders;
 mocks['../../../db/purchase-stage-reminders']={currentPurchaseStageReminderForUser:async()=>false};
 const source=ts.transpileModule(readFileSync(new URL('../app/api/notifications/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};
 // Resolve pure shared helpers while keeping authentication/database boundaries local.
 for(const match of source.matchAll(/require\("(\.\.\/\.\.\/lib\/[^"]+\.mjs)"\)/g))if(!(match[1] in mocks))mocks[match[1]]=await import(new URL(match[1],new URL('../app/api/notifications/route.ts',import.meta.url)));
 vm.runInNewContext(source,{module:m,exports:m.exports,require:id=>{if(!(id in mocks))throw Error('Unexpected import '+id);return mocks[id];},URL,Response,Request,Date,Intl,console});
 return {db,adapter,user,api:m.exports,writes:()=>writes};
}
function saved(f,id,time,isRead=0){purchase(f,id,time);f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,target_view,created_at,is_read) VALUES(?,?,'usr-milad-zamani',?,'purchase',?,?)").run(id,'purchase-approve-'+id+'-usr-milad-zamani',id,time,isRead);}
function purchase(f,id,time){f.db.prepare("INSERT INTO purchase_requests VALUES(?,?,?,'همکار','pending',?)").run(id,id,id,time);}
function cleanroom(f,id,time){f.db.prepare("INSERT INTO cleanroom_material_requests VALUES(?,?,'همکار','requested','w',?)").run(id,id,time);}

test('factory reviewer opens the actual notification target for leave, overtime and mission',async()=>{
 const f=await fixture();
 try {
  const reviewer={id:'usr-c25f4657-3',roleTitle:'مدیر کارخانه',permissions:[{viewId:'leave',canView:1,canApprove:1}]};
  const other={...reviewer,id:'another-account'};
  const cases=[['leave','LEAVE-1','leaves'],['work','OVERTIME-1','work'],['work','MISSION-1','work']];
  const insert=f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,target_view) VALUES(?,?,?,?,'leave')");
  for(const [kind,id] of cases)insert.run(id,`${kind}-final:${id}:${reviewer.id}`,reviewer.id,id);
  insert.run('bad-recipient',`work-final:OTHER-PERSON:${other.id}`,reviewer.id,'bad-recipient');
  const notices=await f.api.notificationList(f.adapter,reviewer);
  assert.equal((await f.api.notificationList(f.adapter,other)).length,0);
  assert.equal((await f.api.notificationList(f.adapter,{...reviewer,permissions:[]})).length,0);
  assert.equal(notices.find(n=>n.id==='bad-recipient').targetRecordId,'');

  const definition=readAppPageSource().match(/^ {2}const markNotification = async [\s\S]+?(?=^ {2}const markAllNotifications)/m)?.[0];
  assert.ok(definition,'extract the current shell notice handler');
  const code=ts.transpileModule(definition,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  for(const [,id,section] of cases){
   const notice=notices.find(n=>n.id===id),read=[];
   assert.equal(notice.targetRecordId,id);
   let focus,tab,location;
   const context={URLSearchParams,navigateTo:async(view)=>view==='leave',view:'leave',
    mutateNotifications:async(action,id)=>read.push([action,id]),setNewNotification(){},setInboxOpen(){},setNotificationsOpen(){},
    setWorkbenchFocus:update=>{focus=update({token:0});},setLeaveFocusSection:value=>{tab=value;},
    replaceAppLocation:(_state,_title,url)=>{location=new URL(url,'https://test.invalid');}};
   const open=vm.runInNewContext(code+'\nmarkNotification',context);
   await open(notice);
   assert.deepEqual(read,[['read',id]]);
   assert.equal(focus?.view,'leave');assert.equal(focus?.id,id);assert.equal(focus?.token,1);assert.equal(tab,section);
   assert.equal(location?.searchParams.get('view'),'leave');assert.equal(location?.searchParams.get('task'),id);
   assert.equal(location?.searchParams.get('section'),section);
  }
  assert.equal(f.writes(),0);
 } finally { f.db.close(); }
});

test('buyer note notification opens the exact readable request and disappears after reassignment or loss of purchase stage',async()=>{
 const f=await fixture();
 try{
  const buyer={...f.user,id:'role-buyer',roleTitle:'کارمند اداری',permissions:[{viewId:'purchase:buy',canView:1}]};
  purchase(f,'PR-note','2026-11-18 01:00:00');
  f.db.exec(`ALTER TABLE purchase_requests ADD COLUMN buyer_user_id TEXT NOT NULL DEFAULT '';
   CREATE TABLE purchase_request_history(id TEXT PRIMARY KEY,purchase_request_id TEXT,action TEXT);`);
  f.db.exec("UPDATE purchase_requests SET status='approved'; INSERT INTO purchase_request_history VALUES('history-note','PR-note','buyer-note')");
  const add=f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,target_view) VALUES(?,?,?,?,'purchase')");
  add.run('correct',purchaseBuyerNoteKey('PR-note','history-note',buyer.id),buyer.id,'توضیح جدید');
  add.run('wrong-document',purchaseBuyerNoteKey('different','history-note',buyer.id),buyer.id,'توضیح جدید');
  const read=async user=>Array.from(await f.api.notificationList(f.adapter,user),row=>[row.id,row.targetRecordId]);
  assert.deepEqual(await read(buyer),[['correct','PR-note']]);
  assert.deepEqual(await read({...buyer,permissions:[]}),[]);
  f.db.exec("UPDATE purchase_requests SET buyer_user_id='later-assigned-buyer'");
  assert.deepEqual(await read(buyer),[]);
  assert.equal(f.writes(),0);
 }finally{f.db.close();}
});

test('read-all never materializes a second cleanroom request event beside its original canonical notice',async()=>{
 const f=await fixture();try{
  cleanroom(f,'cr','2026-10-20 12:30:00');
  f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at) VALUES('original','cleanroom-request:cr',?,'درخواست قطعات','شناسه cr','cleanroom-requests','2026-10-20 12:30:00')").run(f.user.id);
  assert.equal((await f.api.notificationList(f.adapter,f.user)).length,1);
  for(let i=0;i<2;i++){
   const response=await f.api.POST(new Request('http://local/api/notifications',{method:'POST',body:JSON.stringify({action:'read-all'})}));
   assert.equal(response.status,200);const rows=(await response.json()).notifications;
   assert.equal(rows.length,1,'read-all must not duplicate the same cleanroom request action');
   assert.equal(rows[0].id,'original');assert.equal(rows[0].isRead,1);
   assert.equal(f.db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,1);
  }
 }finally{f.db.close();}
});

test('single read of recovered cleanroom action persists when its canonical event is older than the newest 100 stored notices',async()=>{
 const f=await fixture();try{
  cleanroom(f,'old-cr','2026-10-18 09:30:00');
  f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at) VALUES('old-canonical','cleanroom-request:old-cr',?,'درخواست قطعات','شناسه old-cr','cleanroom-requests','2026-10-18 09:30:00')").run(f.user.id);
  for(let i=0;i<100;i++)saved(f,'newer-'+i,'2026-10-20 12:00:00');
  let rows=await f.api.notificationList(f.adapter,f.user);const recovered=rows.find(row=>row.targetRecordId==='old-cr');
  assert.ok(recovered);assert.equal(recovered.isRead,0);
  // An older UI may still hold its virtual recovery ID when a canonical notice
  // becomes available. Resolve the verified current action, not an arbitrary key.
  const response=await f.api.POST(new Request('http://local/api/notifications',{method:'POST',body:JSON.stringify({action:'read',id:'CR-ACTION:old-cr:'+f.user.id})}));
  assert.equal(response.status,200);
  const original=f.db.prepare("SELECT * FROM user_notifications WHERE id='old-canonical'").get();
  assert.equal(original.is_read,1,'canonical event outside stored page must be marked read by the verified recovery key');
  assert.ok(original.read_at);assert.equal(original.created_at,'2026-10-18 09:30:00');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,101,'no second event is materialized');
  for(let i=0;i<2;i++){rows=await f.api.notificationList(f.adapter,f.user);assert.equal(rows.find(row=>row.targetRecordId==='old-cr').isRead,1);assert.equal(rows.find(row=>row.targetRecordId==='old-cr').id,'old-canonical');}
 }finally{f.db.close();}
});

for(const [canonicalRead,legacyRead] of [[1,0],[0,1],[0,0]])test(`old-page cleanroom recovery joins one action and retains either alias read state (${canonicalRead}/${legacyRead})`,async()=>{
 const f=await fixture();try{
  cleanroom(f,'old-cr','2026-10-18 09:30:00');
  const insert=f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,is_read,read_at,created_at) VALUES(?,?,?,'درخواست قطعات','شناسه old-cr','cleanroom-requests',?,?,'2026-10-18 09:30:00')");
  insert.run('old-canonical','cleanroom-request:old-cr',f.user.id,canonicalRead,canonicalRead?'2026-10-18 10:00:00':'');
  insert.run('CR-ACTION:old-cr:'+f.user.id,'CR-ACTION:old-cr:'+f.user.id,f.user.id,legacyRead,legacyRead?'2026-10-18 11:00:00':'');
  for(let i=0;i<100;i++)saved(f,'newer-'+i,'2026-10-20 12:00:00');
  const before=f.db.prepare('SELECT * FROM user_notifications ORDER BY id').all();
  for(let i=0;i<2;i++){
   const rows=await f.api.notificationList(f.adapter,f.user),recovered=rows.filter(row=>row.targetRecordId==='old-cr');
   assert.equal(recovered.length,1,'unique event keys cannot multiply the recovery query rows');assert.equal(rows.length,101);
   assert.equal(recovered[0].id,'old-canonical');assert.equal(recovered[0].isRead,canonicalRead||legacyRead);
   assert.equal(recovered[0].readAt,canonicalRead?'2026-10-18 10:00:00':legacyRead?'2026-10-18 11:00:00':'');
  }
  assert.deepEqual(f.db.prepare('SELECT * FROM user_notifications ORDER BY id').all(),before);assert.equal(f.writes(),0);
 }finally{f.db.close();}
});

test('unverified virtual cleanroom IDs never mark another user or an out-of-custody request as read',async()=>{
 const f=await fixture();try{
  cleanroom(f,'private','2026-10-18 09:30:00');f.db.exec("UPDATE cleanroom_material_requests SET cleanroom_warehouse_id='outside'");
  const insert=f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at) VALUES(?,?,?,'درخواست قطعات','شناسه خصوصی','cleanroom-requests','2026-10-18 09:30:00')");
  insert.run('private','cleanroom-request:private',f.user.id);insert.run('foreign','cleanroom-request:foreign','OTHER');
  const before=f.db.prepare('SELECT * FROM user_notifications ORDER BY id').all();
  for(const id of ['private','foreign','missing']){
   const response=await f.api.POST(new Request('http://local/api/notifications',{method:'POST',body:JSON.stringify({action:'read',id:`CR-ACTION:${id}:${f.user.id}`})}));
   assert.equal(response.status,200);
  }
  assert.deepEqual(f.db.prepare('SELECT * FROM user_notifications ORDER BY id').all(),before);
 }finally{f.db.close();}
});

test('legacy empty notification text is described using known module and reference without changing its row',async()=>{
 const f=await fixture();try{
  saved(f,'blank','2026-10-20 12:00:00');f.db.exec("UPDATE user_notifications SET title='   ',detail=char(10)||'  '");
  const before=f.db.prepare('SELECT * FROM user_notifications').all(),rows=await f.api.notificationList(f.adapter,f.user);
  assert.equal(rows.length,1);assert.equal(rows[0].title,'اعلان خرید');assert.equal(rows[0].detail,'شناسهٔ مرجع: blank');
  assert.deepEqual(f.db.prepare('SELECT * FROM user_notifications').all(),before);assert.equal(f.writes(),0);
 }finally{f.db.close();}
});

test('legacy cleanroom aliases project one exact event with read state while separate delivery events remain distinct',async()=>{
 const f=await fixture();try{
  cleanroom(f,'cr','2026-10-20 12:30:00');
  f.db.exec("CREATE TABLE cleanroom_material_request_history(id TEXT,request_id TEXT);INSERT INTO cleanroom_material_request_history VALUES('delivery-1','cr');");
  const insert=f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,is_read,read_at,created_at) VALUES(?,?,?,'درخواست قطعات','شرح ثبت‌شده','cleanroom-requests',?,?,?)");
  insert.run('original','cleanroom-request:cr',f.user.id,0,'','2026-10-20 12:30:00');
  insert.run('CR-ACTION:cr:'+f.user.id,'CR-ACTION:cr:'+f.user.id,f.user.id,1,'2026-10-20 13:00:00','2026-10-20 12:30:00');
  insert.run('delivery','cleanroom-delivery:delivery-1',f.user.id,0,'','2026-10-20 14:00:00');
  const before=f.db.prepare('SELECT * FROM user_notifications ORDER BY id').all();
  for(let i=0;i<2;i++){
   const rows=await f.api.notificationList(f.adapter,f.user);assert.deepEqual(Array.from(rows,r=>r.id),['delivery','original']);
   assert.equal(rows[0].isRead,0);assert.equal(rows[1].isRead,1);assert.equal(rows[1].readAt,'2026-10-20 13:00:00');
  }
  assert.deepEqual(f.db.prepare('SELECT * FROM user_notifications ORDER BY id').all(),before);assert.equal(f.writes(),0);
 }finally{f.db.close();}
});

test('different workflow events for one reference retain identical text as separate notices',async()=>{
 const f=await fixture();try{
  purchase(f,'same','2026-10-20 12:00:00');
  const insert=f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at) VALUES(?,?,?,'اعلان یکسان','شرح یکسان','purchase','2026-10-20 12:00:00')");
  for(const action of ['approve','rejected'])insert.run(action,`purchase-${action}-same-${f.user.id}`,f.user.id);
  const rows=await f.api.notificationList(f.adapter,f.user);
  assert.equal(rows.length,2);assert.ok(rows.every(row=>row.targetRecordId==='same'));assert.deepEqual(Array.from(rows,row=>row.id),['rejected','approve']);
  assert.equal(f.writes(),0);
 }finally{f.db.close();}
});
test('purchase under review recovers the original manager approval notice without creating a second notice',async()=>{
 const f=await fixture();try{purchase(f,'review','2026-10-20 10:00:00');f.db.exec("UPDATE purchase_requests SET status='under_review'");
 let rows=await f.api.notificationList(f.adapter,f.user);assert.equal(rows.length,1);assert.equal(rows[0].targetRecordId,'review');
 await f.api.POST(new Request('http://local/api/notifications',{method:'POST',body:JSON.stringify({action:'read',id:rows[0].id})}));
 rows=await f.api.notificationList(f.adapter,f.user);assert.equal(rows.length,1);assert.equal(rows[0].isRead,1);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,1);
 }finally{f.db.close();}
});

test('the owner and current factory manager share approval state, with no stale or unauthorized inbox action',async()=>{
 const f=await fixture();try{
  const manager={...f.user,id:'manager-with-role',roleTitle:'مدیر کارخانه'};
  saved(f,'PR-test','2026-10-20 10:00:00');
  assert.deepEqual(Array.from(await f.api.notificationList(f.adapter,f.user),row=>row.id),['PR-test']);
  assert.deepEqual(Array.from(await f.api.notificationList(f.adapter,manager),row=>row.id),['PURCHASE-ACTION:PR-test:manager-with-role']);
  f.db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,target_view) VALUES('manager-stored','purchase-approve-PR-test-manager-with-role',?,'تأیید','purchase')").run(manager.id);
  assert.deepEqual(Array.from(await f.api.notificationList(f.adapter,manager),row=>row.id),['manager-stored']);
  assert.equal((await f.api.notificationList(f.adapter,{...manager,permissions:[]})).length,0);
  assert.equal((await f.api.notificationList(f.adapter,{...manager,roleTitle:'مدیر خرید'})).length,0);
  f.db.exec("UPDATE purchase_requests SET status='approved'");
  assert.equal((await f.api.notificationList(f.adapter,f.user)).length,0);
  assert.equal((await f.api.notificationList(f.adapter,manager)).length,0);
  assert.equal(f.writes(),0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,2);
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
test('saved notices beyond100 remain available in actual instant order',async()=>{
 const f=await fixture();try{for(let i=0;i<100;i++)saved(f,'old-'+i,'2026-10-20T12:00:00Z');saved(f,'actually-newest','2026-10-20 13:00:00');
 const rows=await f.api.notificationList(f.adapter,f.user);assert.equal(rows.length,101);assert.equal(rows[0].id,'actually-newest');assert.equal(f.writes(),0);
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
test('dynamic assignment candidates beyond100 remain available in actual instant order',async()=>{
 const db=new DatabaseSync(':memory:');let writes=0;
 try{db.exec(`CREATE TABLE factory_users(id TEXT,display_name TEXT,is_active INTEGER,role_title TEXT);CREATE TABLE user_notifications(user_id TEXT,dedupe_key TEXT);CREATE TABLE production_orders(id TEXT,order_code TEXT,product_name TEXT,created_at TEXT,status TEXT,responsible_name TEXT);INSERT INTO factory_users VALUES('operator','کاربر',1,'سرپرست تولید');`);
 const insert=db.prepare("INSERT INTO production_orders VALUES(?,?,'محصول',?,'released','کاربر')");for(let i=0;i<100;i++)insert.run('old-'+i,'old-'+i,'2026-10-20T12:00:00Z');insert.run('new','new','2026-10-20 13:45:00');
 const adapter={prepare(sql){let args=[];return{bind(...values){assert.ok(values.length<=100);args=values;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async run(){writes++;throw Error('Unexpected write');}};}};
 const rows=await pendingAssignments(adapter,{id:'operator',displayName:'کاربر',roleTitle:'سرپرست تولید'},async view=>view==='work-orders',null);
 assert.equal(rows.length,101);assert.equal(rows[0].targetRecordId,'new');assert.equal(writes,0);
 }finally{db.close();}
});
