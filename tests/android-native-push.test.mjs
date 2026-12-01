import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { nativeNoticeDestination } from '../app/lib/native-notice-kinds.ts';
import { collectNativeWork, deliverNativeWork, nativeDevice, removeNativeDevice, resolveNativeEvent,
  queueNativeSelfTest, renewNativeDevice, saveNativeDevice, validNativeId, validNativeToken } from '../db/android-push-store.mjs';

const installationId = '0a93d2b0-0000-4000-8000-000000000001';
const task = { key: 'task-assigned:TASK-1:reviewer', category: 'action', target: '/?view=tasks&taskId=TASK-1' };
const approval = { key: 'work-final:WORK-1:reviewer', category: 'approval', target: '/?view=leave&task=WORK-1&section=work' };
const token = 'device_token_for_test_only123';

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER NOT NULL);
    CREATE TABLE app_sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,revoked_at TEXT NOT NULL,expires_at TEXT NOT NULL);
    INSERT INTO factory_users VALUES('reviewer',1),('outsider',1);
    INSERT INTO app_sessions VALUES('session1','reviewer','','2099-01-01'),
      ('session2','reviewer','','2099-01-01'),('other','outsider','','2099-01-01');`);
  for (const migration of ['0078_web_push', '0154_android_push']) {
    sql.exec(readFileSync(new URL(`../drizzle/${migration}.sql`, import.meta.url), 'utf8'));
  }
  const db = {
    prepare(source) {
      const statement = sql.prepare(source);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() { return statement.get(...args) ?? null; },
        async all() { return { results: statement.all(...args) }; },
        async run() { return statement.run(...args); },
        runInBatch() { return statement.run(...args); }
      };
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.runInBatch());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }
  };
  const save = (overrides = {}) => saveNativeDevice(db, { installationId, token,
    userId: 'reviewer', sessionId: 'session1', baseline: [], now: 1000, ...overrides });
  return { sql, db, save };
}

test('a device can test one existing notice without duplicating ordinary receipts', async t => {
  const { sql, db, save } = fixture(t);
  const first = await save({ baseline: [task] });
  const otherInstallation = '0a93d2b0-0000-4000-8000-000000000002';
  await save({ installationId: otherInstallation, token: token + 'other', sessionId: 'session2' });
  const request = { installationId, userId: 'reviewer', sessionId: 'session1', notices: [task], now: 1000 };
  assert.equal(await queueNativeSelfTest(db, { ...request, sessionId: 'session2' }), null);
  assert.equal(await queueNativeSelfTest(db, { ...request, notices: [{ ...task, target: '/?view=tasks' }] }), null);
  const requests = await Promise.all([queueNativeSelfTest(db, request), queueNativeSelfTest(db, request)]);
  assert.equal(requests.filter(Boolean).length, 1);
  const receipt = requests.find(Boolean);
  assert.ok(validNativeId(receipt.id));
  assert.equal(await queueNativeSelfTest(db, { ...request, installationId: otherInstallation, sessionId: 'session2' }), null);
  const sent = [];
  const candidates = async (userId, options) => userId === 'reviewer' && options?.selfTest ? [task] : [];
  await deliverNativeWork(db, { send: async (...args) => sent.push(args), candidates, now: 1100 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], token);
  assert.deepEqual(sent[0][1], { eventId: receipt.id, bindingId: first.id, category: 'action' });
  assert.equal(await resolveNativeEvent(db, receipt.id, 'reviewer', candidates, 1200, 'session1'), task.target);
  assert.equal(await resolveNativeEvent(db, receipt.id, 'reviewer', candidates, 1200, 'session2'), null);
  assert.equal(await resolveNativeEvent(db, receipt.id, 'reviewer', async () => [], 1200, 'session1'), null);
  assert.equal(sql.prepare('SELECT status FROM android_push_events WHERE notice_key=?').get(task.key).status, 'suppressed');
});

test('an Android test expires on session rotation and a transient failure is attempted once', async t => {
  const { sql, db, save } = fixture(t);
  await save();
  const request = { installationId, userId: 'reviewer', sessionId: 'session1', notices: [task], now: 1000 };
  const outdated = await queueNativeSelfTest(db, request);
  await renewNativeDevice(db, { installationId, token, userId: 'reviewer', sessionId: 'session2' });
  let attempts = 0;
  const send = async () => { attempts++; throw new Error('transport failure'); };
  const candidates = async () => [task];
  await deliverNativeWork(db, { send, candidates, now: 2000 });
  assert.equal(attempts, 0);
  assert.equal(sql.prepare('SELECT status FROM android_push_events WHERE id=?').get(outdated.id).status, 'expired');
  const current = await queueNativeSelfTest(db, { ...request, sessionId: 'session2', now: 601001 });
  await deliverNativeWork(db, { send, candidates, now: 602000 });
  await deliverNativeWork(db, { send, candidates, now: 720000 });
  assert.equal(attempts, 1);
  assert.deepEqual({ ...sql.prepare('SELECT status,attempts FROM android_push_events WHERE id=?').get(current.id) },
    { status: 'failed', attempts: 1 });
  const revokedWhileChecking = await queueNativeSelfTest(db, { ...request, sessionId: 'session2', now: 1201002 });
  await deliverNativeWork(db, { send, now: 1202000, candidates: async () => {
    sql.exec("UPDATE app_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE id='session2'");
    return [task];
  } });
  assert.equal(attempts, 1);
  assert.equal(sql.prepare('SELECT status FROM android_push_events WHERE id=?').get(revokedWhileChecking.id).status, 'expired');
});

test('native migrations mirror exactly and validate device data', () => {
  const left = new URL('../drizzle/0154_android_push.sql', import.meta.url);
  const right = new URL('../deployment/node-host/release-migrations/0154_android_push.sql', import.meta.url);
  assert.deepEqual(readFileSync(left), readFileSync(right));
  const categories = new URL('../drizzle/0155_android_push_category_preferences.sql', import.meta.url);
  const hostCategories = new URL('../deployment/node-host/release-migrations/0155_android_push_category_preferences.sql', import.meta.url);
  assert.deepEqual(readFileSync(categories), readFileSync(hostCategories));
  assert.equal(validNativeId(installationId), true);
  assert.equal(validNativeId('https://outside.invalid'), false);
  assert.equal(validNativeToken(token), true);
  assert.equal(validNativeToken('Bearer some credentials'), false);
});

test('real SQLite suppresses existing notices and sends only opaque task and approval envelopes', async t => {
  const { sql, db, save } = fixture(t);
  const baseline = { ...task, key: 'task-assigned:EXISTING:reviewer' };
  const device = await save({ baseline: [baseline] });
  const candidateRows = [baseline, task, approval];
  await collectNativeWork(db, 'reviewer', candidateRows, 2000);
  await collectNativeWork(db, 'reviewer', candidateRows, 2001);
  const found = [];
  const send = async (actual, payload, ttl) => found.push({ actual, payload, ttl });
  const candidates = async id => id === 'reviewer' ? candidateRows : [];
  await deliverNativeWork(db, { now: 3000, candidates, send });
  await deliverNativeWork(db, { now: 3001, candidates, send });
  assert.equal(found.length, 2);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM android_push_events WHERE status='suppressed'").get().n, 1);
  for (const [actual, notice] of found.map((item, i) => [item, [task, approval][i]])) {
    assert.equal(actual.actual, token);
    assert.deepEqual(Object.keys(actual.payload).sort(), ['bindingId', 'category', 'eventId']);
    assert.equal(actual.payload.bindingId, device.id);
    assert.equal(actual.payload.category, notice.category);
    assert.equal(actual.ttl, 3600);
    assert.equal(await resolveNativeEvent(db, actual.payload.eventId, 'reviewer', candidates, 3002), notice.target);
    assert.equal(await resolveNativeEvent(db, actual.payload.eventId, 'outsider', candidates, 3002), null);
  }
});

test('permission loss before delivery, category preference and logout disarm queued work', async t => {
  const { sql, db, save } = fixture(t);
  await save();
  await collectNativeWork(db, 'reviewer', [task, approval], 2000);
  sql.exec("INSERT INTO push_preferences(user_id,approval) VALUES ('reviewer',0)");
  const send = async () => assert.fail('Should not deliver after losing permission or disabling category');
  await deliverNativeWork(db, { now: 3000, candidates: async () => [approval], send });
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM android_push_events WHERE status='expired'").get().n, 2);
  sql.exec("DELETE FROM app_sessions WHERE id='session1'");
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM android_push_devices').get().n, 0);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM android_push_events').get().n, 0);
});

test('fresh same-account login preserves pending taps, account switch revokes them, and tokens are exclusive', async t => {
  const { sql, db, save } = fixture(t);
  const original = await save();
  await collectNativeWork(db, 'reviewer', [task], 2000);
  const bound = await save({ sessionId: 'session2' });
  assert.equal(bound.id, original.id);
  assert.equal(await nativeDevice(db, installationId, 'reviewer', 'session1'), null);
  await removeNativeDevice(db, installationId, 'reviewer', 'session1');
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM android_push_devices').get().n, 1);
  await assert.rejects(save({ installationId: crypto.randomUUID(), userId: 'outsider', sessionId: 'other' }),
    /UNIQUE constraint failed/);
  const other = await save({ userId: 'outsider', sessionId: 'other' });
  assert.notEqual(other.id, original.id);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM android_push_events').get().n, 0);
  assert.ok(await nativeDevice(db, installationId, 'outsider', 'other'));
});

test('FCM rejections, revoked sessions, retry and transient failure remain distinct', async t => {
  const { sql, db, save } = fixture(t);
  await save();
  await collectNativeWork(db, 'reviewer', [task], 2000);
  const candidates = async () => [task];
  await deliverNativeWork(db, { now: 3000, candidates, send: async () => { throw new Error('configured mock failure'); } });
  assert.equal(sql.prepare('SELECT status,retry_at FROM android_push_events').get().status, 'pending');
  const retry = sql.prepare('SELECT retry_at FROM android_push_events').get().retry_at;
  await deliverNativeWork(db, { now: retry, candidates,
    send: async actual => { throw Object.assign(new Error('FCM_UNREGISTERED'), { code: 'FCM_UNREGISTERED', token: actual }); } });
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM android_push_devices').get().n, 0);
});

test('canonical Liara routes enforce session/origin and resolve actual task and approval records', async t => {
  const { mkdtemp, rm, copyFile, readdir } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join, dirname, resolve, basename } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const { buildLiaraApplicationBundles } = await import('../scripts/lib/liara-application-bundles.mjs');
  const stage = await mkdtemp(join(tmpdir(), 'bpa-native-push-test-'));
  const sql = new DatabaseSync(':memory:');
  t.after(async () => {
    sql.close();
    assert.equal(dirname(stage), resolve(tmpdir()));
    assert.match(basename(stage), /^bpa-native-push-test-/);
    await rm(stage, { recursive: true, force: true });
  });
  const dir = new URL('../drizzle/', import.meta.url);
  for (const file of (await readdir(dir)).filter(file => /^\d{4}_.+\.sql$/.test(file)).sort()) {
    sql.exec(readFileSync(new URL(file, dir), 'utf8'));
  }
  sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES
    ('usr-milad-zamani','reviewer','مدیر نمونه','مدیر کارخانه',1),
    ('owner-test','owner-test','همکار نمونه','اپراتور',1);
  INSERT INTO app_sessions(id,user_id,expires_at) VALUES
    ('session-reviewer','usr-milad-zamani','2099-01-01'),('session-owner','owner-test','2099-01-01');
  INSERT INTO role_permissions(id,role_title,view_id,can_view,can_approve) VALUES
    ('r-task','مدیر کارخانه','tasks',1,0),('r-dash','مدیر کارخانه','dashboard:tasks',1,0),('r-buy','مدیر کارخانه','purchase',1,1)
    ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_approve=excluded.can_approve;`);
  const db = {
    prepare(source) {
      const statement = sql.prepare(source);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() { return statement.get(...args) ?? null; },
        async all() { return { results: statement.all(...args) }; },
        async run() { return { meta: { changes: statement.run(...args).changes } }; },
        runInBatch() { return statement.run(...args); }
      };
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.runInBatch());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }
  };
  await copyFile(new URL('../deployment/node-host/environment.mjs', import.meta.url), join(stage, 'environment.mjs'));
  await buildLiaraApplicationBundles({ root: process.cwd(), stage });
  const { env } = await import(pathToFileURL(join(stage, 'environment.mjs')).href);
  env.DB = db;
  env.BPA_ANDROID_PUSH_ENABLED = '1';
  const { routes } = await import(pathToFileURL(join(stage, 'routes.mjs')).href);
  const { applicationJobs } = await import(pathToFileURL(join(stage, 'application-jobs.mjs')).href);
  const registration = routes['/api/native-push/registration'];
  const destination = routes['/api/native-push/destination'];
  const origin = 'https://erp.evotecmed.com';
  const endpoint = origin + '/api/native-push/registration';
  const payload = JSON.stringify({ installationId, token, enable: true });
  const request = ({ host = origin, session = 'session-reviewer', method = 'POST' } = {}) => new Request(endpoint, {
    method, headers: { origin: host, cookie: session ? 'bpa_session=' + session : '', 'content-type': 'application/json' }, body: payload
  });
  assert.equal((await registration.POST(request({ session: '' }))).status, 401);
  assert.equal((await registration.POST(request({ host: 'https://adversary.invalid' }))).status, 403);
  const registered = await registration.POST(request());
  assert.equal(registered.status, 200, await registered.clone().text());
  assert.match(registered.headers.get('cache-control'), /no-store/);
  sql.exec(`INSERT INTO tasks(id,title,status,assignee_user_id,created_by_user_id,created_by_name)
    VALUES('TASK-SAMPLE','وظیفه آزمایشی','todo','usr-milad-zamani','owner-test','آزمون');
  INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
    VALUES('NOTICE-T','task-assigned:TASK-SAMPLE:usr-milad-zamani','usr-milad-zamani','عنوان خصوصی','متن خصوصی','tasks');
  INSERT INTO purchase_requests(id,request_no,requested_by_user_id,requested_by_name,status,subject)
    VALUES('BUY-SAMPLE','BUY-SAMPLE','owner-test','کاربر نمونه','pending','موضوع خصوصی');
  INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
    VALUES('NOTICE-A','purchase-approve-BUY-SAMPLE-usr-milad-zamani','usr-milad-zamani','عنوان خصوصی','متن خصوصی','purchase');`);
  const sent = [];
  await applicationJobs.runNativePushCycle(db, async (_token, data) => sent.push(data));
  assert.deepEqual(sent.map(item => item.category).sort(), ['action', 'approval']);
  const getNotice = (eventId, session = 'session-reviewer') => destination.GET(new Request(
    origin + '/api/native-push/destination?eventId=' + eventId,
    { headers: session ? { cookie: 'bpa_session=' + session } : {} }));
  for (const data of sent) {
    assert.equal((await getNotice(data.eventId, '')).status, 401);
    assert.equal((await getNotice(data.eventId, 'session-owner')).status, 404);
    const response = await getNotice(data.eventId);
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).target, data.category === 'action'
      ? '/?view=tasks&taskId=TASK-SAMPLE' : '/?view=purchase&request=BUY-SAMPLE');
  }
  sql.exec(`UPDATE user_notifications SET is_read=1, read_at=CURRENT_TIMESTAMP WHERE id IN ('NOTICE-T','NOTICE-A');
  INSERT INTO tasks(id,title,status,assignee_user_id,created_by_user_id,created_by_name)
    VALUES('TASK-ALREADY-READ','وظیفه خوانده‌شده','todo','usr-milad-zamani','owner-test','آزمون');
  INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,is_read,read_at)
    VALUES('NOTICE-READ','task-assigned:TASK-ALREADY-READ:usr-milad-zamani','usr-milad-zamani','عنوان خصوصی','متن خصوصی','tasks',1,CURRENT_TIMESTAMP);`);
  await applicationJobs.runNativePushCycle(db, async () => assert.fail('Opening after inbox read must not requeue a read notice'));
  assert.equal(sql.prepare('SELECT COUNT(*) count FROM android_push_events').get().count, 2);
  for (const data of sent) {
    const response = await getNotice(data.eventId);
    assert.equal(response.status, 200, 'Reading the inbox before Android opens a sent event must preserve its authorized target');
    assert.equal((await response.json()).target, data.category === 'action'
      ? '/?view=tasks&taskId=TASK-SAMPLE' : '/?view=purchase&request=BUY-SAMPLE');
  }
  const selfTest = routes['/api/native-push/self-test'];
  const testRequest = ({ session = 'session-reviewer', host = origin, device = installationId } = {}) => new Request(
    origin + '/api/native-push/self-test', { method: 'POST', headers: { origin: host, cookie: 'bpa_session=' + session },
      body: JSON.stringify({ installationId: device }) });
  assert.equal((await selfTest.POST(testRequest({ session: '' }))).status, 401);
  assert.equal((await selfTest.POST(testRequest({ session: 'session-owner' }))).status, 403);
  assert.equal((await selfTest.POST(testRequest())).status, 403, 'The account ID alone does not grant this test');
  sql.exec(`UPDATE factory_users SET role_title='ممیز جامع سامانه' WHERE id='usr-milad-zamani';
    INSERT INTO role_permissions(id,role_title,view_id,can_view,can_approve) VALUES
    ('self-owner','ممیز جامع سامانه','admin:system-owner',1,0),('self-buy','ممیز جامع سامانه','purchase',1,1)
    ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_approve=excluded.can_approve;`);
  assert.equal((await selfTest.POST(testRequest({ host: 'https://outside.invalid' }))).status, 403);
  assert.equal((await selfTest.POST(testRequest({ device: '0a93d2b0-0000-4000-8000-000000000003' }))).status, 409);
  const queued = await selfTest.POST(testRequest());
  assert.equal(queued.status, 202, await queued.clone().text());
  const testId = (await queued.json()).eventId;
  assert.ok(validNativeId(testId));
  assert.equal((await selfTest.POST(testRequest())).status, 409);
  const selfNotifications = [];
  await applicationJobs.runNativePushCycle(db, async (_token, data) => selfNotifications.push(data));
  assert.deepEqual(selfNotifications.map(n => [n.eventId, n.category]), [[testId, 'approval']]);
  assert.equal((await (await getNotice(testId)).json()).target, '/?view=purchase&request=BUY-SAMPLE');
  sql.exec("UPDATE factory_users SET role_title='مدیر کارخانه' WHERE id='usr-milad-zamani'");
  assert.equal((await getNotice(testId)).status, 404, 'The test tap rechecks owner authorization');
  sql.exec("UPDATE tasks SET assignee_user_id='owner-test' WHERE id='TASK-SAMPLE';UPDATE purchase_requests SET status='approved' WHERE id='BUY-SAMPLE'");
  for (const data of sent) assert.equal((await getNotice(data.eventId)).status, 404);
  const categoryKinds = ['daily-submission','daily-discussion','direct-message','group-mention',
    'daily-overdue','purchase-delay','assigned-discrepancy','task-followup'];
  const settings = session => registration.GET(new Request(endpoint, {headers:{cookie:'bpa_session='+session}}));
  sql.exec(`CREATE TABLE IF NOT EXISTS host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO host_schema_updates VALUES('0155-android-push-category-preferences','2020-01-01 00:00:00');`);
  const ownerSettings = (await (await settings('session-reviewer')).json()).categoryPreferences;
  const outsiderSettings = (await (await settings('session-owner')).json()).categoryPreferences;
  assert.deepEqual(Object.keys(ownerSettings).sort(), [...categoryKinds].sort());
  assert.ok(Object.values(ownerSettings).every(Boolean), 'existing owner opt-in adds the explicitly enabled categories at rollout');
  assert.ok(Object.values(outsiderSettings).every(value => !value), 'other accounts must opt in individually');
  const preferenceRequest = (choices, host=origin) => new Request(endpoint, {method:'POST',
    headers:{cookie:'bpa_session=session-reviewer',origin:host,'content-type':'application/json'},
    body:JSON.stringify({categoryPreferences:choices})});
  assert.equal((await registration.POST(preferenceRequest(ownerSettings,'https://outside.invalid'))).status,403);
  assert.equal((await registration.POST(preferenceRequest({'direct-message':true}))).status,400);

  const {tehranDay} = await import('../app/lib/daily-work-report.mjs');
  const currentDay=tehranDay();
  const delaySince=new Date(Date.now()-12*86400000).toISOString().slice(0,19).replace('T',' ');
  const publicOwner='usr-milad-zamani';
  const reportId='DWR-owner-test-'+currentDay;
  sql.exec(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record) VALUES
    ('r-chat','مدیر کارخانه','chat',1,1),('r-daily','مدیر کارخانه','daily-reports',1,1),
    ('r-ncr','مدیر کارخانه','nonconformities',1,1)
    ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_record=1;
    INSERT INTO push_preferences(user_id,action) VALUES ('${publicOwner}',0)
      ON CONFLICT(user_id) DO UPDATE SET action=0;
    INSERT INTO daily_work_reports(id,user_id,report_date,author_name,author_role,recipient_user_id,status,submitted_at,last_request_id,request_hash,created_at,updated_at)
      VALUES('${reportId}','owner-test','${currentDay}','آزمون','آزمون','${publicOwner}','submitted',CURRENT_TIMESTAMP,'R','H',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
    INSERT INTO daily_report_approvals(report_id,approved_by,approved_at) VALUES('${reportId}','${publicOwner}',CURRENT_TIMESTAMP);
    INSERT INTO daily_report_messages(id,report_id,sender_user_id,sender_name,body,request_hash,created_at)
      VALUES('DR-REPLY','${reportId}','owner-test','آزمون','متن خصوصی','M',CURRENT_TIMESTAMP);
    INSERT INTO factory_users(id,username,display_name,role_title,is_active)
      VALUES('REPORT-MISSING','missing','آزمون','اپراتور',1);
    INSERT INTO daily_report_workdays(user_id,report_date,is_required,deadline_at,configured_by,configured_at)
      VALUES('REPORT-MISSING','${currentDay}',1,DATETIME('now','-1 hour'),'${publicOwner}',CURRENT_TIMESTAMP);
    INSERT INTO daily_report_breaches(id,user_id,report_date,deadline_at,detected_at)
      VALUES('REPORT-BREACH','REPORT-MISSING','${currentDay}',DATETIME('now','-1 hour'),CURRENT_TIMESTAMP);
    INSERT INTO conversations(id,type,created_by_user_id,created_by_name) VALUES
      ('CHAT-DIRECT','direct','owner-test','آزمون'),('CHAT-GROUP','group','owner-test','آزمون'),
      ('CHAT-NONMEMBER','direct','owner-test','آزمون'),('CHAT-TASK','task','owner-test','آزمون');
    INSERT INTO conversation_members(id,conversation_id,user_id) VALUES
      ('CM-1','CHAT-DIRECT','${publicOwner}'),('CM-2','CHAT-GROUP','${publicOwner}'),('CM-TASK','CHAT-TASK','${publicOwner}');
    INSERT INTO conversation_messages(id,conversation_id,sender_user_id,sender_name,body) VALUES
      ('CHAT-DM','CHAT-DIRECT','owner-test','آزمون','محتوای شخصی'),
      ('CHAT-PING','CHAT-GROUP','owner-test','آزمون','گروه خصوصی'),
      ('CHAT-FORBIDDEN','CHAT-NONMEMBER','owner-test','آزمون','عضو خارج از دامنه'),
      ('CHAT-MUTED','CHAT-DIRECT','owner-test','آزمون','گزینهٔ خاموش'),
      ('CHAT-TASK-PLAIN','CHAT-TASK','owner-test','آزمون','پاسخ'),('CHAT-TASK-MENTION','CHAT-TASK','owner-test','آزمون','منشن');
    INSERT INTO task_mentions(id,user_id,actor_user_id,actor_name,source,conversation_id,message_id)
      VALUES('CHAT-MENTION','${publicOwner}','owner-test','آزمون','chat','CHAT-GROUP','CHAT-PING'),('TASK-MENTION','${publicOwner}','owner-test','آزمون','chat','CHAT-TASK','CHAT-TASK-MENTION');
    INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,status,assigned_to_user_id,created_by_user_id,created_by_name)
      VALUES('NCR-SAMPLE','NCR-SAMPLE','I','RELEASE','عنوان خصوصی','rework_assigned','${publicOwner}','owner-test','آزمون');
    INSERT INTO purchase_requests(id,request_no,requested_by_user_id,requested_by_name,status,subject,approved_at,approved_by_user_id)
      VALUES('BUY-STAGE','BUY-STAGE','owner-test','آزمون','approved','کالای خصوصی','${delaySince}','${publicOwner}');
    INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,before_data,after_data,created_by_user_id,created_by_name,created_at)
      VALUES('BUY-EPISODE','BUY-STAGE','BUY-STAGE','approve','{"status":"pending"}','{"status":"approved","decisionAuthorized":1}','${publicOwner}','آزمون','${delaySince}');
    INSERT INTO tasks(id,title,status,assignee_user_id,created_by_user_id,created_by_name,due_date)
      VALUES('TASK-FOLLOW-UP','موعد خصوصی','todo','${publicOwner}','owner-test','آزمون','${currentDay}');
    UPDATE tasks SET conversation_id='CHAT-TASK' WHERE id='TASK-FOLLOW-UP';
    INSERT INTO task_reminders(id,dedupe_key,user_id,task_id,kind,level,detail)
      VALUES('TASK-REMIND','due:TASK-FOLLOW-UP:${currentDay}:${publicOwner}','${publicOwner}','TASK-FOLLOW-UP','due',0,'شرح خصوصی');
    INSERT INTO task_reports(id,task_id,author_user_id,author_name,body,report_date) VALUES
      ('TASK-REPORT-OWN','TASK-FOLLOW-UP','${publicOwner}','آزمون','گزارش خصوصی','${currentDay}'),
      ('TASK-REPORT-REPLY','TASK-FOLLOW-UP','owner-test','آزمون','پاسخ خصوصی','${currentDay}');
    INSERT INTO task_report_replies(report_id,parent_report_id,task_id)
      VALUES('TASK-REPORT-REPLY','TASK-REPORT-OWN','TASK-FOLLOW-UP');`);
  const inbox = sql.prepare('INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES(?,?,?,?,?,?)');
  const noticeRows = [
    ['A-SUBMIT','daily-report:'+reportId+':'+publicOwner,'daily-reports'],
    ['A-REPORT-REPLY','daily-report-message:'+reportId+':DR-REPLY','daily-reports'],
    ['A-DIGEST','daily-report-breaches:'+currentDay,'daily-reports'],
    ['A-DM','chat-room:CHAT-DIRECT:CHAT-DM:'+publicOwner,'chat'],
    ['A-PING','task-mention:chat:CHAT-GROUP:CHAT-PING:'+publicOwner,'chat'],
    ['A-FORBIDDEN','chat-room:CHAT-NONMEMBER:CHAT-FORBIDDEN:'+publicOwner,'chat'],
    ['A-TASK-PLAIN','chat-room:CHAT-TASK:CHAT-TASK-PLAIN:'+publicOwner,'chat'],
    ['A-TASK-REGULAR','chat-room:CHAT-TASK:CHAT-TASK-MENTION:'+publicOwner,'chat'],
    ['A-TASK-MENTION','task-mention:chat:CHAT-TASK:CHAT-TASK-MENTION:'+publicOwner,'chat'],
    ['A-STAGE','purchase-stage:BUY-STAGE:BUY-EPISODE:manager:1:'+publicOwner,'purchase'],
    ['A-NCR','ncr-assigned:NCR-SAMPLE:'+publicOwner,'nonconformities'],
    ['A-COMMENT','task-report-reply:TASK-REPORT-REPLY:'+publicOwner,'tasks'],
    ['A-EXCLUDED-QC','quality-review-EXCLUDED-BATCH-'+publicOwner,'transfer'],
    ['A-EXCLUDED-PACK','quality-receive-EXCLUDED-PACK-'+publicOwner,'transfer'],
    ['A-EXCLUDED-MATERIAL','injection-material:requested:EXCLUDED-MATERIAL:'+publicOwner,'injection-materials']
  ];
  for (const [id,key,view] of noticeRows) inbox.run(id,key,publicOwner,'عنوان خصوصی','متن خصوصی',view);
  sql.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at) VALUES(?,?,?,?,?,?,'2019-01-01')")
    .run('A-HISTORICAL','chat-room:CHAT-DIRECT:CHAT-MUTED:'+publicOwner,publicOwner,'قدیمی','خصوصی','chat');
  const extended = [];
  await applicationJobs.runNativePushCycle(db, async (_token, data) => extended.push(data));
  await applicationJobs.runNativePushCycle(db, async (_token, data) => extended.push(data));
  await applicationJobs.runNativePushCycle(db, async (_token, data) => extended.push(data));
  assert.deepEqual([...new Set(extended.map(data => data.kind))].sort(), ['assigned-discrepancy','daily-discussion','daily-overdue','daily-submission','direct-message','group-mention','purchase-delay','task-followup']);
  const targets = [];
  for (const data of extended) {
    assert.deepEqual(Object.keys(data).sort(), ['bindingId','category','eventId','kind']);
    assert.equal(data.category,'action');
    if (data.kind === 'daily-overdue') {
      sql.prepare("UPDATE user_notifications SET is_read=1 WHERE id='A-DIGEST'").run();
    }
    const response = await getNotice(data.eventId);
    assert.equal(response.status,200,await response.clone().text());
    const { target } = await response.json();
    assert.equal(nativeNoticeDestination(target, 'https://erp.example')?.path, target);
    targets.push(target);
    assert.equal((await getNotice(data.eventId, 'session-owner')).status,404);
  }
  assert.deepEqual(targets.sort(), [
    '/?view=daily-reports&task='+reportId, '/?view=daily-reports&task='+reportId,
    '/?view=daily-reports&dailyReportTab=missing&dailyReportDate='+currentDay,
    '/?view=chat&conversationId=CHAT-DIRECT&messageId=CHAT-DM',
    '/?view=chat&conversationId=CHAT-GROUP&messageId=CHAT-PING',
    '/?view=chat&conversationId=CHAT-TASK&messageId=CHAT-TASK-PLAIN',
    '/?view=chat&conversationId=CHAT-TASK&messageId=CHAT-TASK-MENTION',
    '/?view=purchase&request=BUY-STAGE', '/?view=nonconformities&task=NCR-SAMPLE',
    '/?view=tasks&taskId=TASK-FOLLOW-UP', '/?view=tasks&taskId=TASK-FOLLOW-UP&reportId=TASK-REPORT-REPLY'
  ].sort());

  const disableDirect = await registration.POST(preferenceRequest({...ownerSettings,'direct-message':false}));
  assert.equal(disableDirect.status,200,await disableDirect.clone().text());
  assert.equal((await disableDirect.json()).categoryPreferences['direct-message'],false);
  sql.exec(`INSERT INTO conversation_messages(id,conversation_id,sender_user_id,sender_name,body)
    VALUES('CHAT-DISABLED','CHAT-DIRECT','owner-test','آزمون','خاموش');
    UPDATE user_notifications SET is_read=1 WHERE id='A-DM';`);
  inbox.run('A-DISABLED','chat-room:CHAT-DIRECT:CHAT-DISABLED:'+publicOwner,publicOwner,'عنوان','متن','chat');
  await applicationJobs.runNativePushCycle(db, async () => assert.fail('A disabled category and a read notice must not produce another background send'));
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM android_push_events WHERE notice_key LIKE '%CHAT-DISABLED%'").get().n,0);
  const sentDirect = extended.find(({eventId}) => sql.prepare("SELECT 1 FROM android_push_events WHERE id=? AND notice_key LIKE '%:CHAT-DM:%'").get(eventId));
  assert.equal((await getNotice(sentDirect.eventId)).status,200,'disabling a category must not break its already delivered authorized destination');
  sql.exec(`DELETE FROM conversation_members WHERE conversation_id='CHAT-DIRECT' AND user_id='${publicOwner}';`);
  assert.equal((await getNotice(sentDirect.eventId)).status,404,'loss of chat membership removes authorization');
  const extendedReviewId='DRM-REVIEW-SAMPLE';
  const routeFor = session => new Request(endpoint,{method:'POST',headers:{cookie:'bpa_session='+session,
    origin,'content-type':'application/json'},body:JSON.stringify({categoryPreferences:ownerSettings})});
  sql.exec(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record) VALUES
    ('r-operator-report','اپراتور','daily-reports',1,1),('r-operator-purchase','اپراتور','purchase',1,1),
    ('r-operator-buy','اپراتور','purchase:buy',1,1)
    ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_record=1;`);
  const actorDevice = await registration.POST(new Request(endpoint,{method:'POST',
    headers:{cookie:'bpa_session=session-owner',origin,'content-type':'application/json'},
    body:JSON.stringify({enable:true,installationId:crypto.randomUUID(),token:'second_device_test_token_12345'})}));
  assert.equal(actorDevice.status,200,await actorDevice.clone().text());
  const actorBinding=(await actorDevice.json()).bindingId;
  const actorPrefs=await registration.POST(routeFor('session-owner'));
  assert.equal(actorPrefs.status,200,await actorPrefs.clone().text());
  sql.exec(`INSERT INTO daily_report_review_receipts(report_id,request_id,request_hash)
    VALUES('${reportId}','SAMPLE','REVIEW-HASH');
    INSERT INTO daily_report_messages(id,report_id,sender_user_id,sender_name,body,request_hash,created_at)
      VALUES('${extendedReviewId}','${reportId}','${publicOwner}','آزمون','متن خصوصی','M2',CURRENT_TIMESTAMP);
    INSERT INTO purchase_requests(id,request_no,requested_by_user_id,requested_by_name,buyer_user_id,status,subject)
      VALUES('BUY-DISCREPANCY','BUY-DISCREPANCY','${publicOwner}','آزمون','owner-test','partially_received','کالای خصوصی');
    INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,after_data,created_by_user_id,created_by_name)
      VALUES('DISCREPANCY-HISTORY','BUY-DISCREPANCY','BUY-DISCREPANCY','report-receipt-discrepancy',
        '{"receiptDiscrepancyKey":"purchase-receipt-discrepancy:BUY-DISCREPANCY:E1:owner-test"}','${publicOwner}','آزمون');`);
  inbox.run('A-REVIEW','daily-report-review:'+reportId+':SAMPLE','owner-test','عنوان خصوصی','متن خصوصی','daily-reports');
  inbox.run('A-DISCREPANCY','purchase-receipt-discrepancy:BUY-DISCREPANCY:E1:owner-test','owner-test','عنوان خصوصی','متن خصوصی','purchase');
  const forActor = [];
  await applicationJobs.runNativePushCycle(db, async (_token, data) => forActor.push(data));
  const actualActorTargets = [];
  for (const data of forActor) {
    assert.equal(data.bindingId,actorBinding);
    assert.equal((await getNotice(data.eventId)).status,404);
    const response=await getNotice(data.eventId,'session-owner');
    assert.equal(response.status,200,await response.clone().text());
    actualActorTargets.push((await response.json()).target);
  }
  assert.deepEqual(actualActorTargets.sort(),['/?view=daily-reports&task='+reportId,'/?view=purchase&request=BUY-DISCREPANCY'].sort());
  sql.exec(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_approve) VALUES
    ('hr-view-only','اپراتور','leave',1,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_approve=0;
    INSERT INTO personnel(id,personnel_no,full_name) VALUES('HR-REVIEWER','8412','سرپرست آزمایشی'),('HR-SUBJECT','8413','نیروی آزمایشی');
    INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('owner-test','HR-REVIEWER','fixture');
    INSERT INTO personnel_supervision_overrides(personnel_id,acting_supervisor_user_id,revision,updated_by_user_id)
      VALUES('HR-SUBJECT','owner-test',1,'usr-milad-zamani');
    INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_date,status,created_by_user_id,created_by_name)
      VALUES('LEAVE-HR-REVIEW','HR-SUBJECT','نیروی آزمایشی','daily','1405/07/20','pending_supervisor','usr-milad-zamani','آزمون');`);
  inbox.run('HR-NOTICE','leave-review:LEAVE-HR-REVIEW:owner-test','owner-test','عنوان خصوصی','متن خصوصی','leave');
  const firstReviewNotices=[];
  await applicationJobs.runNativePushCycle(db, async (_token, data) => firstReviewNotices.push(data));
  assert.equal(firstReviewNotices.length,1);
  assert.equal(firstReviewNotices[0].bindingId,actorBinding);
  assert.equal(firstReviewNotices[0].category,'approval');
  const hrEvent=firstReviewNotices[0].eventId;
  assert.equal((await(await getNotice(hrEvent,'session-owner')).json()).target,'/?view=leave&task=LEAVE-HR-REVIEW&section=leaves');
  assert.equal((await getNotice(hrEvent)).status,404);
  sql.exec("UPDATE personnel_supervision_overrides SET acting_supervisor_user_id=NULL,revision=2 WHERE personnel_id='HR-SUBJECT'");
  assert.equal((await getNotice(hrEvent,'session-owner')).status,404);
  sql.exec("DELETE FROM app_sessions WHERE id='session-owner'");
  assert.equal((await registration.DELETE(request({ method: 'DELETE' }))).status, 200);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM android_push_devices').get().n, 0);
});

test('rotation cannot re-enroll a disabled installation, and a delivery lease suppresses concurrent replay', async t => {
  const { sql, db, save } = fixture(t);
  const device = await save();
  await collectNativeWork(db, 'reviewer', [task], 2000);
  let complete;
  let entered;
  const inSend = new Promise(resolve => { entered = resolve; });
  const sending = new Promise(resolve => { complete = resolve; });
  const candidates = async () => [task];
  let count = 0;
  const send = async () => { count++; entered(); await sending; };
  const first = deliverNativeWork(db, { now: 3000, candidates, send });
  await inSend;
  await deliverNativeWork(db, { now: 3000, candidates, send });
  assert.equal(count, 1);
  complete();
  await first;
  const eventId = sql.prepare('SELECT id FROM android_push_events').get().id;
  const renew = (userId, sessionId, nextToken) => renewNativeDevice(db, { installationId, userId, sessionId, token: nextToken });
  assert.equal((await renew('reviewer', 'session1', token + 'rotation')).id, device.id);
  assert.equal(await renew('outsider', 'other', token + 'rotation'), null);
  assert.equal(await resolveNativeEvent(db, eventId, 'reviewer', candidates, 100000000), null, 'expired event must not replay');
  sql.exec("UPDATE app_sessions SET revoked_at='now' WHERE id='session1'");
  assert.equal(await renew('reviewer', 'session1', token), null);
  assert.equal(await resolveNativeEvent(db, eventId, 'reviewer', candidates, 3001), null, 'revoked session must not resolve');
  await removeNativeDevice(db, installationId, 'reviewer', 'session1');
  assert.equal(await renew('reviewer', 'session2', token), null, 'refresh cannot re-register an opted-out installation');
});

test('FCM transport signs OAuth assertions and sends only permitted data to the fixed project', async () => {
  const { generateKeyPairSync, createVerify } = await import('node:crypto');
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const json = JSON.stringify({ type: 'service_account', project_id: 'bpa-erp',
    client_email: 'mock-sender@bpa-erp.iam.gserviceaccount.com', private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }) });
  const path = new URL('../deployment/node-host/push.mjs', import.meta.url);
  const source = readFileSync(path, 'utf8');
  // Keep real crypto and native transport; the legacy Web Push dependency is unrelated.
  const url = text => 'data:text/javascript;base64,' + Buffer.from(text).toString('base64');
  const { createAndroidPushHandler } = await import(url(source.replace("'web-push'", JSON.stringify(url('export default {};')))));
  const envelope = { eventId: crypto.randomUUID(), bindingId: crypto.randomUUID(), category: 'approval' };
  const requests = [];
  let fcmResponse = new Response('{}');
  const request = async (endpoint, options) => {
    requests.push(endpoint);
    assert.equal(options.redirect, 'error');
    if (endpoint === 'https://oauth2.googleapis.com/token') {
      const assertion = options.body.get('assertion');
      const [header, claims, signature] = assertion.split('.');
      const verify = createVerify('RSA-SHA256');
      verify.update(header + '.' + claims);
      assert.ok(verify.verify(publicKey, Buffer.from(signature, 'base64url')));
      const payload = JSON.parse(Buffer.from(claims, 'base64url').toString());
      assert.equal(payload.aud, endpoint);
      assert.equal(payload.scope, 'https://www.googleapis.com/auth/firebase.messaging');
      assert.equal(payload.exp - payload.iat, 3600);
      return Response.json({ access_token: 'fake-cached-access', expires_in: 3600 });
    }
    assert.equal(endpoint, 'https://fcm.googleapis.com/v1/projects/bpa-erp/messages:send');
    assert.equal(options.headers.Authorization, 'Bearer fake-cached-access');
    assert.deepEqual(JSON.parse(options.body), { message: { token, data: envelope, android: { priority: 'HIGH', ttl: '60s' } } });
    return fcmResponse.clone();
  };
  const applicationJobs = { runNativePushCycle: async (_db, send) => send(token, envelope, 60) };
  assert.equal(createAndroidPushHandler({ applicationJobs, credentials: json.replace('"bpa-erp"', '"other-project"'), request }), null);
  const handler = createAndroidPushHandler({ applicationJobs, credentials: json, request });
  await handler();
  fcmResponse = Response.json({ error: { details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] } }, { status: 404 });
  await assert.rejects(handler(), error => error.code === 'FCM_UNREGISTERED' && error.token === token);
  fcmResponse = Response.json({}, { status: 404 });
  await assert.rejects(handler(), { code: 'FCM_REJECTED' });
  assert.equal(requests.filter(endpoint => endpoint === 'https://oauth2.googleapis.com/token').length, 1);
});
