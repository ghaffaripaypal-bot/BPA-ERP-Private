import assert from 'node:assert/strict';
import test from 'node:test';
import { createPusherFixture } from './pusher-api-fixture.mjs';
import { createOperationClient } from '../app/lib/operation-request.mjs';

const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
};
const request = payload => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });

test('pusher 200 in one hour records outside the 64-68 speed benchmark using the approved stock recipe', async () => {
  const fixture = await createPusherFixture();
  try {
    const response = await fixture.post(fixture.input);
    assert.equal(response.status, 201, await response.clone().text());
    fixture.assertRecorded200();
  } finally { fixture.close(); }
});

test('pusher counts outside the speed benchmark retain the material shortage guard and atomic records', async () => {
  const fixture = await createPusherFixture();
  try {
    const response = await fixture.post({ ...fixture.input, totalCount: 401, healthyCount: 401 });
    assert.equal(response.ok, false, await response.clone().text());
    assert.match((await response.json()).error, /موجودی.*پوشر سه دندانه (چپ|راست).*6015/);
    assert.deepEqual(fixture.stock(), { LEFT: 6000, CARTRIDGE: 400, RIGHT: 6000 });
    assert.equal(fixture.sql.prepare('SELECT COUNT(*) count FROM module_records').get().count, 0);
    assert.equal(fixture.sql.prepare("SELECT COUNT(*) count FROM inventory_movements WHERE movement_type='production_consume'").get().count, 0);
  } finally { fixture.close(); }
});

test('a known pusher material shortage rejects without an uncertain operation and permits a corrected count', async () => {
  const fixture = await createPusherFixture(), client = createOperationClient(), store = storage();
  const fetcher = (url, init) => fixture.api.POST(new Request('http://pusher-test.invalid' + url, init));
  try {
    const response = await client('/api/module-records', request({ ...fixture.input, totalCount: 401, healthyCount: 401 }), 'TEST', fetcher, store);
    assert.equal(response.status, 400, await response.clone().text());
    assert.equal(response.headers.get('Idempotency-Status'), 'rejected');
    assert.match((await response.json()).error, /موجودی.*پوشر سه دندانه (چپ|راست).*6015/);
    assert.equal(await client.getPending('/api/module-records', 'TEST', store), null);
    assert.deepEqual(fixture.stock(), { LEFT: 6000, CARTRIDGE: 400, RIGHT: 6000 });
    assert.equal(fixture.sql.prepare('SELECT COUNT(*) count FROM module_records').get().count, 0);
    assert.equal(fixture.sql.prepare('SELECT COUNT(*) count FROM operation_requests').get().count, 0);

    const corrected = await client('/api/module-records', request(fixture.input), 'TEST', fetcher, store);
    assert.equal(corrected.status, 201, await corrected.clone().text());
    fixture.assertRecorded200();
    assert.equal(fixture.sql.prepare('SELECT COUNT(*) count FROM module_records').get().count, 1);
    assert.equal(fixture.sql.prepare('SELECT COUNT(*) count FROM operation_requests').get().count, 1);
    assert.equal(await client.getPending('/api/module-records', 'TEST', store), null);
  } finally { fixture.close(); }
});

test('an unexpected module transaction failure stays uncertain and reuses its original request on retry', async () => {
  const fixture = await createPusherFixture(), client = createOperationClient(), store = storage();
  const fetcher = (url, init) => fixture.api.POST(new Request('http://pusher-test.invalid' + url, init));
  try {
    fixture.sql.exec("CREATE TRIGGER local_unexpected_failure BEFORE INSERT ON module_records BEGIN SELECT RAISE(ABORT,'UNEXPECTED_MODULE_WRITE_FAILURE'); END");
    const response = await client('/api/module-records', request(fixture.input), 'TEST', fetcher, store);
    assert.equal(response.status, 500);
    assert.equal(response.headers.get('Idempotency-Status'), null);
    const pending = await client.getPending('/api/module-records', 'TEST', store);
    assert.ok(pending?.key);
    assert.deepEqual(fixture.stock(), { LEFT: 6000, CARTRIDGE: 400, RIGHT: 6000 });
    assert.equal(fixture.sql.prepare('SELECT COUNT(*) count FROM module_records').get().count, 0);
    assert.equal(fixture.sql.prepare('SELECT COUNT(*) count FROM operation_requests').get().count, 0);
    await assert.rejects(client('/api/module-records', request({ ...fixture.input, totalCount: 199, healthyCount: 199 }), 'TEST', fetcher, store), /نتیجه ثبت قبلی/);
    fixture.sql.exec('DROP TRIGGER local_unexpected_failure');
    const retried = await client('/api/module-records', request(fixture.input), 'TEST', fetcher, store);
    assert.equal(retried.status, 201, await retried.clone().text());
    assert.equal(retried.headers.get('Idempotency-Key'), pending.key);
    fixture.assertRecorded200();
    assert.equal(fixture.sql.prepare('SELECT COUNT(*) count FROM module_records').get().count, 1);
    assert.equal(fixture.sql.prepare('SELECT COUNT(*) count FROM operation_requests').get().count, 1);
    assert.equal(await client.getPending('/api/module-records', 'TEST', store), null);
  } finally { fixture.close(); }
});
