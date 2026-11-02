import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
const delay=await import('../app/lib/purchase-delay.mjs').catch(()=>({}));

test('PUR08 cancelled request is closed without querying or inventing a reminder clock',async()=>{
 const rows=[{id:'CANCELLED',status:'cancelled'}];
 await delay.purchaseDelayReadback({prepare(){assert.fail('terminal request needs no stage query');}},rows,new Date('2026-11-03T06:00:00Z'));
 assert.deepEqual(rows[0].delay,{known:true,overdue:false,stage:'closed',asOf:'2026-11-03T06:00:00.000Z'});
});
test('read-only delay uses audited transition and agreed working-day SLA, partial receipt does not restart it',async()=>{
 assert.equal(typeof delay.purchaseDelayReadback,'function');
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE purchase_requests(id,status,approved_at,approved_by_user_id,purchased_at,buyer_user_id);
 CREATE TABLE purchase_request_history(id,purchase_request_id,action,created_by_user_id,created_at,before_data,after_data);
 INSERT INTO purchase_requests VALUES('P','partially_received','','','2026-10-10 06:00:00','usr-saghian');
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
