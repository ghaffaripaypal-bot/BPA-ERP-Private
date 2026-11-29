import test from 'node:test';import assert from 'node:assert/strict';import {adjustmentApiFixture} from './fixtures/manual-inventory-adjustment-api.mjs';
const payload={warehouseId:'TEST-WH',catalogItemId:'TEST-CAT',itemId:'TEST-ITEM',direction:'decrease',quantity:2,reason:'اصلاح بر اساس بررسی فیزیکی'};
test('only authorized raw assignments can receive a first manual balance under a real lot',async t=>{
 const f=adjustmentApiFixture();t.after(f.close);
 f.sql.exec(`INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('TEST-RAW','WH-RAW','انبار مواد اولیه آزمون','raw');
  INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES
   ('TEST-PPA2','EW061','PPA2','کیلوگرم',1),('TEST-INACTIVE','FIX-INACTIVE','غیرفعال','کیلوگرم',0),
   ('TEST-UNASSIGNED','FIX-UNASSIGNED','تخصیص‌نیافته','کیلوگرم',1),('TEST-NONRAW','FIX-NONRAW','متفرقه','کیلوگرم',1);
  INSERT INTO warehouse_catalog_assignments VALUES('TEST-RAW','TEST-PPA2'),('TEST-RAW','TEST-INACTIVE'),('TEST-WH','TEST-NONRAW');
  INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record,can_approve)
   VALUES('TEST-READ','TEST-RAW','reader',1,0,0);
  INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record)
   VALUES('TEST-WAREHOUSE','مدیر تولید آزمون','warehouse',1,1);`);
 const get=async actor=>{const response=await f.get(actor);assert.equal(response.status,200,await response.clone().text());return response.json();};
 const assignment={warehouseId:'TEST-RAW',catalogItemId:'TEST-PPA2',code:'EW061',itemName:'PPA2',unit:'کیلوگرم'};
 const changes=()=>f.sql.prepare('SELECT total_changes() n').get().n,before=changes();
 const owner=await get('manager'),reader=await get('reader'),scoped=await get('scoped');
 assert.deepEqual(owner.unstockedCatalog,[{...assignment,canOpenFirstReceipt:true,canAdjustFirstStock:true}]);
 assert.deepEqual(reader.unstockedCatalog,[{...assignment,canOpenFirstReceipt:false,canAdjustFirstStock:false}]);
 assert.deepEqual(scoped,{warehouses:[],items:[],unstockedCatalog:[]});
 assert.deepEqual(owner.items,[{id:'TEST-ITEM',warehouseId:'TEST-WH',catalogItemId:'TEST-CAT',code:'TEST-CODE',itemName:'قطعه آزمون',unit:'عدد',currentQuantity:10,lotNumber:'LOT-TEST',supplier:''}]);
 assert.equal(changes(),before);
 const noStock={...payload,warehouseId:'TEST-RAW',catalogItemId:'TEST-PPA2',direction:'increase'};
 assert.equal((await f.post('manager',{...noStock,action:'preview',itemId:''})).status,422);
 for(const action of ['preview','apply'])assert.equal((await f.post('manager',{...noStock,action,itemId:'SYNTHETIC-NOT-A-ROW'})).status,404);
 for(const table of ['inventory_movements','inventory_counts'])assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE catalog_item_id='TEST-PPA2'").get().n,0);
 const firstStock={...noStock,itemId:'',firstStock:true,lotNumber:'ACTUAL-TEST-LOT',quantity:'۲٫۱۲۵'};
 for(const actor of ['reader','scoped'])assert.equal((await f.post(actor,{...firstStock,action:'preview'})).status,403);
 f.sql.exec("INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record,can_approve) VALUES('TEST-APPROVE','TEST-RAW','scoped',1,0,1)");
 const scopedApprover=await get('scoped'),beforePreview=changes();
 assert.deepEqual(scopedApprover.unstockedCatalog,[{...assignment,canOpenFirstReceipt:false,canAdjustFirstStock:true}]);
 for(const input of [{lotNumber:{}},{itemId:'TEST-ITEM'},{direction:'decrease'}]){
  assert.equal((await f.post('manager',{...firstStock,...input,action:'preview'})).status,422);
 }
 for(const input of [{catalogItemId:'TEST-UNASSIGNED'},{catalogItemId:'TEST-INACTIVE'},{catalogItemId:'TEST-NONRAW',warehouseId:'TEST-WH'}]){
  assert.equal((await f.post('manager',{...firstStock,...input,action:'preview'})).status,409);
 }
 const previewResponse=await f.post('scoped',{...firstStock,action:'preview'});
 assert.equal(previewResponse.status,200,await previewResponse.clone().text());
 const {preview}=await previewResponse.json();
 assert.equal(preview.beforeQuantity,0);
 assert.equal(preview.afterQuantity,2.125);
 assert.equal(preview.lotNumber,'ACTUAL-TEST-LOT');
 assert.equal(changes(),beforePreview);
 const apply={...firstStock,action:'apply',previewToken:preview.previewToken};
 const applied=await f.post('scoped',apply);
 assert.equal(applied.status,201,await applied.clone().text());
 const {receipt}=await applied.json();
 const replay=await f.post('scoped',apply);
 assert.equal(replay.status,200);
 assert.deepEqual((await replay.json()).receipt,receipt);
 assert.equal((await f.post('scoped',apply,'test-adjustment-key-0002')).status,409);
 const movement=f.sql.prepare('SELECT * FROM inventory_movements').get();
 assert.equal(movement.item_id,receipt.itemId);
 assert.equal(movement.movement_type,'count_adjustment_in');
 assert.equal(movement.lot_number,'ACTUAL-TEST-LOT');
 assert.equal(movement.quantity,2.125);
 assert.equal(movement.reference_no,receipt.countNo);
 const audit=f.sql.prepare('SELECT before_data,after_data FROM audit_events').get();
 assert.equal(JSON.parse(audit.before_data).quantity,0);
 assert.equal(JSON.parse(audit.after_data).quantity,2.125);
 const stocked=await get('manager');
 assert.deepEqual(stocked.unstockedCatalog,[]);
 assert.equal(stocked.items.find(row=>row.catalogItemId==='TEST-PPA2').id,receipt.itemId);
 assert.equal((await f.post('manager',{...noStock,action:'preview',itemId:receipt.itemId})).status,200);
});
test('first physical count without a known lot records only stock and an approved count',async t=>{
 const f=adjustmentApiFixture();t.after(f.close);
 f.sql.exec(`INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('TEST-RAW','WH-RAW','انبار مواد اولیه آزمون','raw');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-PPA2','EW061','PPA2','کیلوگرم');
  INSERT INTO warehouse_catalog_assignments VALUES('TEST-RAW','TEST-PPA2');`);
 const input={...payload,warehouseId:'TEST-RAW',catalogItemId:'TEST-PPA2',itemId:'',direction:'increase',firstStock:true,quantity:'۲٫۱۲۵'};
 const changes=()=>f.sql.prepare('SELECT total_changes() n').get().n;
 const before=changes();
 const previewResponse=await f.post('manager',{...input,action:'preview'});
 assert.equal(previewResponse.status,200,await previewResponse.clone().text());
 const {preview}=await previewResponse.json();
 assert.deepEqual([preview.beforeQuantity,preview.afterQuantity,preview.lotNumber],[0,2.125,'']);
 assert.equal(changes(),before);
 const body={...input,action:'apply',lotNumber:'  ',previewToken:preview.previewToken};
 const changedLot=await f.post('manager',{...body,lotNumber:'DIFFERENT-TEST-LOT'},'changed-opening-lot-test');
 assert.equal(changedLot.status,409);
 assert.equal(changes(),before);
 const apply=await f.post('manager',body);
 assert.equal(apply.status,201,await apply.clone().text());
 const {receipt}=await apply.json();
 assert.equal(receipt.lotNumber,'');
 assert.deepEqual({...f.sql.prepare('SELECT current_qty,lot_number,supplier FROM inventory_items WHERE id=?').get(receipt.itemId)},{current_qty:2.125,lot_number:'',supplier:''});
 assert.deepEqual({...f.sql.prepare('SELECT status,approval_comment FROM inventory_counts WHERE id=?').get(receipt.id)},{status:'approved',approval_comment:input.reason});
 assert.deepEqual({...f.sql.prepare('SELECT system_qty,actual_qty,lot_number FROM inventory_count_lines WHERE count_id=?').get(receipt.id)},{system_qty:0,actual_qty:2.125,lot_number:''});
 assert.deepEqual({...f.sql.prepare('SELECT movement_type,lot_number,supplier,reference_no FROM inventory_movements').get()},{movement_type:'count_adjustment_in',lot_number:'',supplier:'',reference_no:receipt.countNo});
 assert.equal(JSON.parse(f.sql.prepare('SELECT after_data FROM audit_events').get().after_data).lotNumber,'');
 const after=changes();
 const replay=await f.post('manager',body);
 assert.equal(replay.status,200);
 assert.deepEqual((await replay.json()).receipt,receipt);
 assert.equal(changes(),after);
 const read=await (await f.get('manager')).json();
 assert.deepEqual(read.unstockedCatalog,[]);
 assert.deepEqual(read.items.find(row=>row.id===receipt.itemId),{id:receipt.itemId,warehouseId:'TEST-RAW',catalogItemId:'TEST-PPA2',code:'EW061',itemName:'PPA2',unit:'کیلوگرم',currentQuantity:2.125,lotNumber:'',supplier:''});
});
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
