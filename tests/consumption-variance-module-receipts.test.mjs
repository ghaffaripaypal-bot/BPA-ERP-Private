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
    CREATE TABLE workflow_records(id TEXT,form_type TEXT,work_order_code TEXT,total_count INT,accepted_count INT,repaired_count INT,scrap_count INT,result TEXT,cleanroom_request_id TEXT DEFAULT '',bom_revision_id TEXT DEFAULT '');
    CREATE TABLE bom_lines(id TEXT,section TEXT,item_name TEXT,item_code TEXT,quantity TEXT,unit TEXT,bom_revision_id TEXT,catalog_item_id TEXT DEFAULT '',notes TEXT DEFAULT '');
    CREATE TABLE inventory_catalog(id TEXT,code TEXT,base_unit TEXT);
    CREATE TABLE el009_line_policy(line_id TEXT,policy TEXT);
    CREATE TABLE el009_order_policy(order_id TEXT,policy TEXT);
    CREATE TABLE el009_policy_cutover(id TEXT,applied_at TEXT);
    CREATE TABLE assembly_consumptions(item_name TEXT,unit TEXT,quantity REAL,request_line_id TEXT,production_order_id TEXT,id TEXT,workflow_record_id TEXT,cleanroom_request_id TEXT);
    CREATE TABLE cleanroom_material_request_lines(id TEXT,bom_line_id TEXT,request_id TEXT);
    CREATE TABLE cleanroom_material_requests(id TEXT,request_no TEXT,production_order_id TEXT,bom_revision_id TEXT);
    CREATE TABLE inventory_items(id TEXT,warehouse_id TEXT,catalog_item_id TEXT);
    CREATE TABLE inventory_movements(id TEXT,movement_type TEXT,warehouse_id TEXT,item_id TEXT,unit TEXT,quantity REAL,reference_no TEXT);
    CREATE TABLE packaging_batches(id TEXT,packed_qty INT,scrap_qty INT,source_workflow_record_id TEXT);
    CREATE TABLE packaging_consumptions(bom_line_id TEXT,item_name TEXT,unit TEXT,quantity REAL,packaging_batch_id TEXT);
    CREATE TABLE module_records(id TEXT,work_order TEXT,product_name TEXT);
    CREATE TABLE assembly_module_receipts(id TEXT,record_id TEXT,revision_no INT,receipt_json TEXT);
    INSERT INTO production_orders VALUES('accepted','WO-ACCEPTED','P','استپلر 60P','B',1,'1405/08/04',100,'مسئول','released','1405/08/04T08:00:00Z');
    INSERT INTO workflow_records(id,form_type,work_order_code,total_count,accepted_count,repaired_count,scrap_count,result) VALUES('W1','production','WO-ACCEPTED',10,10,0,0,'passed');
    INSERT INTO bom_lines(id,section,item_name,item_code,quantity,unit,bom_revision_id,catalog_item_id) VALUES('L','مونتاژ','پوشر زرد','PUSH','1','عدد','B','C-PUSH');
    INSERT INTO inventory_catalog VALUES('C-PUSH','ES012','عدد');`);
  const adapter = {prepare(sql){assert.match(sql,/^(SELECT|WITH) /);const statement=db.prepare(sql);const run=args=>({all:async()=>({results:statement.all(...args)}),first:async()=>statement.get(...args)});return {...run([]),bind:(...args)=>run(args)};}};
  const mod = {exports:{}};
  new Function('require','module','exports',ts.transpileModule(readFileSync(new URL('../app/api/consumption-variance/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(name=>{
    if(name==='../../../db')return{getD1:()=>adapter};
    if(name==='../../../db/warehouse-access')return{warehouseActionScope:()=>false};
    if(name==='../../../db/auth')return{hasRolePermission:()=>true,isProductionManager:()=>true,requireSessionUser:async()=>({id:'usr-milad-zamani',roleTitle:'مدیر کارخانه'})};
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

test('legacy cleanroom and module consumption without proof leaves the actual and variance unknown', async () => {
  const f = fixture();
  try {
    const receipt = {status:'applied',allocations:[{kind:'direct',itemName:'پوشر زرد',unit:'عدد',quantity:100,catalogItemId:'C-PUSH'}]};
    f.db.exec("INSERT INTO module_records VALUES('MOD-1','WO-ACCEPTED','استپلر 60P');");
    f.db.prepare('INSERT INTO assembly_module_receipts VALUES(?,?,?,?)').run('R1','MOD-1',1,JSON.stringify(receipt));
    f.db.exec(`INSERT INTO cleanroom_material_requests VALUES('REQ','REQ-OLD','accepted','B');
      INSERT INTO cleanroom_material_request_lines VALUES('RL','L','REQ');
      INSERT INTO inventory_items VALUES('CRASM-RL','WH-ASSEMBLY','C-PUSH');
      UPDATE workflow_records SET cleanroom_request_id='REQ',bom_revision_id='B' WHERE id='W1';
      INSERT INTO assembly_consumptions VALUES('پوشر زرد','عدد',12,'RL','accepted','A1','W1','REQ');
      INSERT INTO assembly_consumptions VALUES('پوشر زرد','عدد',-2,'RL','accepted','A2','W1','REQ');`);
    const row = (await f.get('?orderId=accepted')).data.report.rows.find(r => r.bomLineId === 'L');
    assert.deepEqual([row.actualQty,row.varianceQty,row.variancePercent,row.status],[null,null,null,'unknown_actual']);
    assert.equal(row.actualUnknownReason,'provenance');
    assert.deepEqual(row.actualSources.map(source => [source.kind,source.quantity]).sort(),
      [['receipt',100],['request',-2],['request',12]]);
  } finally { f.db.close(); }
});

test('packaging and raw material rows do not make a module receipt assembly match ambiguous', async () => {
  const f = fixture();
  try {
    f.db.exec(`INSERT INTO bom_lines(id,section,item_name,item_code,quantity,unit,bom_revision_id,catalog_item_id)
        VALUES('L-PACK','بسته‌بندی','پوشر زرد','PUSH','1','عدد','B','C-PUSH'),
          ('L-RAW','مواد اولیه','پوشر زرد','PUSH','1','عدد','B','C-PUSH');
      INSERT INTO module_records VALUES('MOD-1','WO-ACCEPTED','استپلر 60P');`);
    const allocations = [
      {kind:'direct',itemName:'پوشر زرد',unit:'عدد',quantity:6,catalogItemId:'C-PUSH'},
      {kind:'direct',itemName:'پوشر زرد',unit:'عدد',quantity:4},
    ];
    f.db.prepare('INSERT INTO assembly_module_receipts VALUES(?,?,?,?)').run('R1','MOD-1',1,JSON.stringify({status:'applied',allocations}));
    const {status,data} = await f.get('?orderId=accepted');
    assert.equal(status,200);
    const byId = new Map(data.report.rows.map(row => [row.bomLineId,row]));
    assert.deepEqual([byId.get('L').actualQty,byId.get('L-PACK').actualQty,byId.has('L-RAW')],[10,0,false]);
  } finally { f.db.close(); }
});

test('one direct allocation belongs to its catalog ID among same-name BOM rows', async () => {
  const f = fixture();
  try {
    f.db.exec(`INSERT INTO bom_lines(id,section,item_name,item_code,quantity,unit,bom_revision_id,catalog_item_id)
        VALUES('L-OTHER','مونتاژ','پوشر زرد','OTHER','1','عدد','B','C-OTHER');
      INSERT INTO inventory_catalog VALUES('C-OTHER','OTHER','عدد');
      INSERT INTO module_records VALUES('MOD-1','WO-ACCEPTED','استپلر 60P');`);
    const allocations = [{kind:'direct',itemName:'پوشر زرد',unit:'عدد',quantity:100,catalogItemId:'C-PUSH'}];
    const insertReceipt = f.db.prepare('INSERT INTO assembly_module_receipts VALUES(?,?,?,?)');
    insertReceipt.run('R1','MOD-1',1,JSON.stringify({status:'applied',allocations}));
    const {status,data} = await f.get('?orderId=accepted');
    assert.equal(status,200);
    const byId = new Map(data.report.rows.map(row => [row.bomLineId,row]));
    assert.deepEqual([byId.get('L').actualQty,byId.get('L-OTHER').actualQty],[100,0]);
    assert.deepEqual([byId.get('L').unit,byId.get('L').varianceQty,byId.get('L-OTHER').status],['عدد',90,'missing_actual']);
    allocations.push(
      {kind:'direct',itemName:'پوشر زرد',unit:'عدد',quantity:40,catalogItemId:'C-UNKNOWN'},
      {kind:'direct',itemName:'پوشر زرد',unit:'عدد',quantity:30},
    );
    insertReceipt.run('R2','MOD-1',2,JSON.stringify({status:'applied',allocations}));
    const revision = new Map((await f.get('?orderId=accepted')).data.report.rows.map(row => [row.bomLineId,row]));
    assert.deepEqual([revision.get('L').actualQty,revision.get('L-OTHER').actualQty],[100,0]);
    insertReceipt.run('R3','MOD-1',3,JSON.stringify({status:'cancelled',allocations:[]}));
    const cancelled = new Map((await f.get('?orderId=accepted')).data.report.rows.map(row => [row.bomLineId,row]));
    assert.deepEqual([cancelled.get('L').actualQty,cancelled.get('L-OTHER').actualQty],[0,0]);
  } finally { f.db.close(); }
});

test('a legacy direct allocation matches a unique name and an ambiguous catalog ID stays unassigned', async () => {
  const f = fixture();
  try {
    f.db.exec("INSERT INTO module_records VALUES('MOD-1','accepted','استپلر 60P');");
    const allocations = [
      {kind:'direct',name:'پوشر زرد',unit:'عدد',quantity:4,catalogItemId:''},
      {kind:'direct',itemName:'نام قدیمی پوشر',unit:'عدد',quantity:6,catalogItemId:'C-PUSH'},
      {kind:'reuse_custody',itemName:'پوشر زرد',unit:'عدد',quantity:40,catalogItemId:'C-PUSH'},
    ];
    f.db.prepare('INSERT INTO assembly_module_receipts VALUES(?,?,?,?)').run('R1','MOD-1',1,JSON.stringify({status:'applied',allocations}));
    const original = (await f.get('?orderId=accepted')).data.report.rows[0];
    assert.deepEqual([original.actualQty,original.status],[10,'balanced']);
    f.db.exec(`INSERT INTO bom_lines(id,section,item_name,item_code,quantity,unit,bom_revision_id,catalog_item_id)
      VALUES('L-DUP','مونتاژ','پوشر دوم','PUSH','1','عدد','B','C-PUSH');`);
    const rows = new Map((await f.get('?orderId=accepted')).data.report.rows.map(row => [row.bomLineId,row]));
    assert.deepEqual([rows.get('L').actualQty,rows.get('L-DUP').actualQty],[4,0]);
  } finally { f.db.close(); }
});

test('direct allocations before and after a BOM amendment match their own revision', async () => {
  const f = fixture();
  try {
    f.db.exec(`CREATE TABLE bom_revisions(id TEXT PRIMARY KEY,revision_no INTEGER);
      INSERT INTO bom_revisions VALUES('B',1),('B2',2);
      INSERT INTO bom_lines(id,section,item_name,item_code,quantity,unit,bom_revision_id,catalog_item_id)
        VALUES('L-NEW','مونتاژ','پوشر زرد','PUSH','1','عدد','B2','C-PUSH');
      INSERT INTO module_records VALUES('BEFORE','WO-ACCEPTED','استپلر 60P');`);
    f.db.exec(readFileSync(new URL('../drizzle/0157_bom_plan_cutovers.sql',import.meta.url),'utf8'));
    f.db.exec(`INSERT INTO bom_plan_cutovers(scope,entity_id,source_revision_id,target_revision_id,prior_binding_id,target_count,remaining_count,module_watermark,actor_id,actor_name,reason)
        VALUES('order','accepted','B','B2','B',100,90,(SELECT rowid FROM module_records WHERE id='BEFORE'),'fixture','fixture','fixture');
      UPDATE production_orders SET bom_revision_id='B2',bom_revision_no=2 WHERE id='accepted';
      INSERT INTO module_records VALUES('AFTER','WO-ACCEPTED','استپلر 60P');`);
    const insertReceipt = f.db.prepare('INSERT INTO assembly_module_receipts VALUES(?,?,?,?)');
    for (const [id, quantity] of [['BEFORE',10],['AFTER',7]]) {
      const allocations = [{kind:'direct',itemName:'پوشر زرد',unit:'عدد',quantity,catalogItemId:'C-PUSH'}];
      insertReceipt.run('R-'+id,id,1,JSON.stringify({status:'applied',allocations}));
    }
    const {status,data} = await f.get('?orderId=accepted');
    assert.equal(status,200);
    const byId = new Map(data.report.rows.map(row => [row.bomLineId,row]));
    assert.deepEqual([byId.get('L').actualQty,byId.get('L-NEW').actualQty],[10,7]);
  } finally { f.db.close(); }
});
