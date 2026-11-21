import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {resolveLeaveAccess,leaveRegistrationAccess} from '../app/lib/leave-access.mjs';

function adapter(sql){
 return {prepare(q){let args=[];return{bind(...v){args=v;return this;},async first(){return sql.prepare(q).get(...args)||null;},async all(){return{results:sql.prepare(q).all(...args)};}};}};
}

function setup(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`
  CREATE TABLE personnel(id TEXT PRIMARY KEY, is_active INTEGER, department TEXT, job_title TEXT);
  CREATE TABLE daily_report_penalty_links(user_id TEXT, personnel_id TEXT);
  CREATE TABLE hr_register_grants(personnel_id TEXT NOT NULL, registrar_user_id TEXT NOT NULL, can_register_leave INTEGER NOT NULL DEFAULT 0, can_register_overtime INTEGER NOT NULL DEFAULT 0, updated_by_user_id TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (personnel_id, registrar_user_id));
  CREATE TABLE personnel_leave_supervisors(personnel_id TEXT PRIMARY KEY, supervisor_user_id TEXT NOT NULL, updated_by_user_id TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE factory_users(id TEXT PRIMARY KEY, is_active INTEGER DEFAULT 1);
 `);
 const people=[
  ['usr-abdoli','PER-HR-002'],
  ['usr-karimi','PER-HR-007'],
  ['usr-efa5be24-6','PER-HR-011'],
  ['usr-d78c72f4-1','PER-HR-015'],
  ['employee','PER-HR-008'],
  ['src','PER-SRC-045'],
 ];
 for(const [userId,personnelId] of people){
  sql.prepare('INSERT INTO personnel(id,is_active,department,job_title) VALUES(?,1,?,?)').run(personnelId,'اداری','کارشناس');
  sql.prepare('INSERT INTO daily_report_penalty_links(user_id,personnel_id) VALUES(?,?)').run(userId,personnelId);
 }
 return adapter(sql);
}

test('Abdoli and Karimi can register leave only for themselves, not the shared team members',async()=>{
 const db=setup();
 for(const [userId,own] of [['usr-abdoli','PER-HR-002'],['usr-karimi','PER-HR-007']]){
  const read=await resolveLeaveAccess(db,{id:userId},true,'leave');
  const write=leaveRegistrationAccess(read,true,{id:userId});
  assert.equal(write.all,false,userId+' all');
  assert.deepEqual(write.personnelIds,[own]);
  for(const extra of ['PER-HR-011','PER-HR-015','PER-HR-008','PER-SRC-045']){
   if(extra===own)continue;
   assert.equal(write.personnelIds.includes(extra),false,userId+' must not write '+extra);
  }
  // Team visibility may still include others; registration must not.
  assert.ok(read.personnelIds.includes(own));
 }
});
