import test from 'node:test';
import assert from 'node:assert/strict';
import {seedWarehouseRefundCardex,warehouseLedgerFixture} from './fixtures/warehouse-ledger98-api.mjs';

test('history groups the module document while cardex keeps three physical movements and their registration times',async()=>{
 const f=await warehouseLedgerFixture();try{
  f.db.exec(`INSERT INTO inventory_catalog(id,code,name) VALUES('CT','CT','قطعه آزمون');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('T1','W1','CT','قطعه آزمون','عدد','',100),('T2','W1','CT','قطعه آزمون','عدد','',100);
   INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES('MOD-T','1405/08/02','اپراتور','ماژول','محصول','',10,10,'','',0);
   INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name,created_at) VALUES
    ('IN-T','in','W1','T1','قطعه آزمون','عدد',1000,'','1405/08/01','','RELEASE-TEST','آزمایش','2026-11-10 10:00:00'),
    ('ASMC-Z','production_consume','W1','T1','قطعه آزمون','عدد',-97,'','1405/08/02','MOD-T','RELEASE-TEST','آزمایش','2026-11-09 10:00:05'),
    ('ASMC-A','production_consume','W1','T2','قطعه آزمون','عدد',-560,'','1405/08/02','MOD-T','RELEASE-TEST','آزمایش','2026-11-09 10:00:05'),
    ('ASMC-M','production_consume','W1','T2','قطعه آزمون','عدد',-4,'','1405/08/02','MOD-T','RELEASE-TEST','آزمایش','2026-11-09 10:00:05');`);
  const history=await(await f.get('catalogItemId=CT&warehouseId=W1&sort=date&direction=asc&pageSize=1')).json();
  assert.equal(history.total,2);assert.equal(history.movements[0].id,'IN-T');
  const page2=await(await f.get('catalogItemId=CT&warehouseId=W1&sort=date&direction=asc&pageSize=1&page=1')).json();
  assert.equal(page2.movements[0].quantity,-661);assert.equal(page2.movements[0].movementParts.length,3);
  const {cardex}=await(await f.raw('catalogItemId=CT&warehouseId=W1')).json();
  assert.deepEqual(cardex.entries.map(({id,quantity,runningBalance,createdAt})=>[id,quantity,runningBalance,createdAt]),[
   ['ASMC-M',-4,339,'2026-11-09T10:00:05.000Z'],['ASMC-A',-560,343,'2026-11-09T10:00:05.000Z'],
   ['ASMC-Z',-97,903,'2026-11-09T10:00:05.000Z'],['IN-T',1000,1000,'2026-11-10T10:00:00.000Z'],
  ]);
  assert.ok(cardex.entries.slice(0,3).every(row=>row.movementDate==='1405/08/02'&&row.referenceNo==='MOD-T'&&!row.movementParts));
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE reference_no='MOD-T'").get().n,3);
  // A later edit, another Lot or an unlinked reference is a separate event.
  f.db.exec(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name,created_at) VALUES
   ('EDIT-T','production_consume','W1','T1','قطعه آزمون','عدد',-2,'','1405/08/02','MOD-T','RELEASE-TEST','آزمایش','2026-11-10 11:00:00'),
   ('LOT-T','production_consume','W1','T2','قطعه آزمون','عدد',-3,'L2','1405/08/02','MOD-T','RELEASE-TEST','آزمایش','2026-11-09 10:00:00'),
   ('UNLINK-T','production_consume','W1','T2','قطعه آزمون','عدد',-4,'','1405/08/02','NOT-MODULE','RELEASE-TEST','آزمایش','2026-11-09 10:00:00');`);
  const separate=await(await f.get('catalogItemId=CT&warehouseId=W1&pageSize=20')).json();assert.equal(separate.total,5);assert.deepEqual(separate.movements.map(r=>r.quantity).sort((a,b)=>a-b),[-661,-4,-3,-2,1000]);
 }finally{f.close();}
});

test('module refunds stay separate from the debit and restore the warehouse cardex, history and lot balance',async t=>{
 const f=await warehouseLedgerFixture();
 t.after(()=>f.close());
 seedWarehouseRefundCardex(f);
 const before=f.db.prepare('SELECT * FROM inventory_movements ORDER BY rowid').all();
 const path='catalogItemId=CT&warehouseId=W1';
 const {cardex}=await(await f.raw(path)).json();
 assert.deepEqual([cardex.totalIn,cardex.totalOut,cardex.balance,cardex.ledgerBalance,cardex.reconciliationDifference],[350,157,193,193,0]);
 assert.deepEqual(cardex.reconciliation,[]);
 const flows=cardex.entries.filter(row=>row.movementType==='production_consume');
 assert.deepEqual(flows.map(row=>[row.quantity,row.incomingQty,row.outgoingQty]).sort((a,b)=>a[0]-b[0]),[
  [-120,0,120],[-30,0,30],[9,9,0],[21,21,0],[120,120,0],
 ]);
 assert.deepEqual(cardex.entries.slice(0,2).map(row=>[row.id,row.runningBalance]),[['VOID-REST',193],['REFUND-2',184]]);
 const incoming=await(await f.get(path+'&type=in&q='+encodeURIComponent('برگشت مصرف تولید'))).json();
 assert.deepEqual(incoming.movements.map(row=>[row.id,row.ledgerType]).sort(),[['REFUND-1','in'],['REFUND-2','in'],['VOID-REST','in']]);
 assert.equal(incoming.total,3);
 const outgoing=await(await f.get(path+'&type=out&sort=quantity&direction=asc')).json();
 assert.deepEqual(outgoing.movements.map(row=>[row.id,row.quantity,row.ledgerType]),[['DEBIT-1',-150,'out'],['OLD-OUT',7,'out']]);
 const hidden=await(await f.get(path+'&type=other')).json();
 assert.equal(hidden.total,0);
 const stale=await f.post({action:'record-ledger-baseline',itemId:'T1',expectedQty:120,expectedLedger:-120,reason:'داده قدیمی در آزمون'});
 assert.equal(stale.status,409,await stale.clone().text());
 assert.match((await stale.json()).error,/ماندهٔ کالا یا دفتر تغییر کرده/);

 assert.deepEqual(f.db.prepare('SELECT * FROM inventory_movements ORDER BY rowid').all(),before);
 assert.deepEqual(f.db.prepare("SELECT current_qty FROM inventory_items WHERE id IN ('T1','T2') ORDER BY id").all().map(row=>row.current_qty),[120,73]);
});
