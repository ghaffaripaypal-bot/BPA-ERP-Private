import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyApprovalFixture} from './fixtures/daily-approval-auth-api.mjs';

test('factory manager with chat record may start, reopen and message only an active direct room',async t=>{
  const f=await dailyApprovalFixture();
  t.after(()=>f.close());
  const db=f.db.database, role='مدیر کارخانه', id=f.actors.staff;
  db.prepare('UPDATE factory_users SET role_title=? WHERE id=?').run(role,id);
  for(const scope of ['chat','factory-manager','admin:system-owner']){
    db.prepare('DELETE FROM role_permissions WHERE role_title=? AND view_id=?').run(role,scope);
    db.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,?,1,0)').run('SIM-'+scope,role,scope,Number(scope==='chat'));
  }
  const call=body=>f.chat.POST(new Request('http://local/api/chat',{method:'POST',headers:{cookie:'bpa_session=DAILY-SESSION-staff','content-type':'application/json'},body:JSON.stringify(body)}));
  const direct={action:'create-direct',otherUserId:f.actors.owner};
  const response=await call(direct);
  assert.equal(response.status,200,await response.clone().text());
  const {conversationId}=await response.json();assert.ok(conversationId);
  assert.equal((await (await call(direct)).json()).conversationId,conversationId);
  assert.equal((await call({action:'send',conversationId,body:'synthetic message'})).status,200);
  for(const type of ['group','channel']) assert.equal((await call({action:'create-space',type,title:'synthetic'})).status,403);
  assert.equal((await call({action:'send',conversationId:'not-a-member',body:'synthetic'})).status,403);
  db.prepare("INSERT INTO conversations(id,type,title,created_by_user_id,created_by_name) VALUES('SIM-GROUP','group','synthetic',?,'synthetic')").run(id);
  db.prepare("INSERT INTO conversation_members(id,conversation_id,user_id,role) VALUES('SIM-M','SIM-GROUP',?,'owner')").run(id);
  assert.equal((await call({action:'send',conversationId:'SIM-GROUP',body:'denied'})).status,403);
  db.prepare('UPDATE conversations SET is_active=0 WHERE id=?').run(conversationId);
  assert.equal((await call({action:'send',conversationId,body:'denied'})).status,403);
  db.prepare('UPDATE conversations SET is_active=1 WHERE id=?').run(conversationId);
  const addOverride=(view,record)=>db.prepare('INSERT OR REPLACE INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES(?,?,?,?,0,0,?)').run(id,'chat',view,record,f.actors.owner);
  addOverride(1,0);
  assert.equal((await call(direct)).status,403);
  assert.equal((await call({action:'send',conversationId,body:'denied'})).status,403);
  addOverride(0,1);assert.equal((await call(direct)).status,403);
  assert.equal(db.prepare('SELECT count(*) n FROM conversation_messages WHERE conversation_id=?').get(conversationId).n,1);
});
