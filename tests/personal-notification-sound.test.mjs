import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import {personalSoundSnapshot} from '../app/lib/personal-sound-events.mjs';
import {factoryManager} from './fixtures/factory-hr-manager.mjs';

test('audio event scope rechecks the recipient, membership, sender, current assignee and live HR approval',async t=>{
 const sqlite=new DatabaseSync(':memory:');t.after(()=>sqlite.close());
 const migrations=new URL('../drizzle/',import.meta.url);
 for(const name of readdirSync(migrations).filter(x=>/^\d{4}_.+\.sql$/.test(x)).sort())sqlite.exec(readFileSync(new URL(name,migrations),'utf8'));
 const user=factoryManager(sqlite),uid=user.id;
 const db={prepare(sql){return {bind(...args){return {first:async()=>sqlite.prepare(sql).get(...args),all:async()=>({results:sqlite.prepare(sql).all(...args)})};}};}};
 sqlite.exec(`INSERT INTO conversations(id,type,created_by_user_id,created_by_name) VALUES('d','direct','sender','fixture'),('g','group','sender','fixture');
 INSERT INTO conversation_members(id,conversation_id,user_id) VALUES('member1','d','${uid}'),('member2','g','${uid}');
 INSERT INTO conversation_messages(id,conversation_id,sender_user_id,sender_name,body) VALUES('m','d','sender','fixture','private'),('own','d','${uid}','fixture','private'),('group','g','sender','fixture','private');
 INSERT INTO task_mentions(id,user_id,actor_user_id,actor_name,source,conversation_id,message_id) VALUES('mention1','${uid}','sender','fixture','chat','d','m'),('mention2','${uid}','sender','fixture','chat','g','group');
 INSERT INTO tasks(id,title,assignee_user_id,created_by_user_id,created_by_name) VALUES('task','fixture','${uid}','sender','fixture');
 INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_date,status,created_by_user_id,created_by_name) VALUES('leave','person','fixture','day','1405/09/02','pending_manager','sender','fixture');
 INSERT INTO personnel_work_records(id,personnel_id,personnel_name,work_type,work_date,start_time,end_time,minutes,notes,request_key,created_by_user_id,created_by_name) VALUES('work','person','fixture','mission','1405/09/02','08:00','09:00',60,'','work-key','sender','fixture');
 INSERT INTO personnel_work_approvals(work_id,status) VALUES('work','pending_manager');`);
 const now=Date.now(),createdAt=new Date(now).toISOString();
 const notice=(targetView,dedupeKey)=>({targetView,dedupeKey,createdAt});
 const rows=[notice('chat','chat-room:d:m:'+uid),notice('chat','task-mention:chat:d:m:'+uid),notice('chat','task-mention:chat:g:group:'+uid),
  notice('chat','chat-room:d:own:'+uid),notice('chat','chat-room:g:group:'+uid),notice('chat','chat-room:d:m:wrong'),
  notice('tasks','task-assigned:task:'+uid),notice('leave','leave-final:leave:'+uid),notice('leave','work-final:work:'+uid)];
 const snap=()=>personalSoundSnapshot(db,user,rows,async()=>true,{},now);
 const expected=['message:m','message:group','task-assigned:task:'+uid,'leave-final:leave:'+uid,'work-final:work:'+uid].sort();
 assert.deepEqual((await snap()).events.map(x=>x.id).sort(),expected);
 sqlite.exec("UPDATE conversation_messages SET deleted_at=CURRENT_TIMESTAMP WHERE id='m'; DELETE FROM conversation_members WHERE conversation_id='g'; UPDATE tasks SET assignee_user_id='other'; UPDATE personnel_leaves SET status='registered';");
 sqlite.prepare("UPDATE personnel_work_records SET created_by_user_id=? WHERE id='work'").run(uid);
 // A manager who enters a staff member's request can still review it.
 assert.deepEqual((await snap()).events.map(row=>row.id),['work-final:work:'+uid]);
 sqlite.exec("UPDATE personnel_work_records SET personnel_id=(SELECT personnel_id FROM hr_position_assignments WHERE position_id='POS-FACTORY-MANAGER' AND ends_at='') WHERE id='work'");
 assert.deepEqual((await snap()).events,[]);
 assert.deepEqual((await personalSoundSnapshot(db,user,rows,async()=>false,{},now)).events,[]);
});

test('three distinct notification motifs have measured sustain, audible RMS, smooth edges and unclipped headroom',async()=>{
 const {notificationMotifs,renderMotif}=await import('../app/lib/notification-motifs.mjs');
 const frequencies=[];
 assert.equal(notificationMotifs.length,3);
 for(const motif of notificationMotifs){
  const samples=renderMotif(motif.id),rate=24000;
  const rms=Math.sqrt(samples.reduce((sum,sample)=>sum+sample*sample,0)/samples.length);
  const peak=samples.reduce((max,sample)=>Math.max(max,Math.abs(sample)),0);
  const lastAudible=samples.findLastIndex(x=>Math.abs(x)>0.005)/rate;
  assert.ok(rms>0.10&&rms<0.22);assert.ok(peak<0.61&&peak>0.51);
  assert.ok(lastAudible>1.15&&samples.length/rate>=1.25);
  assert.equal(samples[0],0);assert.ok(Math.abs(samples.at(-1))<0.00001);
  frequencies.push(motif.notes.map(note=>note.slice(0,2).join('/')).join(','));
 }
 assert.equal(new Set(frequencies).size,3);
});
