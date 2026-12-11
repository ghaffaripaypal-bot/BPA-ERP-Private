import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';

const require=createRequire(new URL('../app/api/consumption-variance/route.ts',import.meta.url));
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE production_plans(id TEXT,plan_month TEXT);
 CREATE TABLE production_orders(id TEXT,order_code TEXT,plan_id TEXT,product_name TEXT,bom_revision_id TEXT,bom_revision_no INT,work_date TEXT,target_count INT,responsible_name TEXT,status TEXT,created_at TEXT);
 CREATE TABLE workflow_records(id TEXT,form_type TEXT,work_order_code TEXT,total_count INT,accepted_count INT,repaired_count INT,scrap_count INT,result TEXT,cleanroom_request_id TEXT DEFAULT '',bom_revision_id TEXT DEFAULT '');
 CREATE TABLE bom_lines(id TEXT,section TEXT,item_name TEXT,item_code TEXT,quantity TEXT,unit TEXT,bom_revision_id TEXT,catalog_item_id TEXT DEFAULT '',notes TEXT DEFAULT '');
 CREATE TABLE inventory_catalog(id TEXT,code TEXT,base_unit TEXT);CREATE TABLE el009_line_policy(line_id TEXT,policy TEXT);CREATE TABLE el009_order_policy(order_id TEXT,policy TEXT);CREATE TABLE el009_policy_cutover(id TEXT,applied_at TEXT);
 CREATE TABLE assembly_consumptions(item_name TEXT,unit TEXT,quantity REAL,request_line_id TEXT,production_order_id TEXT,id TEXT,workflow_record_id TEXT,cleanroom_request_id TEXT);
 CREATE TABLE cleanroom_material_request_lines(id TEXT,bom_line_id TEXT,request_id TEXT);
 CREATE TABLE cleanroom_material_requests(id TEXT,request_no TEXT,production_order_id TEXT,bom_revision_id TEXT);
 CREATE TABLE inventory_items(id TEXT,warehouse_id TEXT,catalog_item_id TEXT);
 CREATE TABLE inventory_movements(id TEXT,movement_type TEXT,warehouse_id TEXT,item_id TEXT,unit TEXT,quantity REAL,reference_no TEXT);
 CREATE TABLE packaging_batches(id TEXT,packed_qty INT,scrap_qty INT,source_workflow_record_id TEXT);
 CREATE TABLE packaging_consumptions(bom_line_id TEXT,item_name TEXT,unit TEXT,quantity REAL,packaging_batch_id TEXT);`);
 const insert=(id,code,date)=>db.prepare('INSERT INTO production_orders VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,code,'P','محصول آزمایشی','B',1,date,100,'مسئول','released',date+'T08:00:00Z');
 insert('empty','WO-EMPTY','1405/08/05');insert('accepted','WO-ACCEPTED','1405/08/04');insert('packed','WO-PACKED','1405/08/03');
 db.exec(`INSERT INTO workflow_records(id,form_type,work_order_code,total_count,accepted_count,repaired_count,scrap_count,result) VALUES('W1','production','WO-ACCEPTED',12,8,2,2,'passed'),('W2','production','WO-PACKED',0,0,0,0,'passed');
 INSERT INTO packaging_batches VALUES('PK',7,1,'W2');
 INSERT INTO bom_lines(id,section,item_name,item_code,quantity,unit,bom_revision_id) VALUES('L','مونتاژ','قطعه','PART','2','عدد','B');`);
 let signedIn=true,allowed=true,reads=0;
 const adapter={prepare(sql){assert.match(sql,/^(SELECT|WITH) /);reads++;const statement=db.prepare(sql);const run=args=>({all:async()=>({results:statement.all(...args)}),first:async()=>statement.get(...args)});return {...run([]),bind:(...args)=>run(args)};}};
 const mod={exports:{}};
 new Function('require','module','exports',ts.transpileModule(readFileSync(new URL('../app/api/consumption-variance/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(name=>{
  if(name==='../../../db')return{getD1:()=>adapter};
  if(name==='../../../db/warehouse-access')return{warehouseActionScope:()=>false};
  if(name==='../../../db/auth')return{hasRolePermission:()=>false,isProductionManager:()=>allowed,requireSessionUser:async()=>{if(!signedIn)throw Error('AUTH_REQUIRED');return{id:'usr-milad-zamani',roleTitle:allowed?'مدیر کارخانه':'مشاهده'};}};
  return require(name);
 },mod,mod.exports);
 return{db,get:async query=>{const r=await mod.exports.GET(new Request('http://local/api/consumption-variance'+query));return{status:r.status,data:await r.json()};},state:(s,a)=>{signedIn=s;allowed=a;},reads:()=>reads};
}
test('variance defaults to latest actual output instead of newest empty order and reports output on every option',async()=>{
 const f=fixture();try{const {status,data}=await f.get('');assert.equal(status,200);assert.equal(data.selectedId,'accepted');assert.equal(data.report.summary.accepted,10);assert.equal(data.orders.find(o=>o.id==='accepted').acceptedQty,10);assert.equal(data.orders.find(o=>o.id==='packed').packedQty,7);assert.equal(data.orders.find(o=>o.id==='empty').acceptedQty,0);}finally{f.db.close();}
});
test('EL009 variance uses a proven current policy and marks mixed old/new activity unknown',async()=>{
 const f=fixture();try{
  f.db.exec("ALTER TABLE assembly_consumptions ADD COLUMN created_at TEXT;ALTER TABLE packaging_consumptions ADD COLUMN created_at TEXT;ALTER TABLE workflow_records ADD COLUMN created_at TEXT;ALTER TABLE packaging_batches ADD COLUMN created_at TEXT;INSERT INTO inventory_catalog VALUES('C','EL009','رول');INSERT INTO bom_lines(id,section,item_name,item_code,quantity,unit,bom_revision_id,catalog_item_id,notes) VALUES('EL','بسته‌بندی','لیبل','EL009','1','عدد','B','C','');INSERT INTO el009_line_policy VALUES('EL','owner-500-v1');INSERT INTO el009_order_policy VALUES('accepted','owner-500-v1');INSERT INTO el009_policy_cutover VALUES('owner-500-v1','2026-11-17 12:00:00');INSERT INTO packaging_batches VALUES('PK2',10,0,'W1','2026-11-17 12:01:00');INSERT INTO packaging_consumptions VALUES('EL','لیبل','رول',0.02,'PK2','2026-11-17 12:01:00')");
  let row=(await f.get('?orderId=accepted')).data.report.rows.find(x=>x.bomLineId==='EL');assert.equal(row.standardQty,0.02);assert.equal(row.varianceQty,0);assert.equal(row.unit,'رول');
  f.db.exec("UPDATE el009_order_policy SET policy='legacy-v1' WHERE order_id='accepted'");row=(await f.get('?orderId=accepted')).data.report.rows.find(x=>x.bomLineId==='EL');assert.equal(row.status,'unconfigured');assert.equal(row.standardQty,null);assert.equal(row.varianceQty,null);assert.match(row.quantityError,/قابل اثبات نیست/);
  f.db.exec("DELETE FROM packaging_consumptions WHERE bom_line_id='EL'");row=(await f.get('?orderId=accepted')).data.report.rows.find(x=>x.bomLineId==='EL');assert.equal(row.standardQty,null,'post-cutover output is unknown even without a label movement');
 }finally{f.db.close();}
});
test('packed output alone is eligible, while no output returns an explicit empty state',async()=>{
 const f=fixture();try{f.db.exec("DELETE FROM workflow_records WHERE id='W1'");assert.equal((await f.get('')).data.selectedId,'packed');f.db.exec('DELETE FROM packaging_batches');const {data}=await f.get('');assert.equal(data.selectedId,'');assert.equal(data.report,null);assert.equal(data.orders.length,3);}finally{f.db.close();}
});
test('variance keeps old authenticity consumption and counts only the batches requiring its exact BOM row',async t=>{
 const f=fixture();t.after(()=>f.db.close());
 f.db.exec(`ALTER TABLE packaging_batches ADD COLUMN bom_revision_id TEXT DEFAULT '';
  CREATE TABLE packaging_carton_stages(packaging_batch_id TEXT PRIMARY KEY,recipe_json TEXT NOT NULL);
  UPDATE packaging_batches SET bom_revision_id='B' WHERE id='PK';
  INSERT INTO bom_lines(id,section,item_name,item_code,quantity,unit,bom_revision_id)
   VALUES('AUTH','بسته‌بندی','برچسب اصالت','EL006','1','عدد','B'),('LABEL','بسته‌بندی','لیبل محصول','EL022','1','عدد','B');
  INSERT INTO packaging_batches VALUES('NEW',13,0,'W2','B'),('OTHER',3,0,'W2','other-bom');
  INSERT INTO packaging_carton_stages VALUES('PK','malformed'),('NEW','{"authenticityExcludedBomLineIds":["AUTH","AUTH"]}'),('OTHER','{"authenticityExcludedBomLineIds":["AUTH"]}');
  INSERT INTO packaging_consumptions VALUES('AUTH','برچسب اصالت','عدد',7,'PK'),('LABEL','لیبل محصول','عدد',7,'PK'),('LABEL','لیبل محصول','عدد',13,'NEW'),('LABEL','لیبل محصول','عدد',3,'OTHER');`);
 const before=f.db.prepare('SELECT total_changes() n').get().n;
 const {status,data}=await f.get('?orderId=packed');
 assert.equal(status,200,JSON.stringify(data));
 const report=data.report,values=id=>{const row=report.rows.find(row=>row.bomLineId===id);return [row.basisQty,row.standardQty,row.actualQty,row.varianceQty];};
 assert.equal(report.summary.packed,23);
 assert.deepEqual(values('AUTH'),[10,10,7,-3]);
 assert.deepEqual(values('LABEL'),[23,23,23,0]);
 assert.equal(f.db.prepare('SELECT total_changes() n').get().n,before);
});
test('default output is not hidden behind the 300 most recent empty orders',async()=>{
 const f=fixture();try{for(let i=0;i<305;i++)f.db.prepare('INSERT INTO production_orders SELECT ?,?,plan_id,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,status,created_at FROM production_orders WHERE id=?').run('N'+i,'WO-N'+i,'empty');assert.equal((await f.get('')).data.selectedId,'accepted');}finally{f.db.close();}
});
test('cancelled production cannot qualify a default order or inflate production and packaging bases',async()=>{
 const f=fixture();try{
  f.db.exec(`INSERT INTO production_orders SELECT 'cancelled-only','WO-CANCELLED',plan_id,product_name,bom_revision_id,bom_revision_no,'1405/08/06',target_count,responsible_name,status,created_at FROM production_orders WHERE id='empty';
  INSERT INTO workflow_records(id,form_type,work_order_code,total_count,accepted_count,repaired_count,scrap_count,result) VALUES('VOID','production','WO-CANCELLED',100,90,10,0,'cancelled');
  INSERT INTO packaging_batches VALUES('PK-VOID',100,1,'VOID');`);
  const {data}=await f.get('');assert.equal(data.selectedId,'accepted');const cancelled=data.orders.find(o=>o.id==='cancelled-only');assert.equal(cancelled.acceptedQty,0);assert.equal(cancelled.packedQty,0);
  const direct=(await f.get('?orderId=cancelled-only')).data.report;assert.equal(direct.summary.accepted,0);assert.equal(direct.summary.packed,0);assert.equal(direct.summary.processed,0);assert.equal(direct.rows[0].status,'no_basis');
  assert.equal(f.db.prepare("SELECT result FROM workflow_records WHERE id='VOID'").get().result,'cancelled');assert.equal(f.db.prepare("SELECT packed_qty n FROM packaging_batches WHERE id='PK-VOID'").get().n,100);
 }finally{f.db.close();}
});
test('server order search can discover empty orders after 305 output orders and pages the complete output cohort',async()=>{
 const f=fixture();try{
  for(let i=0;i<305;i++){
   f.db.prepare('INSERT INTO production_orders SELECT ?,?,plan_id,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,status,created_at FROM production_orders WHERE id=?').run('OUTPUT-'+i,'WO-OUTPUT-'+i,'accepted');
   f.db.prepare("INSERT INTO workflow_records(id,form_type,work_order_code,total_count,accepted_count,repaired_count,scrap_count,result) VALUES(?,'production',?,1,1,0,0,'passed')").run('ROW-'+i,'WO-OUTPUT-'+i);
  }
  const all=await f.get('?ordersOnly=1&outputOnly=0&q=WO-EMPTY');assert.equal(all.status,200);assert.deepEqual(all.data.orders.map(o=>o.id),['empty']);assert.equal('report' in all.data,false);
  assert.equal((await f.get('?ordersOnly=1&outputOnly=1&q=WO-EMPTY')).data.orders.length,0);
  assert.equal((await f.get('?ordersOnly=1&outputOnly=0&q='+encodeURIComponent('۱۴۰۵/۰۸/۰۵'))).data.orders[0].id,'empty');
  assert.deepEqual((await f.get('?ordersOnly=1&q=WO-OUTPUT-304')).data.orders.map(o=>o.id),['OUTPUT-304']);
  assert.equal((await f.get('?ordersOnly=1&q='+encodeURIComponent('%'))).data.orders.length,0,'search wildcards are literal text');
  assert.equal((await f.get('?ordersOnly=1&q='+encodeURIComponent('محصول آزمايشي'))).data.orders.length,50,'Arabic variants normalize before server matching');
  let cursor='',total=0,ids=new Set();do{const {status,data}=await f.get('?ordersOnly=1&outputOnly=1'+(cursor?'&cursor='+encodeURIComponent(cursor):''));assert.equal(status,200);assert.ok(data.orders.length<=50);for(const order of data.orders)ids.add(order.id);total+=data.orders.length;cursor=data.nextCursor;}while(cursor);
  assert.equal(total,307);assert.equal(ids.size,307);assert.equal((await f.get('?ordersOnly=1&cursor=invalid')).status,400);
 }finally{f.db.close();}
});
test('explicit empty order remains addressable; invalid IDs never silently choose another order',async()=>{
 const f=fixture();try{assert.equal((await f.get('?orderId=empty')).data.selectedId,'empty');assert.equal((await f.get('?orderId=missing')).status,404);}finally{f.db.close();}
});
test('variance authorization precedes all reads and report requests never mutate SQLite',async()=>{
 const f=fixture();try{f.state(false,false);assert.equal((await f.get('')).status,401);assert.equal((await f.get('?ordersOnly=1')).status,401);f.state(true,false);assert.equal((await f.get('')).status,403);assert.equal((await f.get('?ordersOnly=1')).status,403);assert.equal(f.reads(),0);f.state(true,true);const before=f.db.prepare('SELECT total_changes() n').get().n;await f.get('');await f.get('?ordersOnly=1');assert.equal(f.db.prepare('SELECT total_changes() n').get().n,before);}finally{f.db.close();}
});

test('variance restricts BOM rows and accepted quantities to the selected order across a revision change',async t=>{
 const f=fixture();t.after(()=>f.db.close());
 f.db.exec(`CREATE TABLE bom_revisions(id TEXT PRIMARY KEY,revision_no INTEGER);
   INSERT INTO bom_revisions VALUES('B',1),('B2',2),('OTHER',1);
   UPDATE workflow_records SET bom_revision_id='B';
   INSERT INTO bom_lines(id,section,item_name,item_code,quantity,unit,bom_revision_id)
     VALUES('L2','مونتاژ','قطعه جدید','NEW','3','عدد','B2'),('LX','مونتاژ','قطعه دیگر','OTHER','9','عدد','OTHER');`);
 f.db.exec(readFileSync(new URL('../drizzle/0157_bom_plan_cutovers.sql',import.meta.url),'utf8'));
 const read=async id=>{
   const {status,data}=await f.get('?orderId='+id);
   assert.equal(status,200,JSON.stringify(data));
   return data.report.rows.map(row=>[row.bomLineId,row.standardQty]).sort();
 };
 assert.deepEqual(await read('accepted'),[['L',20]]);
 f.db.exec(`INSERT INTO bom_plan_cutovers(scope,entity_id,source_revision_id,target_revision_id,prior_binding_id,target_count,remaining_count,module_watermark,actor_id,actor_name,reason)
     VALUES('order','accepted','B','B2','B',100,88,0,'owner','owner','fixture');
   UPDATE production_orders SET bom_revision_id='B2',bom_revision_no=2 WHERE id='accepted';
   INSERT INTO workflow_records(id,form_type,work_order_code,total_count,accepted_count,repaired_count,scrap_count,result,bom_revision_id) VALUES('W3','production','WO-ACCEPTED',4,4,0,0,'passed','B2'),
     ('W4','production','WO-PACKED',5,5,0,0,'passed','B');`);
 assert.deepEqual(await read('accepted'),[['L',20],['L2',12]]);
 assert.deepEqual(await read('packed'),[['L',10]]);
});
