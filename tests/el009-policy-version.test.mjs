import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import {buildFlowReport} from '../app/lib/flow-report.mjs';
const script=()=>readFileSync(new URL('../drizzle/0133_el009_policy.sql',import.meta.url),'utf8');
test('cutover pins existing orders to prior policy, pins future orders to 500, and repeat is harmless',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE production_orders(id TEXT PRIMARY KEY);CREATE TABLE inventory_catalog(id TEXT,code TEXT);CREATE TABLE bom_lines(id TEXT,bom_revision_id TEXT,catalog_item_id TEXT,item_code TEXT); INSERT INTO production_orders VALUES('old-open'),('old-closed');INSERT INTO inventory_catalog VALUES('C','EL009');INSERT INTO bom_lines VALUES('old-line','R1','C','EL009')");
  db.exec(script());db.exec("INSERT INTO production_orders VALUES('new');INSERT INTO bom_lines VALUES('new-line','R2','C','EL009')");db.exec(script());
  assert.deepEqual(db.prepare('SELECT order_id,policy FROM el009_order_policy ORDER BY order_id').all().map(r=>({...r})),[{order_id:'new',policy:'owner-500-v1'},{order_id:'old-closed',policy:'legacy-v1'},{order_id:'old-open',policy:'legacy-v1'}]);
  assert.throws(()=>db.exec("UPDATE el009_order_policy SET policy='owner-500-v1' WHERE order_id='old-open'"));
  assert.deepEqual(db.prepare('SELECT line_id,policy FROM el009_line_policy ORDER BY line_id').all().map(r=>({...r})),[{line_id:'new-line',policy:'owner-500-v1'},{line_id:'old-line',policy:'legacy-v1'}]);
 }finally{db.close();}
});
test('historical report keeps the pinned legacy amount while a new order uses the new 500 policy',()=>{
 const catalog=[{id:'C',code:'EL009',baseUnit:'رول'}],line={catalogItemId:'C',quantity:'1 عدد',unit:'رول'};
 assert.equal(safeBomAmount({...line,el009Policy:'legacy-v1'},catalog).amount,1);
 assert.equal(safeBomAmount({...line,el009Policy:'owner-500-v1',el009LinePolicy:'owner-500-v1'},catalog).amount,0.002);
 const revision={id:'R',revision_no:1},source={id:'L',bom_revision_id:'R',item_name:'لیبل',item_code:'EL009',catalog_item_id:'C',quantity:'1 عدد',unit:'رول'};
 const mk=(id,status)=>({id,order_code:id,product_name:'محصول',bom_revision_id:'R',bom_revision_no:1,target_count:100,work_date:'1405/08/01',status});
 const input={orders:[mk('OLD','closed'),mk('NEW','released')],revisions:[revision],bom:[source],catalog:[{id:'C',code:'EL009',name:'لیبل',base_unit:'رول'}],el009Policies:[{order_id:'OLD',policy:'legacy-v1'},{order_id:'NEW',policy:'owner-500-v1'}],el009LinePolicies:[{line_id:'L',policy:'owner-500-v1'}]};
 const report=buildFlowReport(input),old=report.orders.find(x=>x.id==='OLD'),fresh=report.orders.find(x=>x.id==='NEW');
 assert.equal(old.materials[0].required,100);assert.equal(fresh.materials[0].required,0.2);
 input.el009Policies=[];const missing=buildFlowReport(input).orders.find(x=>x.id==='OLD').materials[0];
 assert.equal(missing.required,null);assert.match(missing.reason,/نامشخص/);
});
test('EL009 explicit rolls require cutover line evidence; a new roll stays a roll and an unverified old roll fails closed',()=>{
 const catalog=[{id:'C',code:'EL009',baseUnit:'رول'}],row={id:'A',catalogItemId:'C',quantity:'1',unit:'رول'};
 assert.equal(safeBomAmount(row,catalog).valid,false);
 assert.equal(safeBomAmount({...row,el009LinePolicy:'legacy-v1'},catalog).valid,false);
 assert.equal(safeBomAmount({...row,el009LinePolicy:'owner-500-v1'},catalog).amount,1);
 assert.equal(safeBomAmount({...row,unit:'عدد',el009LinePolicy:'owner-500-v1'},catalog).amount,0.002);
 assert.equal(safeBomAmount({...row,el009Policy:'legacy-v1'},catalog).amount,1);
 assert.equal(safeBomAmount({id:'X',itemCode:'EL009',quantity:'1',unit:'رول',el009LinePolicy:'owner-500-v1'},[]).valid,false);
 assert.equal(safeBomAmount({...row,itemCode:'OTHER',el009LinePolicy:'owner-500-v1'},catalog).valid,false);
});
