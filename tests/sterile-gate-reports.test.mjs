import test from 'node:test';
import assert from 'node:assert/strict';
import {sterileGateReports} from './fixtures/sterile-gate-reports.mjs';
import {flowReportSheets} from '../app/lib/flow-report.mjs';

test('one movement, two business times and one debit on the dispatch day, even for a next-month gate event',async t=>{
 const f=await sterileGateReports();t.after(()=>f.close());
 const cardex=await f.cardex(),flow=await f.flow();
 assert.deepEqual([cardex.totalIn,cardex.totalOut,cardex.balance,cardex.ledgerBalance,cardex.entries.length],[100,20,80,80,2]);
 assert.equal(flow.totals.sterile.value,20);
 const rows=flow.evidence.filter(e=>e.stage==='sterile');
 assert.equal(rows.length,1);
 for(const row of [cardex.entries[0],rows[0]]){
  assert.deepEqual([row.dispatchTime,row.actualExitAt,row.gatePermitNo,row.gateActorName],['09:15','1405/09/01 11:47','EP-20','نگهبان آزمون']);
 }
 assert.equal(cardex.entries[0].runningBalance,80);
 assert.equal(cardex.entries[0].outgoingQty,20);
 assert.equal(cardex.entries[1].actualExitAt,null);
 assert.equal(JSON.stringify(flow).includes('مقصد خصوصی'),false);
 const excel=flowReportSheets(flow).find(s=>s.name==='فعالیت بازه و شواهد').rows.filter(r=>r[0]==='sterile');
 assert.equal(excel.length,1);
 assert.equal(excel[0][6],20);
 assert.equal((await f.flow('1405/09/01')).totals.sterile.value,0);
 f.state.user.permissions=f.state.user.permissions.filter(p=>!p.viewId.startsWith('exit-permits'));
 const restricted=await f.flow();
 for(const result of [await f.cardex(),restricted,flowReportSheets(restricted)]){
  assert.doesNotMatch(JSON.stringify(result),/نگهبان آزمون|EP-20/);
 }
});

test('missing, corrupted or duplicate gate history and mismatched links cannot multiply a ledger entry or imply a gate crossing',async t=>{
 const f=await sterileGateReports();t.after(()=>f.close());
 const history=change=>JSON.stringify({sterileLinks:[{...f.link,...change}],actualExitAt:'1405/09/01 11:47'});
 f.history('H2',history({}));
 const check=async()=>{
  const cardex=await f.cardex();
  assert.deepEqual([cardex.totalOut,cardex.entries.length,cardex.entries[0].dispatchTime,cardex.entries[0].actualExitAt],[20,2,'09:15',null]);
 };
 await check();
 f.db.exec("DELETE FROM exit_permit_history WHERE id='H2'");
 for(const invalid of ['{}','{','{"sterileLinks":["bad"]}',history({dispatchId:'other'}),history({dispatchNo:'bogus'}),history({dispatchDate:'1405/08/01'}),history({dispatchTime:'09:16'})]){
  f.db.prepare("UPDATE exit_permit_history SET details_json=? WHERE id='H'").run(invalid);
  await check();
 }
 f.db.prepare("UPDATE exit_permit_history SET details_json=? WHERE id='H'").run(history({}));
 f.db.exec("UPDATE sterile_dispatch_events SET details_json='{' WHERE id='E'");
 await check();
 const flow=await f.flow();
 assert.equal(flow.totals.sterile.value,20);
 assert.ok(!flow.evidence.find(e=>e.stage==='sterile').actualExitAt);
});

test('two independent same-lot shipments stay distinct, and a pre-permit database retains the dispatch time only',async t=>{
 const f=await sterileGateReports();t.after(()=>f.close());
 f.db.exec(`
 INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name,created_at)
 SELECT 'OUT-2',movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,'ST-OTHER',created_by_user_id,created_by_name,created_at FROM inventory_movements WHERE id='OUT-20';
 INSERT INTO sterile_dispatches(id,dispatch_no,warehouse_id,inventory_item_id,item_name,unit,quantity,lot_number,dispatch_date,dispatch_time,destination_name,recipient_name,created_by_user_id,created_by_name,status)
 SELECT 'ST-2','ST-OTHER',warehouse_id,inventory_item_id,item_name,unit,quantity,lot_number,dispatch_date,dispatch_time,destination_name,recipient_name,created_by_user_id,created_by_name,status FROM sterile_dispatches WHERE id='ST';
 UPDATE inventory_items SET current_qty=60 WHERE id='P1';
 `);
 const c=await f.cardex(),r=await f.flow();
 assert.deepEqual([c.totalOut,c.balance,c.ledgerBalance,r.totals.sterile.value],[40,60,60,40]);
 assert.deepEqual(c.entries.filter(e=>e.actualExitAt).map(e=>e.referenceNo),['ST-20']);
 assert.deepEqual(r.evidence.filter(e=>e.actualExitAt).map(e=>e.document),['ST-20']);
 f.db.exec("DROP TABLE exit_permit_history; DROP TABLE exit_permit_items; DROP TABLE exit_permits;");
 const old=await f.cardex(),flow=await f.flow();
 assert.equal(old.entries.filter(e=>e.dispatchTime==='09:15').length,2);
 assert.ok(!old.entries.some(e=>e.actualExitAt));
 assert.equal(flow.totals.sterile.value,40);
 assert.ok(!flow.evidence.some(e=>e.actualExitAt));
});
