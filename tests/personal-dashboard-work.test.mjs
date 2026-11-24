import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { loadMiladDashboardWork } from '../app/lib/milad-dashboard-work.mjs';
import { miladNotificationMuted } from '../app/lib/milad-notification-policy.mjs';
import { routePushNotice } from '../db/push-routing.mjs';

const owner = { id: 'usr-milad-zamani', roleTitle: 'ممیز جامع سامانه', displayName: 'مدیر مصنوعی' };

test('only Milad misses these batch and material notices, and previously queued Web Push also stops', async () => {
  const muted = [
    { targetView: 'transfer', dedupeKey: 'quality-review-q-' + owner.id },
    { targetView: 'transfer', title: 'بچ منتظر تأیید QC' },
    { targetView: 'transfer', dedupeKey: 'quality-receive-q-' + owner.id },
    { targetView: 'transfer', title: 'بچ آمادهٔ تحویل' },
    { targetView: 'injection-materials', dedupeKey: 'injection-material:requested:r:' + owner.id },
    { targetView: 'injection-materials', dedupeKey: 'injection-material:approved:r:' + owner.id },
  ];
  for (const notice of muted) {
    assert.equal(miladNotificationMuted(owner.id, notice), true);
    assert.equal(miladNotificationMuted('other', notice), false);
  }
  for (const notice of [
    { targetView: 'purchase', title: 'خرید آماده تحویل به انبار', dedupeKey: 'purchase-receive-p-' + owner.id },
    { targetView: 'transfer', title: 'محموله منتظر دریافت', dedupeKey: 'transfer-dispatched-t-' + owner.id },
    { targetView: 'leave', title: 'درخواست اضافه‌کاری', dedupeKey: 'work-final-r:' + owner.id },
    { targetView: 'chat', title: 'بچ آمادهٔ تحویل', dedupeKey: 'task-mention:chat:c:m:' + owner.id },
    { targetView: 'injection-materials', dedupeKey: 'injection-material:delivered:r:' + owner.id },
  ]) assert.equal(miladNotificationMuted(owner.id, notice), false);
  const db = { prepare: () => ({ bind: () => ({ first: async () => ({ id: 'q' }) }) }) };
  const can = async () => true;
  const batch = { targetView: 'transfer', targetRecordType: 'quality-release', targetRecordId: 'q', dedupeKey: 'quality-receive-q-' + owner.id };
  assert.equal(await routePushNotice(db, owner, batch, can), null);
  assert.ok(await routePushNotice(db, { id: 'other' }, { ...batch, dedupeKey: 'quality-receive-q-other' }, can));
});

