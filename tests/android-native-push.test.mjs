import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { collectNativeWork, deliverNativeWork, nativeDevice, removeNativeDevice, resolveNativeEvent,
  renewNativeDevice, saveNativeDevice, validNativeId, validNativeToken } from '../db/android-push-store.mjs';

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

test('native migrations mirror exactly and validate device data', () => {
  const left = new URL('../drizzle/0154_android_push.sql', import.meta.url);
  const right = new URL('../deployment/node-host/release-migrations/0154_android_push.sql', import.meta.url);
  assert.deepEqual(readFileSync(left), readFileSync(right));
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
  sql.exec("UPDATE tasks SET assignee_user_id='owner-test' WHERE id='TASK-SAMPLE';UPDATE purchase_requests SET status='approved' WHERE id='BUY-SAMPLE'");
  for (const data of sent) assert.equal((await getNotice(data.eventId)).status, 404);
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
