import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import {buildFlowReport} from '../app/lib/flow-report.mjs';
const script=()=>readFileSync(new URL('../drizzle/0133_el009_policy.sql',import.meta.url),'utf8');
test('cutover pins existing orders to prior policy, pins future orders to 500, and repeat is harmless',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE production_orders(id TEXT PRIMARY KEY); INSERT INTO production_orders VALUES('old-open'),('old-closed')");
  db.exec(script());db.exec("INSERT INTO production_orders VALUES('new')");db.exec(script());
  assert.deepEqual(db.prepare('SELECT order_id,policy FROM el009_order_policy ORDER BY order_id').all().map(r=>({...r})),[{order_id:'new',policy:'owner-500-v1'},{order_id:'old-closed',policy:'legacy-v1'},{order_id:'old-open',policy:'legacy-v1'}]);
  assert.throws(()=>db.exec("UPDATE el009_order_policy SET policy='owner-500-v1' WHERE order_id='old-open'"));
 }finally{db.close();}
});
test('historical report keeps the pinned legacy amount while a new order uses the new 500 policy',()=>{
 const catalog=[{id:'C',code:'EL009',baseUnit:'رول'}],line={catalogItemId:'C',quantity:'1 عدد',unit:'رول'};
 assert.equal(safeBomAmount({...line,el009Policy:'legacy-v1'},catalog).amount,1);
 assert.equal(safeBomAmount({...line,el009Policy:'owner-500-v1'},catalog).amount,0.002);
 const revision={id:'R',revision_no:1},source={id:'L',bom_revision_id:'R',item_name:'لیبل',item_code:'EL009',catalog_item_id:'C',quantity:'1 عدد',unit:'رول'};
 const mk=(id,status)=>({id,order_code:id,product_name:'محصول',bom_revision_id:'R',bom_revision_no:1,target_count:100,work_date:'1405/08/01',status});
 const input={orders:[mk('OLD','closed'),mk('NEW','released')],revisions:[revision],bom:[source],catalog:[{id:'C',code:'EL009',name:'لیبل',base_unit:'رول'}],el009Policies:[{order_id:'OLD',policy:'legacy-v1'},{order_id:'NEW',policy:'owner-500-v1'}]};
 const report=buildFlowReport(input),old=report.orders.find(x=>x.id==='OLD'),fresh=report.orders.find(x=>x.id==='NEW');
 assert.equal(old.materials[0].required,100);assert.equal(fresh.materials[0].required,0.2);
 input.el009Policies=[];const missing=buildFlowReport(input).orders.find(x=>x.id==='OLD').materials[0];
 assert.equal(missing.required,null);assert.match(missing.reason,/نامشخص/);
});