test('personal counts follow assignment, membership and current HR decision authority', async t => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const migrations = new URL('../drizzle/', import.meta.url);
  for (const name of readdirSync(migrations).filter(x => /^\d{4}_.+\.sql$/.test(x)).sort()) {
    sqlite.exec(readFileSync(new URL(name, migrations), 'utf8'));
  }
  sqlite.exec(
    "INSERT INTO factory_users (id,username,display_name,role_title,is_active) VALUES ('usr-milad-zamani','test-owner','Fixture','fixture-role',1);" +
    "INSERT INTO role_permissions (id,role_title,view_id,can_view,can_approve) VALUES ('owner-leave','fixture-role','leave',1,1);" +
    "INSERT INTO personnel (id,personnel_no,full_name,is_active) VALUES ('PER-75fb7cb1-b','1','Fixture manager',1),('staff','2','Fixture staff',1);" +
    "INSERT INTO tasks (id,title,assignee_user_id,due_date,created_by_user_id,created_by_name) VALUES ('mine','Mine','usr-milad-zamani','2020-01-01','other','Other'),('tracked','Tracked','other','','usr-milad-zamani','Owner');" +
    "INSERT INTO task_projects (id,title,owner_user_id,created_by_user_id,created_by_name) VALUES ('pr','Project','usr-milad-zamani','usr-milad-zamani','Owner');" +
    "INSERT INTO task_project_members (project_id,user_id,role,added_by_user_id) VALUES ('pr','usr-milad-zamani','owner','usr-milad-zamani');" +
    "INSERT INTO conversations (id,type,created_by_user_id,created_by_name) VALUES ('our-room','group','other','Other'),('closed-room','group','other','Other');" +
    "INSERT INTO conversation_members (id,conversation_id,user_id) VALUES ('ours','our-room','usr-milad-zamani');" +
    "INSERT INTO conversation_messages (id,conversation_id,sender_user_id,sender_name,body) VALUES ('live-msg','our-room','other','Other','Message'),('old-msg','closed-room','other','Other','Message');" +
    "INSERT INTO task_mentions (id,user_id,actor_user_id,actor_name,source,conversation_id,message_id) VALUES ('live-mention','usr-milad-zamani','other','Other','chat','our-room','live-msg'),('old-mention','usr-milad-zamani','other','Other','chat','closed-room','old-msg');" +
    "INSERT INTO personnel_leaves (id,personnel_id,personnel_name,leave_type,leave_date,status,created_by_user_id,created_by_name) VALUES ('manager-l','PER-75fb7cb1-b','Fixture manager','day','1405/09/01','pending_manager','other','Other'),('staff-l','staff','Fixture staff','day','1405/09/01','pending_manager','other','Other');" +
    "INSERT INTO personnel_work_records(id,personnel_id,personnel_name,work_type,work_date,start_time,end_time,minutes,notes,request_key,created_by_user_id,created_by_name) VALUES ('manager-m','PER-75fb7cb1-b','Fixture manager','mission','1405/09/01','08:00','09:00',60,'','mission','other','Other'),('manager-o','PER-75fb7cb1-b','Fixture manager','overtime','1405/09/02','08:00','09:00',60,'','overtime','other','Other');" +
    "INSERT INTO personnel_work_approvals(work_id,status) VALUES ('manager-m','pending_manager'),('manager-o','registered');");
  const db = {
    prepare(sql) {
      function query(args) {
        return { first: async () => sqlite.prepare(sql).get(...args), all: async () => ({ results: sqlite.prepare(sql).all(...args) }) };
      }
      return { ...query([]), bind: (...args) => query(args) };
    }
  };
  const can = (scope) => ['dashboard:tasks', 'chat', 'leave'].includes(scope);
  const result = await loadMiladDashboardWork(db, owner, can);
  assert.equal(result.tasks.count, 1);
  assert.equal(result.tasks.overdue, 1);
  assert.deepEqual(result.tasks.items.map(row => row.href), ['/?view=tasks&taskId=mine']);
  assert.equal(result.projects.count, 1);
  assert.equal(result.mentions.count, 1);
  assert.deepEqual(result.mentions.items.map(row => row.href), ['/?view=chat&conversationId=our-room&messageId=live-msg']);
  assert.equal(result.decisions.count, 2);
  assert.deepEqual(result.decisions.items.map(row => row.id).sort(), ['manager-l','manager-m']);
  assert.deepEqual(result.decisions.items.map(row => row.href).sort(), ['/?view=leave&task=manager-l&section=leaves','/?view=leave&task=manager-m&section=work']);
  sqlite.exec("UPDATE personnel_leaves SET status='registered' WHERE id='manager-l'; DELETE FROM conversation_members; UPDATE role_permissions SET can_approve=0 WHERE id='owner-leave'");
  const after = await loadMiladDashboardWork(db, owner, can);
  assert.equal(after.mentions.count, 0);
  assert.equal(after.decisions.count, 0);
  const denied = await loadMiladDashboardWork(db, owner, ()=>false);
  assert.equal(denied.tasks.count, null);
  assert.equal(denied.mentions.count, null);
  assert.equal(denied.projects, null);
  assert.equal(denied.decisions.count, null);
});
