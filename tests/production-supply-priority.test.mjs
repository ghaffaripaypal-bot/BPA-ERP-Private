import assert from 'node:assert/strict';
import test from 'node:test';
import {setup} from './helpers/production-supply-db.mjs';
import {productionSupplyProjection} from '../app/lib/production-supply.mjs';
import {setProductionSupplyPriority} from '../app/lib/production-supply-priority.mjs';

test('shared stock follows the earliest delivery deadline then an audited persistent manual priority',async t=>{
 const {sql,db}=setup();t.after(()=>sql.close());
 sql.exec(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES
 ('P1','PLAN1','1405/08','Synthetic',80,'1405/08/01','1405/08/30','fixture','Fixture'),
 ('P2','PLAN2','1405/08','Synthetic',50,'1405/08/01','1405/08/20','fixture','Fixture');
 UPDATE production_orders SET plan_id='P1' WHERE id='O1';
 UPDATE production_orders SET plan_id='P2' WHERE id='O2';`);
 const expected=async(first,second)=> {
  const result=await productionSupplyProjection(db);
  assert.deepEqual(result.orders.map(o=>[o.id,o.lines[0].shortage]),[[first,0],[second,30]]);
 };
 await expected('O2','O1');
 const actor={id:'planner',displayName:'Fixture'};
 const change=await setProductionSupplyPriority(db,actor,{orderId:'O1',priority:1,expectedRevision:0});
 assert.deepEqual(change,{manualPriority:1,priorityRevision:1});
 await expected('O1','O2');
 await assert.rejects(setProductionSupplyPriority(db,actor,{orderId:'O1',priority:null,expectedRevision:0}),e=>e.status===409);
 await setProductionSupplyPriority(db,actor,{orderId:'O1',priority:null,expectedRevision:1});
 await expected('O2','O1');
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM stock_reservations').get().n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='set_supply_priority' AND created_by_user_id='planner'").get().n,2);
});
