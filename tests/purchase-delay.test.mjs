import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const operationSchema=readFileSync(new URL('../drizzle/0054_operation_requests.sql',import.meta.url),'utf8');
function delayDatabase(){
 const database=new DatabaseSync(':memory:');
 database.exec(operationSchema);
 return database;
}
const delay=await import('../app/lib/purchase-delay.mjs').catch(()=>({}));

test('PUR08 cancelled request is closed without querying or inventing a reminder clock',async()=>{
 const rows=[{id:'CANCELLED',status:'cancelled'}];
 await delay.purchaseDelayReadback({prepare(){assert.fail('terminal request needs no stage query');}},rows,new Date('2026-11-03T06:00:00Z'));
 assert.deepEqual(rows[0].delay,{known:true,overdue:false,stage:'closed',asOf:'2026-11-03T06:00:00.000Z'});
});
test('read-only delay uses audited transition and agreed working-day SLA, partial receipt does not restart it',async()=>{
 assert.equal(typeof delay.purchaseDelayReadback,'function');
 const db=delayDatabase();
 db.exec(`CREATE TABLE purchase_requests(id,status,approved_at,approved_by_user_id,purchased_at,buyer_user_id,created_at DEFAULT '');
 CREATE TABLE purchase_request_history(id,purchase_request_id,action,created_by_user_id,created_at,before_data,after_data);
 CREATE TABLE factory_users(id TEXT PRIMARY KEY, role_title TEXT, is_active INTEGER);
 CREATE TABLE role_permissions(role_title TEXT, view_id TEXT, can_view INTEGER, can_approve INTEGER);
 CREATE TABLE user_permission_overrides(user_id TEXT, view_id TEXT, can_view INTEGER, can_approve INTEGER);
 INSERT INTO factory_users VALUES('usr-milad-zamani','',1);
 INSERT INTO purchase_requests(id,status,approved_at,approved_by_user_id,purchased_at,buyer_user_id) VALUES('P','partially_received','','','2026-10-10 06:00:00','usr-saghian');
 INSERT INTO purchase_request_history VALUES('H','P','mark-purchased','usr-saghian','2026-10-10 06:00:00','{"status":"purchasing"}','{"status":"purchased"}');`);
 const adapter={prepare(sql){return {bind(...args){return {all:async()=>({results:db.prepare(sql).all(...args)})}}}}};
 const doc={id:'P',status:'partially_received'};
 const before=db.prepare('SELECT * FROM purchase_requests').all();
 await delay.purchaseDelayReadback(adapter,[doc],new Date('2026-10-28T06:00:00Z'));
 assert.equal(doc.delay.known,true);assert.equal(doc.delay.stage,'delivery');assert.equal(doc.delay.workingDays,14);
 assert.equal(doc.delay.thresholdDays,10);assert.equal(doc.delay.overdue,true);
 assert.equal(doc.delay.overdueDays,4);
 assert.deepEqual(db.prepare('SELECT * FROM purchase_requests').all(),before);
 db.exec("UPDATE purchase_requests SET purchased_at='2026-10-11 06:00:00'");
 await delay.purchaseDelayReadback(adapter,[doc],new Date('2026-10-28T06:00:00Z'));
 assert.equal(doc.delay.known,false);assert.equal(doc.delay.reason,'unproven_episode');db.close();
});
test('missing dates and unknown calendar never become zero delay; completed request is not overdue',async()=>{
 assert.equal(typeof delay.purchaseDelayReadback,'function');
 const adapter={prepare(){return {bind(){return {all:async()=>({results:[{id:'P',status:'purchased',purchased_at:'2027-03-24 06:00:00',episode_id:'H'}]})}}}}};
 const rows=[{id:'P',status:'purchased'},{id:'DONE',status:'received'},{id:'OLD',status:'purchased'}];
 await delay.purchaseDelayReadback(adapter,rows,new Date('2027-03-25T06:00:00Z'));
 assert.equal(rows[0].delay.known,false);assert.equal(rows[0].delay.reason,'calendar_unknown');
 assert.equal(rows[1].delay.overdue,false);assert.equal(rows[2].delay.known,false);
});


