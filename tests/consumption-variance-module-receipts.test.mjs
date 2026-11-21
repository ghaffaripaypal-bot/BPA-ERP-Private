import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';

const require = createRequire(new URL('../app/api/consumption-variance/route.ts', import.meta.url));

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE production_plans(id TEXT,plan_month TEXT);
    CREATE TABLE production_orders(id TEXT,order_code TEXT,plan_id TEXT,product_name TEXT,bom_revision_id TEXT,bom_revision_no INT,work_date TEXT,target_count INT,responsible_name TEXT,status TEXT,created_at TEXT);
    CREATE TABLE workflow_records(id TEXT,form_type TEXT,work_order_code TEXT,total_count INT,accepted_count INT,repaired_count INT,scrap_count INT,result TEXT);
    CREATE TABLE bom_lines(id TEXT,section TEXT,item_name TEXT,item_code TEXT,quantity TEXT,unit TEXT,bom_revision_id TEXT,catalog_item_id TEXT DEFAULT '',notes TEXT DEFAULT '');
    CREATE TABLE inventory_catalog(id TEXT,code TEXT,base_unit TEXT);
    CREATE TABLE el009_line_policy(line_id TEXT,policy TEXT);
    CREATE TABLE el009_order_policy(order_id TEXT,policy TEXT);
    CREATE TABLE el009_policy_cutover(id TEXT,applied_at TEXT);
    CREATE TABLE assembly_consumptions(item_name TEXT,unit TEXT,quantity REAL,request_line_id TEXT,production_order_id TEXT);
    CREATE TABLE cleanroom_material_request_lines(id TEXT,bom_line_id TEXT);
    CREATE TABLE packaging_batches(id TEXT,packed_qty INT,scrap_qty INT,source_workflow_record_id TEXT);
    CREATE TABLE packaging_consumptions(bom_line_id TEXT,item_name TEXT,unit TEXT,quantity REAL,packaging_batch_id TEXT);
    CREATE TABLE module_records(id TEXT,work_order TEXT,product_name TEXT);
    CREATE TABLE assembly_module_receipts(id TEXT,record_id TEXT,revision_no INT,receipt_json TEXT);
    INSERT INTO production_orders VALUES('accepted','WO-ACCEPTED','P','استپلر 60P','B',1,'1405/08/04',100,'مسئول','released','1405/08/04T08:00:00Z');
    INSERT INTO workflow_records VALUES('W1','production','WO-ACCEPTED',10,10,0,0,'passed');
    INSERT INTO bom_lines(id,section,item_name,item_code,quantity,unit,bom_revision_id,catalog_item_id) VALUES('L','مونتاژ','پوشر زرد','PUSH','1','عدد','B','C-PUSH');
    INSERT INTO inventory_catalog VALUES('C-PUSH','ES012','عدد');`);
  const adapter = {prepare(sql){assert.match(sql,/^SELECT /);const statement=db.prepare(sql);const run=args=>({all:async()=>({results:statement.all(...args)}),first:async()=>statement.get(...args)});return {...run([]),bind:(...args)=>run(args)};}};
  const mod = {exports:{}};
  new Function('require','module','exports',ts.transpileModule(readFileSync(new URL('../app/api/consumption-variance/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(name=>{
    if(name==='../../../db')return{getD1:()=>adapter};
    if(name==='../../../db/auth')return{isProductionManager:()=>true,requireSessionUser:async()=>({id:'usr-milad-zamani',roleTitle:'مدیر کارخانه'})};
    return require(name);
  },mod,mod.exports);
  return {db,get:async query=>{const r=await mod.exports.GET(new Request('http://local/api/consumption-variance'+query));return{status:r.status,data:await r.json()};}};
}

test('direct module receipts fill assembly actuals when cleanroom request consumption is absent', async () => {
  const f = fixture();
  try {
    const receipt = {status:'applied',allocations:[{kind:'direct',itemName:'پوشر زرد',unit:'عدد',quantity:10,catalogItemId:'C-PUSH'}]};
    f.db.exec("INSERT INTO module_records VALUES('MOD-1','WO-ACCEPTED','استپلر 60P')");
    f.db.prepare('INSERT INTO assembly_module_receipts VALUES(?,?,?,?)').run('R1','MOD-1',1,JSON.stringify(receipt));
    const {status,data} = await f.get('?orderId=accepted');
    assert.equal(status,200);
    const row = data.report.rows.find(r => r.bomLineId === 'L');
    assert.equal(row.actualQty,10);
    assert.equal(row.standardQty,10);
    assert.equal(row.varianceQty,0);
    assert.equal(row.status,'balanced');
  } finally { f.db.close(); }
});

test('cleanroom request consumption wins over the same module receipt so actuals are not doubled', async () => {
  const f = fixture();
  try {
    const receipt = {status:'applied',allocations:[{kind:'direct',itemName:'پوشر زرد',unit:'عدد',quantity:10,catalogItemId:'C-PUSH'}]};
    f.db.exec("INSERT INTO module_records VALUES('MOD-1','WO-ACCEPTED','استپلر 60P');");
    f.db.prepare('INSERT INTO assembly_module_receipts VALUES(?,?,?,?)').run('R1','MOD-1',1,JSON.stringify(receipt));
    f.db.exec("INSERT INTO cleanroom_material_request_lines VALUES('RL','L');");
    f.db.exec("INSERT INTO assembly_consumptions VALUES('پوشر زرد','عدد',10,'RL','accepted');");
    const row = (await f.get('?orderId=accepted')).data.report.rows.find(r => r.bomLineId === 'L');
    assert.equal(row.actualQty,10);
    assert.equal(row.status,'balanced');
  } finally { f.db.close(); }
});
