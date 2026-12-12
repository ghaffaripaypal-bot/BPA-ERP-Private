import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {setup} from './helpers/production-supply-db.mjs';
import {readProductionPlanShortages,readProductionOrderShortagePreview} from '../app/lib/production-plan-shortages.mjs';

const script=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
async function load(view){
 const url=new URL('../app/api/'+view+'/route.ts',import.meta.url);
 const code=readFileSync(url,'utf8')
  .replace("'../../../db/purchase-access'",JSON.stringify(script('export const purchaseReadScope=async()=>({sql:"0",args:[]});')))
  .replace('"../../../db/runtime-schema"',JSON.stringify(script('export const getRuntimeD1=()=>globalThis.__stockDb;')))
  .replace('"../../../db/auth"',JSON.stringify(script(`
   export const requireSessionUser=async()=>({id:'planner',roleTitle:'PPC',permissions:[{viewId:'material-needs',canView:1}]});
   export const requireRolePermission=async()=>{},hasRolePermission=async()=>false,isProductionPlanner=()=>true,isProductionManager=()=>false;
  `)))
  .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,url).href));
 return import(script(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
function fixture(t){
 const {sql,db}=setup();
 globalThis.__stockDb=db;
 t.after(()=>{sql.close();delete globalThis.__stockDb;});
 sql.exec(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name)
  VALUES('PLAN','PLAN','1405/08','تروکار 10 دوقلو','P','R1',1,110,'1405/08/01','1405/08/30','test','test');
  UPDATE production_orders SET target_count=60 WHERE id='O1';
  UPDATE inventory_items SET lot_number='LOT-A',current_qty=80 WHERE id='S';
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('T','clean','C','قطعه واقعی','عدد',20,'LOT-B');`);
 return {sql,db};
}
async function read(view){
 const response=await(await load(view)).GET(new Request('http://test/api/'+view));
 assert.equal(response.status,200,await response.clone().text());
 const result=await response.json();
 const lines=(result.supplyOrders||result.orders).map(order=>order.lines[0]);
 return {lines,summary:result.rows?.[0]};
}
const hold=`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
 VALUES('hold','clean','C','قطعه واقعی','production_order','O1','hold',20,'test','test');
 INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES('hold','T','R1','raw','عدد');`;
test('a linked reservation on a later lot is used before the shared pool, regardless of inventory row order',async t=>{
 const {sql,db}=fixture(t);
 sql.exec(hold);
 const before=sql.prepare('SELECT total_changes() n').get().n;
 for(const view of ['production-supply','material-needs']){
  const {lines,summary}=await read(view);
  assert.deepEqual(lines.map(l=>[l.allocated,l.shortage]),[[60,0],[40,10]],view);
  assert.equal(lines[1].purchaseUncoveredQuantity,10);
  if(summary)assert.equal(summary.shortage,10);
 }
 const [plan]=(await readProductionPlanShortages(db)).plans;
 assert.equal(plan.lines[0].shortage,10);
 assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
});
for(const [name,change] of [
 ['duplicate lot',"UPDATE inventory_items SET lot_number='LOT-A' WHERE id='T'"],
 ['unknown lot',"UPDATE inventory_items SET lot_number='نامشخص' WHERE id='T'"],
 ['inconsistent allocation unit',hold+"UPDATE production_stock_allocations SET unit='رول'"],
 ['legacy reservation without catalog identity',`INSERT INTO stock_reservations(id,warehouse_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
 VALUES('hold','clean','قطعه واقعی','cleanroom_request','other','line',20,'test','test')`],
]){
 test(name+' cannot produce a definite shortage or a purchase recommendation',async t=>{
  const {sql,db}=fixture(t);
  sql.exec(change);
  for(const view of ['material-needs','production-supply']){
   const {lines,summary}=await read(view);
   for(const line of [...lines,...(summary?[summary]:[])]){
    assert.equal(line.purchaseUncoveredQuantity,null,view);
    assert.equal(line.purchaseEligible,false,view);
    assert.equal(line.shortage,null,view);
   }
  }
  assert.equal((await readProductionPlanShortages(db)).plans[0].lines[0].shortage,null);
  sql.exec("UPDATE production_plans SET target_count=120");
  const preview=await readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:10});
  assert.equal(preview.lines[0].shortage,null);
 });
}
test('a separate cleanroom hold does not consume an order-bound lot a second time',async t=>{
 const {sql,db}=fixture(t);
 sql.exec(hold+`UPDATE inventory_items SET created_at='2001-01-01' WHERE id='T';
 INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
 VALUES('independent','clean','C','قطعه واقعی','cleanroom_request','other','line',20,'test','test')`);
 const {lines,summary}=await read('production-supply');
 assert.deepEqual(lines.map(l=>[l.allocated,l.shortage]),[[60,0],[20,30]]);
 assert.equal(summary.shortage,30);
 assert.equal((await readProductionPlanShortages(db)).plans[0].lines[0].shortage,30);
});
test('a conflicting hold blocks both catalog identities even without a stock row for the declared item',async t=>{
 const {sql,db}=fixture(t);
 sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('OTHER','X','other','عدد');
 INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R3','P',3,'archived');
 INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('L3','R3','other','X','عدد','1'),('L4','R3','قطعه واقعی','ET-REAL','عدد','1');
 UPDATE production_orders SET bom_revision_id='R3',bom_revision_no=3; UPDATE production_plans SET bom_revision_id='R3',bom_revision_no=3;
 UPDATE inventory_items SET catalog_item_id='OTHER',item_name='other';`+hold);
 for(const view of ['production-supply','material-needs']){
  const response=await(await load(view)).GET(new Request('http://test/api/'+view));
  assert.equal(response.status,200);
  const result=await response.json();
  for(const order of result.supplyOrders||result.orders){
   assert.deepEqual(order.lines.map(l=>l.catalogItemId).sort(),['C','OTHER']);
   for(const line of order.lines){
    assert.equal(line.purchaseUncoveredQuantity,null,line.catalogItemId);
    assert.equal(line.purchaseEligible,false);
    assert.equal(line.shortage,null);
   }
  }
 }
 const [plan]=(await readProductionPlanShortages(db)).plans;
 assert.deepEqual(plan.lines.map(l=>l.shortage),[null,null]);
});
