import assert from 'node:assert/strict';
import test from 'node:test';
import { createPusherFixture } from './pusher-api-fixture.mjs';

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