test('PUR05 exact current status has independent Tehran calendar age: 22 Mehr to 4 Aban is 12 days',async()=>{
 const db=delayDatabase();
 db.exec(`CREATE TABLE purchase_requests(id,status,approved_at,approved_by_user_id,purchased_at,buyer_user_id,created_at);
 CREATE TABLE purchase_request_history(id,purchase_request_id,action,created_by_user_id,created_at,before_data,after_data);
 CREATE TABLE factory_users(id TEXT PRIMARY KEY, role_title TEXT, is_active INTEGER);
 CREATE TABLE role_permissions(role_title TEXT, view_id TEXT, can_view INTEGER, can_approve INTEGER);
 CREATE TABLE user_permission_overrides(user_id TEXT, view_id TEXT, can_view INTEGER, can_approve INTEGER);
 INSERT INTO factory_users VALUES('usr-milad-zamani','',1);
 INSERT INTO purchase_requests VALUES('P','purchased','','','2026-10-14 06:00:00','usr-saghian','2026-10-10 06:00:00');
 INSERT INTO purchase_request_history VALUES('H','P','mark-purchased','usr-saghian','2026-10-14 06:00:00','{"status":"purchasing"}','{"status":"purchased"}');`);
 const adapter={prepare(sql){return {bind(...args){return {all:async()=>({results:db.prepare(sql).all(...args)})}}}}};
 const now=new Date('2026-10-26T06:00:00Z'),doc={id:'P',status:'purchased'};
 const before=JSON.stringify(db.prepare('SELECT * FROM purchase_requests').all());
 await delay.purchaseDelayReadback(adapter,[doc],now);
 assert.deepEqual(doc.delay.statusAge,{known:true,calendarDays:12,changedAt:'2026-10-14T06:00:00.000Z',asOf:now.toISOString()});
 assert.equal(doc.delay.thresholdDays,10);const originalDeliveryDays=doc.delay.workingDays;
 db.exec(`UPDATE purchase_requests SET status='partially_received';INSERT INTO purchase_request_history VALUES('PART','P','mark-received','usr-ghavamzadeh','2026-10-24 06:00:00','{"status":"purchased"}','{"status":"partially_received"}');`);
 doc.status='partially_received';await delay.purchaseDelayReadback(adapter,[doc],now);
 assert.equal(doc.delay.statusAge.calendarDays,2);assert.equal(doc.delay.workingDays,originalDeliveryDays);assert.equal(doc.delay.thresholdDays,10);
 db.exec(`INSERT INTO purchase_request_history VALUES('PART2','P','mark-received','usr-ghavamzadeh','2026-10-25 06:00:00','{"status":"partially_received"}','{"status":"partially_received"}');`);
 await delay.purchaseDelayReadback(adapter,[doc],now);assert.equal(doc.delay.statusAge.calendarDays,2,'another partial receipt does not change the same-status age');
 db.exec(`UPDATE purchase_requests SET status='purchasing',approved_at='2026-10-10 06:00:00',approved_by_user_id='usr-milad-zamani';DELETE FROM purchase_request_history;
 INSERT INTO purchase_request_history VALUES('A','P','approve','usr-milad-zamani','2026-10-10 06:00:00','{"status":"pending"}','{"status":"approved"}');
 INSERT INTO purchase_request_history VALUES('B','P','start-purchase','usr-saghian','2026-10-24 06:00:00','{"status":"approved"}','{"status":"purchasing"}');`);
 doc.status='purchasing';await delay.purchaseDelayReadback(adapter,[doc],now);
 assert.equal(doc.delay.statusAge.calendarDays,2);assert.equal(doc.delay.thresholdDays,3);assert.ok(doc.delay.workingDays>2);
 assert.equal(JSON.parse(before)[0].status,'purchased');db.close();
});

