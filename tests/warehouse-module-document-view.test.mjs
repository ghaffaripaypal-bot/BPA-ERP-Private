import test from 'node:test';
import assert from 'node:assert/strict';
import {warehouseLedgerFixture} from './fixtures/warehouse-ledger98-api.mjs';

test('one module document displays one quantity with both source movements, while cardex uses work-date order',async()=>{
 const f=await warehouseLedgerFixture();try{
  f.db.exec(`INSERT INTO inventory_catalog(id,code,name) VALUES('CT','CT','قطعه آزمون');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('T1','W1','CT','قطعه آزمون','عدد','',100),('T2','W1','CT','قطعه آزمون','عدد','',100);
   INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES('MOD-T','1405/08/02','اپراتور','ماژول','محصول','',10,10,'','',0);
   INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name,created_at) VALUES
    ('IN-T','in','W1','T1','قطعه آزمون','عدد',100,'','1405/08/01','','RELEASE-TEST','آزمایش','2026-11-10 10:00:00'),
    ('OUT-T1','production_consume','W1','T1','قطعه آزمون','عدد',-12,'','1405/08/02','MOD-T','RELEASE-TEST','آزمایش','2026-11-09 10:00:00'),
    ('OUT-T2','production_consume','W1','T2','قطعه آزمون','عدد',-8,'','1405/08/02','MOD-T','RELEASE-TEST','آزمایش','2026-11-09 10:00:00');`);
  const history=await(await f.get('catalogItemId=CT&warehouseId=W1&sort=date&direction=asc&pageSize=1')).json();
  assert.equal(history.total,2);assert.equal(history.movements[0].id,'IN-T');
  const page2=await(await f.get('catalogItemId=CT&warehouseId=W1&sort=date&direction=asc&pageSize=1&page=1')).json();
  assert.equal(page2.movements[0].quantity,-20);assert.equal(page2.movements[0].movementParts.length,2);
  const cardex=await(await f.raw('catalogItemId=CT&warehouseId=W1')).json();assert.equal(cardex.cardex.entries.length,2);assert.equal(cardex.cardex.entries[0].runningBalance,80);assert.equal(cardex.cardex.entries[0].movementParts.length,2);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE reference_no='MOD-T'").get().n,2);
  // A later edit, another Lot or an unlinked reference is a separate event.
  f.db.exec(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name,created_at) VALUES
   ('EDIT-T','production_consume','W1','T1','قطعه آزمون','عدد',-2,'','1405/08/02','MOD-T','RELEASE-TEST','آزمایش','2026-11-10 11:00:00'),
   ('LOT-T','production_consume','W1','T2','قطعه آزمون','عدد',-3,'L2','1405/08/02','MOD-T','RELEASE-TEST','آزمایش','2026-11-09 10:00:00'),
   ('UNLINK-T','production_consume','W1','T2','قطعه آزمون','عدد',-4,'','1405/08/02','NOT-MODULE','RELEASE-TEST','آزمایش','2026-11-09 10:00:00');`);
  const separate=await(await f.get('catalogItemId=CT&warehouseId=W1&pageSize=20')).json();assert.equal(separate.total,5);assert.deepEqual(separate.movements.map(r=>r.quantity).sort((a,b)=>a-b),[-20,-4,-3,-2,100]);
 }finally{f.close();}
});
