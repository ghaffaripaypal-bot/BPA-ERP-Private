import test from 'node:test';import assert from 'node:assert/strict';import {adjustmentApiFixture} from './fixtures/manual-inventory-adjustment-api.mjs';
const payload={warehouseId:'TEST-WH',catalogItemId:'TEST-CAT',itemId:'TEST-ITEM',direction:'decrease',quantity:2,reason:'اصلاح بر اساس بررسی فیزیکی'};
test('actual route authenticates and checks current approval and warehouse scope; GET and preview never write',async t=>{const f=adjustmentApiFixture();t.after(f.close);const before=f.sql.prepare('SELECT total_changes() n').get().n;assert.equal((await f.get(null)).status,401);assert.equal((await f.post('reader',{action:'preview',...payload})).status,403);assert.equal((await f.post('scoped',{action:'preview',...payload})).status,403);const read=await f.get('manager');assert.equal(read.status,200,await read.clone().text());assert.equal((await read.json()).items[0].code,'TEST-CODE');const preview=await f.post('manager',{action:'preview',...payload});assert.equal(preview.status,200,await preview.clone().text());assert.equal((await preview.json()).preview.beforeQuantity,10);assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);});
test('actual apply commits audit + document + movement once; replay is frozen and changed-key payload/stale-preview are409',async t=>{const f=adjustmentApiFixture();t.after(f.close);const previewResponse=await f.post('manager',{action:'preview',...payload});assert.equal(previewResponse.status,200,await previewResponse.clone().text());const {preview}=await previewResponse.json(),body={action:'apply',...payload,previewToken:preview.previewToken};const applied=await f.post('manager',body);assert.equal(applied.status,201,await applied.clone().text());const receipt=(await applied.json()).receipt;assert.equal(receipt.afterQuantity,8);const before=f.sql.prepare('SELECT total_changes() n').get().n;const replay=await f.post('manager',body);assert.equal(replay.status,200);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');assert.deepEqual((await replay.json()).receipt,receipt);assert.equal((await f.post('manager',{...body,quantity:1})).status,409);const stale=await f.post('manager',body,'test-adjustment-key-0002');assert.equal(stale.status,409);assert.equal(stale.headers.get('Idempotency-Status'),'rejected');assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='manual_adjustment'").get().n,1);f.sql.exec("UPDATE role_permissions SET can_approve=0 WHERE role_title='مدیر تولید آزمون'");assert.equal((await f.post('manager',body)).status,403);});

test('global operation policy explicitly maps manual preview/apply to inventory-counts approval',async()=>{const {requestOperation}=await import('../app/lib/access-operations.mjs');for(const action of ['preview','apply'])assert.deepEqual(await requestOperation(new Request('http://local/api/inventory-adjustments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})})),{scope:'inventory-counts',action:'approve'});assert.deepEqual(await requestOperation(new Request('http://local/api/inventory-adjustments?purpose=export')),{scope:'inventory-counts',action:'export'});});

test('actual correction updates the selected row last movement date with its document and movement, and replay leaves it unchanged',async t=>{
 for(const [direction,previousDate,expectedQuantity] of [['decrease','1405/01/01',8],['increase','',12]])await t.test(direction,async t=>{
  const f=adjustmentApiFixture();t.after(f.close);
  f.sql.prepare("UPDATE inventory_items SET last_movement_at=? WHERE id='TEST-ITEM'").run(previousDate);
  f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,last_movement_at) SELECT 'TEST-UNSELECTED',warehouse_id,catalog_item_id,item_name,unit,20,'1405/01/02' FROM inventory_items WHERE id='TEST-ITEM'");
  const input={...payload,direction},previewResponse=await f.post('manager',{action:'preview',...input});
  assert.equal(previewResponse.status,200,await previewResponse.clone().text());
  const {preview}=await previewResponse.json(),body={action:'apply',...input,previewToken:preview.previewToken};
  const applied=await f.post('manager',body);assert.equal(applied.status,201,await applied.clone().text());
  const {receipt}=await applied.json(),item=f.sql.prepare("SELECT current_qty,last_movement_at FROM inventory_items WHERE id='TEST-ITEM'").get();
  const movement=f.sql.prepare("SELECT movement_date,notes FROM inventory_movements WHERE item_id='TEST-ITEM'").get(),document=f.sql.prepare('SELECT count_date,approval_comment FROM inventory_counts WHERE id=?').get(receipt.id);
  assert.equal(item.current_qty,expectedQuantity);assert.notEqual(receipt.date,previousDate);
  assert.equal(item.last_movement_at,receipt.date);
  assert.equal(item.last_movement_at,movement.movement_date);assert.equal(item.last_movement_at,document.count_date);
  assert.equal(movement.notes,payload.reason);assert.equal(document.approval_comment,payload.reason);
  assert.deepEqual({...f.sql.prepare("SELECT current_qty,last_movement_at FROM inventory_items WHERE id='TEST-UNSELECTED'").get()},{current_qty:20,last_movement_at:'1405/01/02'});
  const before=f.sql.prepare('SELECT total_changes() n').get().n,replay=await f.post('manager',body);
  assert.equal(replay.status,200);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');assert.deepEqual((await replay.json()).receipt,receipt);
  assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);
  assert.deepEqual(f.sql.prepare("SELECT current_qty,last_movement_at FROM inventory_items WHERE id='TEST-ITEM'").get(),item);
 });
});

test('actual correction rolls back its last movement date with stock and document when the audit fails',async t=>{
 const f=adjustmentApiFixture();t.after(f.close);
 f.sql.exec("UPDATE inventory_items SET last_movement_at='1405/01/01' WHERE id='TEST-ITEM'; CREATE TRIGGER test_adjustment_audit_failure BEFORE INSERT ON audit_events WHEN NEW.action='manual_adjustment' BEGIN SELECT RAISE(ABORT,'FORCED_AUDIT_FAILURE'); END");
 const previewResponse=await f.post('manager',{action:'preview',...payload});assert.equal(previewResponse.status,200);
 const {preview}=await previewResponse.json(),response=await f.post('manager',{action:'apply',...payload,previewToken:preview.previewToken});
 assert.equal(response.status,500);
 assert.deepEqual({...f.sql.prepare("SELECT current_qty,last_movement_at FROM inventory_items WHERE id='TEST-ITEM'").get()},{current_qty:10,last_movement_at:'1405/01/01'});
 for(const table of ['inventory_movements','inventory_counts','inventory_count_lines','inventory_count_history','audit_events'])assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM '+table).get().n,0,table);
});