test('PUR05 status calendar age refuses missing, malformed, contradictory and future evidence without guessing a clock',async()=>{
 const now=new Date('2026-10-26T21:00:00Z');
 for(const row of [
  {id:'P',status:'purchasing'},
  {id:'P',status:'purchasing',status_transition:JSON.stringify({before:'broken',after:'{}',at:'2026-10-14 06:00:00'})},
  {id:'P',status:'purchasing',status_transition:JSON.stringify({before:'{"status":"approved"}',after:'{"status":"purchased"}',at:'2026-10-14 06:00:00'})},
  {id:'P',status:'purchasing',status_transition:JSON.stringify({before:'{"status":"approved"}',after:'{"status":"purchasing"}',at:'2026-02-30 06:00:00'})},
  {id:'P',status:'purchasing',status_transition:JSON.stringify({before:'{"status":"approved"}',after:'{"status":"purchasing"}',at:'2026-10-27 06:00:00'})},
 ]){
  const adapter={prepare(){return {bind(){return {all:async()=>({results:[row]})}}}}};
  const doc={id:'P',status:'purchasing'};await delay.purchaseDelayReadback(adapter,[doc],now);
  assert.equal(doc.delay.statusAge.known,false);assert.equal(doc.delay.known,false);
 }
 const row={id:'P',status:'pending',created_at:'2026-10-25 21:00:00'},adapter={prepare(){return {bind(){return {all:async()=>({results:[row]})}}}}};
 const doc={id:'P',status:'pending'};await delay.purchaseDelayReadback(adapter,[doc],now);assert.equal(doc.delay.statusAge.calendarDays,1,'calendar day boundary is Tehran');
});


test('PUR05 SQL selects the last status change by insertion order, including malformed and contradictory same-second events',async()=>{
 const db=delayDatabase();db.exec(`CREATE TABLE purchase_requests(id,status,approved_at,approved_by_user_id,purchased_at,buyer_user_id,created_at);
 CREATE TABLE purchase_request_history(id,purchase_request_id,action,created_by_user_id,created_at,before_data,after_data);
 CREATE TABLE factory_users(id TEXT PRIMARY KEY, role_title TEXT, is_active INTEGER);
 CREATE TABLE role_permissions(role_title TEXT, view_id TEXT, can_view INTEGER, can_approve INTEGER);
 CREATE TABLE user_permission_overrides(user_id TEXT, view_id TEXT, can_view INTEGER, can_approve INTEGER);
 INSERT INTO factory_users VALUES('usr-milad-zamani','',1);
 INSERT INTO purchase_requests VALUES('P','purchasing','2026-10-14 06:00:00','usr-milad-zamani','','','2026-10-10 06:00:00');`);
 const adapter={prepare(sql){return{bind(...args){return{all:async()=>({results:db.prepare(sql).all(...args)})}}}}};
 const add=(id,action,before,after,at='2026-10-14 06:00:00')=>db.prepare('INSERT INTO purchase_request_history VALUES(?,?,?,?,?,?,?)').run(id,'P',action,'usr-milad-zamani',at,before,after);
 const read=async()=>{const doc={id:'P',status:'purchasing'};await delay.purchaseDelayReadback(adapter,[doc],new Date('2026-10-26T06:00:00Z'));return doc.delay.statusAge};
 for(const [before,after]of [['{}','{}'],['"bad"','"bad"'],['[]','[]'],['broken','{}'],['{"status":"purchasing"}','{"status":"approved"}']]){
  db.exec('DELETE FROM purchase_request_history');add('Z','start-purchase','{"status":"approved"}','{"status":"purchasing"}');
  assert.equal((await read()).calendarDays,12);add('A','approve',before,after);assert.equal((await read()).known,false,'later rowid wins over lexicographically greater id at the same second');
 }
 db.exec('DELETE FROM purchase_request_history');add('Z','start-purchase','{"status":"approved"}','{"status":"purchasing"}');
 add('A','edit','{"status":"purchasing"}','{"status":"purchasing"}','2026-10-25 06:00:00');assert.equal((await read()).calendarDays,12);
 add('B','start-purchase','{"status":"approved"}','{"status":"purchasing"}','2026-10-27 06:00:00');assert.equal((await read()).known,false);
 db.close();
});
