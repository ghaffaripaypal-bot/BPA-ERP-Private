import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { prepareBackupRestore, BackupValidationError } from '../app/lib/backup-restore-plan.mjs';

const root = new URL('../', import.meta.url);
const moduleUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const compile = source => ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
let engineSource=readFileSync(new URL('db/backups.ts',root),'utf8');
for(const dependency of ['../app/lib/full-backup-health.mjs','../deployment/node-host/full-backup-runs.mjs'])
  engineSource=engineSource.replace(`'${dependency}'`,JSON.stringify(new URL(dependency,new URL('db/backups.ts',root)).href));
const engineUrl = moduleUrl(compile(engineSource));
const engine = await import(engineUrl);
let database, beforeBatch, batches, r2Deletes, prepared=[];
function adapter() {
  return { prepare(sql) { prepared.push(sql); let args=[]; return { sql, bind(...values){args=values;return this;},
    async all(){return {results:database.prepare(sql).all(...args)};}, async first(){return database.prepare(sql).get(...args)??null;},
    async run(){return /^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql)?{results:database.prepare(sql).all(...args),meta:{changes:0}}:{results:[],meta:{changes:database.prepare(sql).run(...args).changes}};}
  }; }, async batch(statements) {
    batches++; if(beforeBatch&&statements.some(s=>s.sql.includes('BACKUP_RESTORE_CONFLICT'))){const hook=beforeBatch;beforeBatch=null;await hook();}
    database.exec('BEGIN'); try {const results=[];for(const statement of statements)results.push(await statement.run());database.exec('COMMIT');return results;}catch(error){database.exec('ROLLBACK');throw error;}
  }};
}
function setup(full=false) {
  database?.close(); database=new DatabaseSync(':memory:');database.exec('PRAGMA foreign_keys=ON'); beforeBatch=null;batches=0;r2Deletes=0;prepared=[];
  if(full)for(const file of readdirSync(new URL('drizzle/',root)).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort())database.exec(readFileSync(new URL(`drizzle/${file}`,root),'utf8'));
  else database.exec(`CREATE TABLE parent(id TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE child(id TEXT PRIMARY KEY,parent_id TEXT NOT NULL REFERENCES parent(id) ON DELETE RESTRICT,value TEXT NOT NULL);
    CREATE TABLE factory_users(id TEXT PRIMARY KEY, secret TEXT NOT NULL); INSERT INTO factory_users VALUES('KEEP','test-only-secret');
    INSERT INTO parent VALUES('P','current'); INSERT INTO child VALUES('C','P','current-child');`);
  return adapter();
}
test('backup snapshot reads every operational table within one transaction and excludes accounts',async()=>{
  const d1=setup();const snapshot=await engine.createBackupSnapshot(d1,'test');
  assert.equal(batches,1);assert.deepEqual(snapshot.tables,['child','parent']);assert.equal(snapshot.schemaVersion,57);assert.ok(!JSON.stringify(snapshot).includes('test-only-secret'));
});
test('logical backup cannot rewrite a published operational recipe or historical module pin',async()=>{
 const d1=setup(true);
 database.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','V','1405/07/29','test','U','test');
 INSERT INTO assembly_flow_recipe_revisions(id,flow_version_id,revision_no,previous_id,recipes_json,reason,actor_id,actor_name) VALUES('R','V',1,'','{}','test','U','test');
 INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('M','module','{"assemblyRecipeStageKey":"stage","assemblyRecipeRevisionId":"R"}');`);
 const snapshot=await engine.createBackupSnapshot(d1,'test');
 const missingRecipe=structuredClone(snapshot);missingRecipe.data.assembly_flow_recipe_revisions=[];
 await assert.rejects(prepareBackupRestore(d1,missingRecipe,snapshot,snapshot.tables),/تعریف نسخه‌دار مصرف/);
 const badPin=structuredClone(snapshot);badPin.data.record_operation_details[0].details_json='{}';
 await assert.rejects(prepareBackupRestore(d1,badPin,snapshot,snapshot.tables),/تعریف نسخه‌دار مصرف/);
 await d1.batch((await prepareBackupRestore(d1,snapshot,snapshot,snapshot.tables)).statements);
 assert.equal(database.prepare("SELECT id FROM assembly_flow_recipe_revisions").get().id,'R');
});
test('restore protects unknown-Lot receipts and book settlement while replacing ordinary stock rows',async()=>{
 const d1=setup(true);
 database.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,current_qty) VALUES('RETURN','RAW','ماده',12),('ORDINARY','RAW','ماده',9);
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name,delivered_kg) VALUES('BOOK','REF','1405/08/25','M','ORDINARY','ماده',25,'U','نام',13);
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name,delivered_kg,delivery_original_kg,consumed_kg,status)
 VALUES('REISSUED','RE-REF','1405/08/25','M','RETURN','ماده',2,'U','نام',2,2,2,'consumed');
 INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name)
 VALUES('RECEIPT','injection','confirm_report_return','workflow','REPORT','برگشت','{"physicalLotStatus":"unknown","settlements":[{"requestId":"BOOK"}]}','G','انباردار');
 INSERT INTO injection_return_stock_origins(item_id,return_audit_id) VALUES('RETURN','RECEIPT');`);
 database.exec(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,movement_date,reference_no,created_by_user_id,created_by_name)
  VALUES('RETURN-MOV','return','RAW','RETURN','ماده','کیلوگرم',12,'1405/08/25','RECEIPT','G','انباردار');`);
 const current=await engine.createBackupSnapshot(d1,'test');
 const missing=structuredClone(current);missing.data.injection_return_stock_origins=[];
 await assert.rejects(prepareBackupRestore(d1,missing,current,current.tables),/تسویهٔ دفتری/);
 const rewound=structuredClone(current);rewound.data.injection_material_requests[0].delivered_kg=25;
 await assert.rejects(prepareBackupRestore(d1,rewound,current,current.tables),/تسویهٔ دفتری/);
 const fakeAvailable=structuredClone(current), reissue=fakeAvailable.data.injection_material_requests.find(row=>row.id==='REISSUED');
 reissue.delivered_kg=3;reissue.status='in_use';
 await assert.rejects(prepareBackupRestore(d1,fakeAvailable,current,current.tables),/تسویهٔ دفتری/);
 const valid=structuredClone(current);valid.data.inventory_items.find(row=>row.id==='ORDINARY').current_qty=11;
 for(const row of valid.data.inventory_movements)delete row.invoice_no;
 await d1.batch((await prepareBackupRestore(d1,valid,current,current.tables)).statements);
 assert.deepEqual(database.prepare('SELECT current_qty FROM inventory_items ORDER BY id').all().map(row=>row.current_qty),[11,12]);
 assert.equal(database.prepare('SELECT return_audit_id FROM injection_return_stock_origins').get().return_audit_id,'RECEIPT');
 assert.deepEqual({...database.prepare('SELECT * FROM inventory_movements WHERE id=?').get('RETURN-MOV')},{...current.data.inventory_movements.find(row=>row.id==='RETURN-MOV')});
});
test('restore cannot drop a late injection return, its original delivery or the affected balance',async()=>{
 const d1=setup(true);
 database.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,current_qty) VALUES('LATE','RAW','ماده',70),('OTHER','RAW','مادهٔ دیگر',5);
  INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,
   requested_by_user_id,requested_by_name,delivered_kg,delivery_original_kg,consumed_kg,status)
  VALUES('LATE-REQ','LATE-REF','1405/07/01','M','LATE','ماده',50,'U','نام',50,50,30,'in_use');
  INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,movement_date,reference_no,created_by_user_id,created_by_name)
  VALUES('ORIGINAL-OUT','out','RAW','LATE','ماده','کیلوگرم',50,'1405/07/01','LATE-REF','G','انباردار'),
   ('LATE-IN','return','RAW','LATE','ماده','کیلوگرم',20,'1405/08/01','LATE-REF','G','انباردار');
  INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name)
  VALUES('LATE-AUDIT','injection','settle_late_return','injection_material_request','LATE-REQ','برگشت',
   '{"stockId":"LATE","movementId":"LATE-IN","totalReturnedKg":20}','G','انباردار');`);
 const current=await engine.createBackupSnapshot(d1,'test');
 for(const id of ['ORIGINAL-OUT','LATE-IN']){
  const target=structuredClone(current);
  target.data.inventory_movements=target.data.inventory_movements.filter(row=>row.id!==id);
  await assert.rejects(prepareBackupRestore(d1,target,current,current.tables),/تسویهٔ مواد تزریق/);
 }
 const oldBalance=structuredClone(current);
 oldBalance.data.inventory_items.find(row=>row.id==='LATE').current_qty=50;
 await assert.rejects(prepareBackupRestore(d1,oldBalance,current,current.tables),/تسویهٔ مواد تزریق/);
 const oldRequest=structuredClone(current);
 oldRequest.data.injection_material_requests.find(row=>row.id==='LATE-REQ').delivered_kg=30;
 await assert.rejects(prepareBackupRestore(d1,oldRequest,current,current.tables),/تسویهٔ مواد تزریق/);
 const target=structuredClone(current);
 target.data.inventory_items.find(row=>row.id==='OTHER').current_qty=6;
 await d1.batch((await prepareBackupRestore(d1,target,current,current.tables)).statements);
 assert.deepEqual(database.prepare("SELECT current_qty FROM inventory_items WHERE id IN ('LATE','OTHER') ORDER BY id").all().map(row=>row.current_qty),[70,6]);
 assert.equal(database.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE reference_no='LATE-REF'").get().n,2);
});
test('legacy injection request snapshots retain unknown softener and cannot erase newer values',async()=>{
 const d1=setup(true);database.exec("INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name) VALUES('REQ-OLD','R1','1405/08/19','M','MAT','مواد',1,'U','نام')");
 let current=await engine.createBackupSnapshot(d1,'test'),target=structuredClone(current);delete target.data.injection_material_requests[0].softener_weight_grams;
 const plan=await prepareBackupRestore(d1,target,current,current.tables);await d1.batch(plan.statements);
 assert.equal(database.prepare('SELECT softener_weight_grams AS n FROM injection_material_requests').get().n,null);
 database.prepare('UPDATE injection_material_requests SET softener_weight_grams=25 WHERE id=?').run('REQ-OLD');current=await engine.createBackupSnapshot(d1,'test');
 await assert.rejects(prepareBackupRestore(d1,target,current,current.tables),/نرم‌کننده/);assert.equal(database.prepare('SELECT softener_weight_grams AS n FROM injection_material_requests').get().n,25);
 const emptyTarget=structuredClone(target);emptyTarget.data.injection_material_requests=[];
 await assert.rejects(prepareBackupRestore(d1,emptyTarget,current,current.tables),/نرم‌کننده/);assert.equal(database.prepare('SELECT softener_weight_grams AS n FROM injection_material_requests').get().n,25);
});
test('valid parent and child restore is one transaction and preserves protected users',async()=>{
  const d1=setup();const current=await engine.createBackupSnapshot(d1,'test');const target=structuredClone(current);
  target.data.parent[0].value='old';target.data.child[0].value='old-child';
  const plan=await prepareBackupRestore(d1,target,current,current.tables);await d1.batch(plan.statements);
  assert.equal(database.prepare('SELECT value FROM parent').get().value,'old');assert.equal(database.prepare('SELECT value FROM child').get().value,'old-child');
  assert.equal(database.prepare('SELECT secret FROM factory_users').get().secret,'test-only-secret');
});
test('JSON restore can replace unrelated catalog and stock while retaining the audited Tyvek identities',async()=>{
  const d1=setup(true);
  database.exec(`INSERT INTO inventory_catalog(id,code,name,is_active) VALUES
    ('CAT-EE20C015-6','ET056','تایوک چاپ‌دار تروکار سایز 12',1),('OTHER','TEST','کالای دیگر',1);
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,current_qty) VALUES
    ('RELINKED','W1','CAT-EE20C015-6','تایوک چاپدار تروکار سایز 12',7),('ORDINARY','W1','OTHER','کالای دیگر',9);
    INSERT INTO inventory_movements(id,movement_type,item_id,warehouse_id,item_name,unit,quantity,movement_date,created_by_user_id,created_by_name) VALUES
    ('DROP-MOV','in','ORDINARY','W1','کالای دیگر','عدد',1,'1405/07/01','U','تست'),
    ('MERGE-MOV','initial_import','RELINKED','W1','تایوک ثبت قبلی','عدد',7,'1405/07/01','U','تست');
    INSERT INTO inventory_counts(id,count_no,warehouse_id,warehouse_name,count_date,status,created_by_user_id,created_by_name) VALUES
    ('DROP-COUNT','DROP-COUNT','W1','انبار','1405/07/01','approved','U','تست'),
    ('MERGE-COUNT','MERGE-COUNT','W1','انبار','1405/07/02','approved','U','تست');
    INSERT INTO inventory_count_lines(id,count_id,inventory_item_id,item_name,unit,system_qty) VALUES
    ('DROP-LINE','DROP-COUNT','ORDINARY','کالای دیگر','عدد',9),
    ('MERGE-LINE','MERGE-COUNT','RELINKED','تایوک ثبت قبلی','عدد',7);
    INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,created_by_user_id,created_by_name)
    VALUES('MERGE','inventory','inventory-catalog-consolidation:apply','inventory_catalog','CAT-E439A4E4-B','تست','{"lotIds":["RELINKED"]}','U','تست');`);
  const current=await engine.createBackupSnapshot(d1,'test');
  const valid=structuredClone(current);
  valid.data.inventory_catalog.find(row=>row.id==='OTHER').description='توضیح تازه';
  valid.data.inventory_items.find(row=>row.id==='ORDINARY').current_qty=12;
  const history={inventory_movements:'MERGE-MOV',inventory_counts:'MERGE-COUNT',inventory_count_lines:'MERGE-LINE'};
  const rowids=()=>Object.entries(history).map(([table,id])=>database.prepare(`SELECT rowid FROM ${table} WHERE id=?`).get(id).rowid);
  const originalRowids=rowids();
  for(const [table,id] of Object.entries(history))valid.data[table]=valid.data[table].filter(row=>row.id===id);
  const rewind=structuredClone(valid);
  rewind.data.inventory_catalog.push({...rewind.data.inventory_catalog.find(row=>row.code==='ET056'),id:'CAT-E439A4E4-B',code:'EP045'});
  rewind.data.inventory_items.find(row=>row.id==='RELINKED').catalog_item_id='CAT-E439A4E4-B';
  await assert.rejects(prepareBackupRestore(d1,rewind,current,current.tables),/شناسنامهٔ یکپارچه‌شده/);
  await d1.batch((await prepareBackupRestore(d1,valid,current,current.tables)).statements);
  assert.equal(database.prepare("SELECT description FROM inventory_catalog WHERE id='OTHER'").get().description,'توضیح تازه');
  assert.equal(database.prepare("SELECT current_qty FROM inventory_items WHERE id='ORDINARY'").get().current_qty,12);
  assert.equal(database.prepare("SELECT catalog_item_id FROM inventory_items WHERE id='RELINKED'").get().catalog_item_id,'CAT-EE20C015-6');
  assert.deepEqual(rowids(),originalRowids);
  assert.equal(database.prepare('SELECT audit_id AS id FROM inventory_catalog_consolidation_active').get().id,'MERGE');
  const afterMerge=await engine.createBackupSnapshot(d1,'test');
  database.exec("DELETE FROM audit_events WHERE id='MERGE'");
  const withoutAudit=await engine.createBackupSnapshot(d1,'test');
  await assert.rejects(prepareBackupRestore(d1,afterMerge,withoutAudit,withoutAudit.tables),/آرشیو کامل رمزگذاری‌شدهٔ میزبان/);
});
test('JSON restore cannot orphan or relink a reviewed stock identity without its consolidation audit',async()=>{
  const d1=setup(true),source='CAT-E439A4E4-B',targetId='CAT-EE20C015-6';
  database.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)')
    .run(source,'EP045','تایوک چاپدار تروکار سایز 12','عدد');
  database.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)')
    .run(targetId,'ET056','تایوک چاپ‌دار تروکار سایز 12','عدد');
  database.exec(`INSERT INTO inventory_catalog(id,code,name) VALUES('OTHER','OTHER','کالای دیگر');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES
      ('REVIEWED','W1','${source}','تایوک چاپدار تروکار سایز 12','عدد',7),
      ('ORDINARY','W1','OTHER','کالای دیگر','عدد',3);`);
  const project=(snapshot,tables)=>({...snapshot,tables,data:Object.fromEntries(tables.map(table=>[table,snapshot.data[table]]))});
  const current=await engine.createBackupSnapshot(d1,'test');
  for(const tables of [current.tables,['inventory_catalog']]){
    const snapshot=project(current,tables),detached=structuredClone(snapshot);
    detached.data.inventory_catalog=detached.data.inventory_catalog.filter(row=>row.id!==source);
    await assert.rejects(prepareBackupRestore(d1,detached,snapshot,tables),/شناسنامهٔ یکپارچه‌شده/);
  }
  for(const tables of [current.tables,['inventory_items']]){
    const snapshot=project(current,tables);
    for(const catalogId of [targetId,'']){
      const relinked=structuredClone(snapshot);
      relinked.data.inventory_items.find(row=>row.id==='REVIEWED').catalog_item_id=catalogId;
      await assert.rejects(prepareBackupRestore(d1,relinked,snapshot,tables),/شناسنامهٔ یکپارچه‌شده/);
    }
  }
  const names=['inventory_catalog'];
  const ordinary=structuredClone(project(current,names));
  ordinary.data.inventory_catalog.find(row=>row.id==='OTHER').description='توضیح تازه';
  const valid=await prepareBackupRestore(d1,ordinary,project(current,names),names);
  database.exec("UPDATE inventory_items SET current_qty=4 WHERE id='ORDINARY'");
  await d1.batch(valid.statements);
  assert.equal(database.prepare("SELECT description FROM inventory_catalog WHERE id='OTHER'").get().description,'توضیح تازه');

  database.exec("DELETE FROM inventory_items WHERE id='REVIEWED'");
  const catalog=project(await engine.createBackupSnapshot(d1,'test'),names),late=structuredClone(catalog);
  late.data.inventory_catalog=late.data.inventory_catalog.filter(row=>row.id!==source);
  const plan=await prepareBackupRestore(d1,late,catalog,names);
  database.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name) VALUES(?,?,?,?)')
    .run('RACE','W1',source,'تایوک چاپدار تروکار سایز 12');
  await assert.rejects(d1.batch(plan.statements),/malformed JSON/);
  assert.equal(database.prepare('SELECT code FROM inventory_catalog WHERE id=?').get(source).code,'EP045');
  assert.equal(database.prepare("SELECT catalog_item_id AS id FROM inventory_items WHERE id='RACE'").get().id,source);
});
test('JSON restore keeps the consolidated plate purchase request, receipt and original line intact',async()=>{
  const d1=setup(true),itemName='پیش دستی یکبار مصرف';
  database.exec(`INSERT INTO warehouses(id,code,name) VALUES('CONSUMABLES','WH-CONS','آزمون');
    INSERT INTO inventory_catalog(id,code,name) VALUES('CAT-4ABC6C58-6','EO1456','پیش‌دستی یکبار مصرف');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,supplier,lot_number,current_qty) VALUES
      ('PLATE-PURCHASE-LOT','CONSUMABLES','CAT-4ABC6C58-6','${itemName}','عدد','آزمایشی','',7);
    INSERT INTO inventory_movements(id,movement_type,item_id,warehouse_id,item_name,unit,supplier,lot_number,quantity,movement_date,reference_no,created_by_user_id,created_by_name) VALUES
      ('PLATE-IN','in','PLATE-PURCHASE-LOT','CONSUMABLES','${itemName}','عدد','آزمایشی','',7,'1405/07/01','PUR-PLATE','U','تست');
    INSERT INTO purchase_requests(id,request_no,status,subject,warehouse_id,supplier_name,notes,requested_by_user_id,requested_by_name,received_at,receipt_tracking_version) VALUES
      ('PLATE-REQUEST','PUR-PLATE','received','آزمون خرید','CONSUMABLES','آزمایشی','','U','تست','2026-09-23 09:00:00',1),
      ('UNRELATED-REQUEST','PUR-OTHER','pending','آزمون دیگر','CONSUMABLES','','قبلی','U','تست','',0);
    INSERT INTO purchase_receipts(id,request_id,receipt_no,operation_key,received_by_user_id,received_by_name,received_at,movement_date) VALUES
      ('PLATE-RECEIPT','PLATE-REQUEST','REC-PLATE','TEST-RECEIPT','U','تست','2026-09-23 09:00:00','1405/07/01');
    INSERT INTO purchase_receipt_lines(id,receipt_id,request_id,request_line_id,item_name,unit,warehouse_id,supplier_name,lot_number,
      quantity,quantity_text,inventory_item_id,movement_id) VALUES
      ('PLATE-LINE','PLATE-RECEIPT','PLATE-REQUEST','legacy:0','${itemName}','عدد','CONSUMABLES','آزمایشی','',7,'7','PLATE-PURCHASE-LOT','PLATE-IN');
    INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,created_by_user_id,created_by_name)
      VALUES('PLATE-MERGE','inventory','inventory-catalog-consolidation:apply','inventory_catalog','CAT-4b748789-2','تست','{"lotIds":["PLATE-PURCHASE-LOT"]}','U','تست');
    INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name)
      VALUES('PURCHASE-RECEIPT-NO-LOT-PLATE-LINE','purchase','receipt_lot_exemption','purchase_receipt_line','PLATE-LINE','تست',
      '{"warehouseCode":"WH-CONS","lineId":"PLATE-LINE","requestLineId":"legacy:0","receiptId":"PLATE-RECEIPT","requestId":"PLATE-REQUEST","warehouseId":"CONSUMABLES","inventoryItemId":"PLATE-PURCHASE-LOT","movementId":"PLATE-IN","quantityText":"7"}','U','تست');`);
  database.prepare("UPDATE purchase_requests SET items=? WHERE id='PLATE-REQUEST'").run(JSON.stringify([{itemName,quantity:7,unit:'عدد',warehouseId:'CONSUMABLES'}]));
  const current=await engine.createBackupSnapshot(d1,'test');
  const changed=structuredClone(current);
  changed.data.purchase_receipts[0].received_by_name='نام تغییرکرده';
  await assert.rejects(prepareBackupRestore(d1,changed,current,current.tables),/شناسنامهٔ یکپارچه‌شده/);
  const valid=structuredClone(current);
  valid.data.purchase_requests.find(row=>row.id==='UNRELATED-REQUEST').notes='بازیابی‌شده';
  const identity=()=>[['purchase_requests','PLATE-REQUEST'],['purchase_receipts','PLATE-RECEIPT'],['purchase_receipt_lines','PLATE-LINE']]
    .map(([table,id])=>database.prepare(`SELECT rowid,* FROM ${table} WHERE id=?`).get(id));
  const originals=identity();
  await d1.batch((await prepareBackupRestore(d1,valid,current,current.tables)).statements);
  assert.deepEqual(identity(),originals);
  assert.equal(database.prepare("SELECT notes FROM purchase_requests WHERE id='UNRELATED-REQUEST'").get().notes,'بازیابی‌شده');
});
test('late duplicate-key failure rolls back earlier deletes and inserts',async()=>{
  const d1=setup();const current=await engine.createBackupSnapshot(d1,'test');const target=structuredClone(current);
  target.data.parent[0].value='old';target.data.child.push({...target.data.child[0],value:'duplicate'});
  const plan=await prepareBackupRestore(d1,target,current,current.tables);
  await assert.rejects(d1.batch(plan.statements),/UNIQUE/);
  assert.equal(database.prepare('SELECT value FROM parent').get().value,'current');assert.equal(database.prepare('SELECT value FROM child').get().value,'current-child');
});
test('incomplete tables, unknown columns and invalid rows are rejected before mutation',async()=>{
  const d1=setup();const current=await engine.createBackupSnapshot(d1,'test');
  for(const modify of [snapshot=>delete snapshot.data.child,snapshot=>snapshot.data.parent.push(null),snapshot=>snapshot.data.parent[0].extra='x',snapshot=>snapshot.data.parent[0].value=null]){
    const target=structuredClone(current);modify(target);await assert.rejects(prepareBackupRestore(d1,target,current,current.tables),BackupValidationError);
  }
  assert.equal(database.prepare('SELECT value FROM parent').get().value,'current');
});
test('restore refuses concurrent value changes even when row counts remain identical',async()=>{
  const d1=setup();const current=await engine.createBackupSnapshot(d1,'test');const target=structuredClone(current);target.data.parent[0].value='old';
  const plan=await prepareBackupRestore(d1,target,current,current.tables);beforeBatch=()=>database.exec("UPDATE child SET value='new-operation'");
  await assert.rejects(d1.batch(plan.statements),/malformed JSON/);
  assert.equal(database.prepare('SELECT value FROM parent').get().value,'current');assert.equal(database.prepare('SELECT value FROM child').get().value,'new-operation');
});
test('unchanged locked definitions are retained; changing a locked definition fails atomically',async()=>{
  const d1=setup();database.exec("CREATE TABLE controlled(id TEXT PRIMARY KEY,value TEXT NOT NULL);INSERT INTO controlled VALUES('D','locked');CREATE TRIGGER keep_definition BEFORE DELETE ON controlled BEGIN SELECT RAISE(ABORT,'QC_DEFINITION_LOCKED');END;");
  const current=await engine.createBackupSnapshot(d1,'test');const target=structuredClone(current);target.data.parent[0].value='old';
  await d1.batch((await prepareBackupRestore(d1,target,current,current.tables)).statements);
  const next=await engine.createBackupSnapshot(d1,'test');const changed=structuredClone(next);changed.data.controlled[0].value='other';changed.data.parent[0].value='new-parent';
  await assert.rejects(d1.batch((await prepareBackupRestore(d1,changed,next,next.tables)).statements),/QC_DEFINITION_LOCKED/);
  assert.equal(database.prepare('SELECT value FROM parent').get().value,'old');
});
test('many rows use bounded JSON chunks without one statement per row',async()=>{
  const d1=setup();const current=await engine.createBackupSnapshot(d1,'test');const target=structuredClone(current);
  target.data.child=Array.from({length:1500},(_,i)=>({id:`C${i}`,parent_id:'P',value:'x'.repeat(180)}));
  const plan=await prepareBackupRestore(d1,target,current,current.tables);assert.ok(plan.statements.length<20);await d1.batch(plan.statements);
  assert.equal(database.prepare('SELECT COUNT(*) n FROM child').get().n,1500);
});
const hostArchive = /آرشیو کامل رمزگذاری‌شدهٔ میزبان/;
function rejectBeforeMutation(error, limit) {
  assert.equal(error instanceof BackupValidationError, true);
  assert.match(error.message, limit);
  assert.match(error.message, hostArchive);
  assert.doesNotMatch(error.message, /معتبر نیست|نامعتبر/);
  return true;
}
test('in-app JSON restore accepts exactly 15000 records and rejects the next record before mutation', async () => {
  const d1 = setup();
  const current = await engine.createBackupSnapshot(d1, 'test');
  const target = structuredClone(current);
  target.data.parent = [{id: 'P', value: 'boundary'}];
  target.data.child = Array.from({length: 14999}, (_, index) => ({id: `c${index}`, parent_id: 'P', value: 'row'}));
  assert.equal(target.data.parent.length + target.data.child.length, 15000);
  const plan = await prepareBackupRestore(d1, target, current, current.tables);
  assert.equal(plan.recordCount, 15000);
  await d1.batch(plan.statements);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM parent').get().n, 1);
  assert.equal(database.prepare('SELECT value FROM parent').get().value, 'boundary');
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM child WHERE parent_id = 'P'").get().n, 14999);

  const rejected = setup();
  const live = await engine.createBackupSnapshot(rejected, 'test');
  const over = structuredClone(live);
  over.data.child = Array.from({length: 15000}, (_, index) => ({id: `c${index}`, parent_id: 'P', value: 'row'}));
  assert.equal(over.data.parent.length + over.data.child.length, 15001);
  const batchesBefore = batches;
  await assert.rejects(prepareBackupRestore(rejected, over, live, live.tables), error => rejectBeforeMutation(error, /۱۵۰۰۰/));
  assert.equal(batches, batchesBefore);
  assert.equal(database.prepare('SELECT value FROM parent').get().value, 'current');
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM child').get().n, 1);
  assert.equal(database.prepare('SELECT value FROM child').get().value, 'current-child');
});
function payloadBytes(snapshot) {
  return new TextEncoder().encode(JSON.stringify(snapshot.data)).length;
}
function applyPayload(snapshot, values) {
  snapshot.data.parent = [{id: 'P', value: 'boundary'}];
  snapshot.data.child = values.map((value, index) => ({id: `c${String(index).padStart(5, '0')}`, parent_id: 'P', value}));
  return payloadBytes(snapshot);
}
function snapshotAtByteLimit(current, limit) {
  const unit = 200_000;
  const empty = applyPayload(structuredClone(current), []);
  const blank = applyPayload(structuredClone(current), ['']);
  const one = applyPayload(structuredClone(current), ['a']);
  assert.equal(one, blank + 1);
  const rowOverhead = blank - empty;
  const nextOverhead = 1 + rowOverhead;
  const values = [];
  let used = empty;
  while (used + (values.length ? nextOverhead : rowOverhead) + unit <= limit) {
    values.push('a'.repeat(unit));
    used += (values.length === 1 ? rowOverhead : nextOverhead) + unit;
  }
  const gap = limit - used;
  if (gap > 0) {
    const overhead = values.length ? nextOverhead : rowOverhead;
    if (gap < overhead) values[values.length - 1] += 'a'.repeat(gap);
    else values.push('a'.repeat(gap - overhead));
  }
  const target = structuredClone(current);
  assert.equal(applyPayload(target, values), limit);
  for (const row of target.data.child) assert.ok(new TextEncoder().encode(JSON.stringify(row)).length <= 256 * 1024);
  assert.ok(target.data.parent.length + target.data.child.length <= 15000);
  return target;
}
test('in-app JSON restore accepts a 16 MiB payload and rejects one extra byte before mutation', {timeout: 120000}, async () => {
  const limit = 16 * 1024 * 1024;
  const d1 = setup();
  const current = await engine.createBackupSnapshot(d1, 'test');
  const target = snapshotAtByteLimit(current, limit);
  const plan = await prepareBackupRestore(d1, target, current, current.tables);
  await d1.batch(plan.statements);
  assert.equal(database.prepare('SELECT value FROM parent').get().value, 'boundary');
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM child').get().n, target.data.child.length);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM child WHERE parent_id = 'P'").get().n, target.data.child.length);

  const rejected = setup();
  const live = await engine.createBackupSnapshot(rejected, 'test');
  const over = snapshotAtByteLimit(live, limit);
  over.data.child.at(-1).value += 'b';
  assert.equal(payloadBytes(over), limit + 1);
  const batchesBefore = batches;
  await assert.rejects(prepareBackupRestore(rejected, over, live, live.tables), error => rejectBeforeMutation(error, /۱۶ مگابایت/));
  assert.equal(batches, batchesBefore);
  assert.equal(database.prepare('SELECT value FROM parent').get().value, 'current');
  assert.equal(database.prepare('SELECT value FROM child').get().value, 'current-child');
});

async function apiFixture() {
  const d1=setup(true);const objects=new Map();let corruptRead=false;
  const files={async put(key,text,options){objects.set(key,{text,metadata:options.customMetadata,uploaded:new Date()});},async get(key){const object=objects.get(key);return object?{text:async()=>corruptRead?'corrupt':object.text}:null;},async list({prefix}){return {objects:[...objects].filter(([key])=>key.startsWith(prefix)).map(([key,item])=>({key,customMetadata:item.metadata,uploaded:item.uploaded})),truncated:false};},async delete(keys){r2Deletes++;for(const key of keys)objects.delete(key);}};
  globalThis.__backupRouteTest={d1,files};
  let source=readFileSync(new URL('app/api/admin/backups/route.ts',root),'utf8')
    .replaceAll('"cloudflare:workers"',JSON.stringify(moduleUrl('export const env = { get BPA_FILES(){return globalThis.__backupRouteTest.files;} };')))
    .replaceAll('"../../../../db"',JSON.stringify(moduleUrl('export const getD1=()=>globalThis.__backupRouteTest.d1;')))
    .replaceAll('"../../../../db/auth"',JSON.stringify(moduleUrl('export const requireSessionUser=async()=>({id:"usr-milad-zamani",displayName:"test",roleTitle:"ممیز جامع سامانه",permissions:["plan","plan:monthly"].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1,canDelete:1,canExport:1,canPrint:1}))});export const hasRolePermission=async()=>true;')))
    .replaceAll('"../../../../db/audit"',JSON.stringify(moduleUrl('export const writeAudit=async()=>{};')))
    .replaceAll('"../../../../db/backups"',JSON.stringify(engineUrl))
    .replaceAll('"../../../lib/monthly-plan-policy.mjs"',JSON.stringify(new URL('app/lib/monthly-plan-policy.mjs',root).href))
    .replaceAll('"../../../lib/report-time.mjs"',JSON.stringify(new URL('app/lib/report-time.mjs',root).href))
    .replaceAll('"../../../lib/daily-work-report.mjs"',JSON.stringify(new URL('app/lib/daily-work-report.mjs',root).href))
    .replaceAll('"../../../lib/backup-restore-plan.mjs"',JSON.stringify(new URL('app/lib/backup-restore-plan.mjs',root).href));
  source=source.replace("'../../../lib/backup-artifact-catalog.mjs'",JSON.stringify(new URL('app/lib/backup-artifact-catalog.mjs',root).href));
  // A data URL has no relative import base; keep all actual helper modules.
  source=source.replace(/(['"])(\.\.\/\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('app/api/admin/backups/route.ts',root)).href));
  return {api:await import(moduleUrl(compile(source))),d1,objects,corrupt(){corruptRead=true;}};
}
const post=(api,payload)=>api.POST(new Request('http://localhost/api/admin/backups',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}));
test('backup GET listing performs no schema, token, export or retention mutation',async()=>{
  const {api}=await apiFixture();const result=await api.GET(new Request('http://localhost/api/admin/backups'));
  assert.equal(result.status,200);assert.equal(batches,0);assert.equal(r2Deletes,0);
  assert.equal((await api.GET(new Request('http://localhost/api/admin/backups?action=export'))).status,405);
  assert.equal(database.prepare('SELECT COUNT(*) n FROM maintenance_reset_tokens').get().n,0);
});
test('restore API verifies its safety copy and consumes authorization in the same transaction',async()=>{
  const {api}=await apiFixture();const exported=await post(api,{action:'export'});assert.equal(exported.status,200);const data=await exported.json();
  const response=await post(api,{action:'restore',confirmation:'بازیابی BPA',backup:data.backup,resetToken:data.resetToken});
  const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.restored,true);assert.ok(result.safetyKey);
  assert.equal(database.prepare("SELECT COUNT(*) n FROM maintenance_reset_tokens WHERE used_at<>''").get().n,1);
  assert.equal(database.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='backup_restore'").get().n,1);
});
test('stored backup is prepared through POST while GET remains read-only',async()=>{
  const {api,objects}=await apiFixture();assert.equal((await post(api,{action:'export'})).status,200);
  const key=[...objects.keys()][0];const response=await post(api,{action:'stored',key});const result=await response.json();
  assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.backup.system,'BPA ERP');assert.ok(result.resetToken);
  assert.equal((await api.GET(new Request(`http://localhost/api/admin/backups?action=stored&key=${encodeURIComponent(key)}`))).status,405);
});
test('restore API leaves data and authorization untouched if the safety copy cannot be verified',async()=>{
  const {api,corrupt}=await apiFixture();const data=await (await post(api,{action:'export'})).json();corrupt();
  const response=await post(api,{action:'restore',confirmation:'بازیابی BPA',backup:data.backup,resetToken:data.resetToken});
  assert.equal(response.status,503);assert.equal(database.prepare("SELECT COUNT(*) n FROM maintenance_reset_tokens WHERE used_at<>''").get().n,0);
  assert.equal(database.prepare("SELECT COUNT(*) n FROM maintenance_backup_history WHERE action='restore'").get().n,0);
});


test('full in-app restore preserves current immutable SMS attempt while replacing ordinary purchase fields',async()=>{
 const d1=setup(true);database.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','stage-fixture','fixture','fixture');INSERT INTO purchase_requests(id,request_no,subject,status,requested_by_user_id,requested_by_name) VALUES('P-1','DRK-1','current','approved','fixture','fixture');INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,before_data,after_data,created_by_user_id,created_by_name) VALUES('H-1','P-1','DRK-1','approve','{\"status\":\"pending\"}','{\"status\":\"approved\"}','usr-milad-zamani','fixture')");
 const target=await engine.createBackupSnapshot(d1,'fixture');target.data.purchase_requests.find(r=>r.id==='P-1').subject='restored';
 const key='purchase-stage:P-1:H-1:buyer:1:usr-saghian',stamp='2026-10-20T06:00:00.000Z';
 database.prepare("INSERT INTO purchase_stage_reminder_claims VALUES(?,'P-1','H-1','buyer','usr-saghian',1,?)").run(key,stamp);
 for(const status of ['attempted','accepted'])database.prepare("INSERT INTO purchase_stage_reminder_events VALUES(?,?,'P-1',?,'',?)").run(key+':'+status,key,status,stamp);
 const before=database.prepare('SELECT * FROM purchase_stage_reminder_events ORDER BY id').all(),current=await engine.createBackupSnapshot(d1,'fixture');
 const plan=await prepareBackupRestore(d1,target,current,current.tables);await d1.batch(plan.statements);
 assert.equal(database.prepare("SELECT subject FROM purchase_requests WHERE id='P-1'").get().subject,'restored');
 assert.deepEqual(database.prepare('SELECT * FROM purchase_stage_reminder_events ORDER BY id').all(),before);
 assert.equal(database.prepare('SELECT COUNT(*) n FROM purchase_stage_reminder_claims').get().n,1);
 assert.throws(()=>database.prepare("INSERT INTO purchase_stage_reminder_claims VALUES(?,'P-1','H-1','buyer','usr-saghian',1,?)").run(key,stamp),/UNIQUE/);
 assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(),[]);
});

function memoryFiles() {
  const objects = new Map();
  let tick = Date.parse('2026-01-01T00:00:00.000Z');
  return {
    objects,
    async put(key, text) { tick += 60_000; objects.set(key, { text: String(text), uploaded: new Date(tick) }); },
    async get(key) { const object = objects.get(key); return object ? { text: async () => object.text } : null; },
    async list({ prefix }) { return { objects: [...objects].filter(([key]) => key.startsWith(prefix)).map(([key, item]) => ({ key, uploaded: item.uploaded })), truncated: false }; },
    async delete(keys) { for (const key of [].concat(keys)) objects.delete(key); },
  };
}
function keysOf(files, kind) { return [...files.objects.keys()].filter(key => key.startsWith(`backups/${kind}/`)).sort(); }

test('one daily JSON backup stays listed and restores after seven manual JSON backups', async () => {
  const d1 = setup();
  const files = memoryFiles();
  database.exec(readFileSync(new URL('drizzle/0142_daily_report_backup_structure.sql', root), 'utf8'));
  database.prepare('UPDATE parent SET value=?').run('daily-marker');
  prepared.length = 0;
  const daily = await engine.runDailyBackup({ DB: d1, BPA_FILES: files });
  const storedDaily = JSON.parse(files.objects.get(daily.key).text);
  assert.equal(daily.deleted, 0);
  assert.match(database.prepare("SELECT detail FROM maintenance_backup_history WHERE action='auto_export'").get().detail, /نگهداری ۷ نسخهٔ روزانه، جدا از پشتیبان‌های دستی/);
  assert.doesNotMatch(readFileSync(new URL('db/backups.ts', root), 'utf8'), /مجموعاً ۷ نسخه دستی و خودکار/);
  assert.match(readFileSync(new URL('app/api/admin/backups/route.ts', root), 'utf8'), /retainLatestBackups\(files, 7, "manual"\)/);
  for (let index = 0; index < 7; index += 1) {
    database.prepare('UPDATE parent SET value=?').run(`manual-${index}`);
    await engine.storeBackup(files, await engine.createBackupSnapshot(d1, 'manual-test'), 'manual');
    await engine.retainLatestBackups(files, 7, 'manual');
  }
  const listed = await engine.listStoredBackups(files);
  assert.equal(listed.some(object => object.key === daily.key), true);
  assert.deepEqual(keysOf(files, 'daily'), [daily.key]);
  assert.equal(keysOf(files, 'manual').length, 7);
  const manualsBeforeDailyRetain = keysOf(files, 'manual');
  const dailyRetain = await engine.retainLatestDailyBackups(files, 7);
  assert.deepEqual(dailyRetain, { kept: 1, deleted: 0 });
  assert.deepEqual(keysOf(files, 'manual'), manualsBeforeDailyRetain);
  assert.equal(files.objects.has(daily.key), true);
  const current = await engine.createBackupSnapshot(d1, 'compare');
  await d1.batch((await prepareBackupRestore(d1, storedDaily, current, current.tables)).statements);
  const compared = await engine.createBackupSnapshot(d1, 'compare');
  assert.deepEqual(JSON.parse(JSON.stringify(compared.data)), storedDaily.data);
  assert.deepEqual(compared.tables, storedDaily.tables);
  assert.equal(database.prepare('SELECT value FROM parent').get().value, 'daily-marker');
  const manualsBeforeNextDaily = keysOf(files, 'manual');
  await engine.runDailyBackup({ DB: d1, BPA_FILES: files });
  assert.deepEqual(keysOf(files, 'manual'), manualsBeforeNextDaily);
  for (const row of database.prepare("SELECT detail FROM maintenance_backup_history WHERE action='auto_export'").all()) {
    assert.match(row.detail, /نگهداری ۷ نسخهٔ روزانه، جدا از پشتیبان‌های دستی/);
    assert.doesNotMatch(row.detail, /مجموعاً ۷ نسخه دستی و خودکار/);
  }
  for (const sql of prepared) assert.equal(/^\s*CREATE\b/i.test(sql), false, sql);
});

test('daily and manual JSON retention each keep seven objects and leave the other class untouched', async () => {
  const d1 = setup();
  const files = memoryFiles();
  const snapshot = await engine.createBackupSnapshot(d1, 'quota');
  const dailyKeys = [];
  for (let day = 1; day <= 8; day += 1) {
    dailyKeys.push(await engine.storeBackup(files, { ...snapshot, exportedAt: `2026-03-${String(day).padStart(2, '0')}T01:00:00.000Z` }, 'daily'));
  }
  const manualKeys = [];
  for (let day = 1; day <= 8; day += 1) {
    manualKeys.push(await engine.storeBackup(files, { ...snapshot, exportedAt: `2026-04-${String(day).padStart(2, '0')}T02:00:00.000Z` }, 'manual'));
  }
  const manualsBefore = keysOf(files, 'manual');
  const dailyRetain = await engine.retainLatestDailyBackups(files, 7);
  assert.deepEqual(dailyRetain, { kept: 7, deleted: 1 });
  assert.equal(files.objects.has(dailyKeys[0]), false);
  assert.equal(files.objects.has(dailyKeys[7]), true);
  assert.deepEqual(keysOf(files, 'manual'), manualsBefore);
  const dailiesBefore = keysOf(files, 'daily');
  const manualRetain = await engine.retainLatestBackups(files, 7, 'manual');
  assert.deepEqual(manualRetain, { kept: 7, deleted: 1 });
  assert.equal(files.objects.has(manualKeys[0]), false);
  assert.equal(files.objects.has(manualKeys[7]), true);
  assert.deepEqual(keysOf(files, 'daily'), dailiesBefore);
  assert.equal(keysOf(files, 'daily').length, 7);
  assert.equal(keysOf(files, 'manual').length, 7);
});

test('offline restore of an alternate purchase approver preserves the accepted reminder on reimport after demotion',async()=>{
 const d1=setup(true),at='2026-10-15 06:00:00',sent='2026-10-20T06:00:00.000Z',key='purchase-stage:P-ALT:H-ALT:buyer:1:usr-saghian';
 database.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','stage-fixture','buyer','fixture'),('alt-approver','alt-fixture','approver','former-role')");
 database.prepare("INSERT INTO purchase_requests(id,request_no,subject,status,approved_by_user_id,approved_at,requested_by_user_id,requested_by_name) VALUES('P-ALT','DRK-ALT','current','approved','alt-approver',?,'fixture','fixture')").run(at);
 database.prepare("INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,before_data,after_data,created_by_user_id,created_by_name,created_at) VALUES('H-ALT','P-ALT','DRK-ALT','approve',?,?,'alt-approver','fixture',?)").run('{"status":"pending"}','{"status":"approved"}',at);
 database.prepare("INSERT INTO operation_requests(user_id,scope,request_key,payload_hash,entity_id,created_at) VALUES('alt-approver','purchase:approve',?,?,'P-ALT',?)").run(crypto.randomUUID(),'0'.repeat(64),at);
 const old=await engine.createBackupSnapshot(d1,'fixture');
 database.prepare("INSERT INTO purchase_stage_reminder_claims VALUES(?,'P-ALT','H-ALT','buyer','usr-saghian',1,?)").run(key,sent);
 for(const status of ['attempted','accepted'])database.prepare("INSERT INTO purchase_stage_reminder_events VALUES(?,?,'P-ALT',?,'',?)").run(key+':'+status,key,status,sent);
 for(let i=0;i<2;i++){
  const current=await engine.createBackupSnapshot(d1,'fixture'),plan=await prepareBackupRestore(d1,old,current,current.tables);await d1.batch(plan.statements);
  assert.equal(database.prepare("SELECT count(*) n FROM purchase_stage_reminder_claims WHERE dedupe_key=?").get(key).n,1);
  assert.equal(database.prepare("SELECT count(*) n FROM purchase_stage_reminder_events WHERE claim_key=?").get(key).n,2);
  assert.equal(database.prepare("SELECT role_title FROM factory_users WHERE id='alt-approver'").get().role_title,'former-role');
 }
 const bad=structuredClone(old);bad.data.operation_requests[0].entity_id='other';
 const before=await engine.createBackupSnapshot(d1,'fixture');
 await assert.rejects(prepareBackupRestore(d1,bad,before,before.tables),/یادآور/);
 assert.equal(database.prepare("SELECT count(*) n FROM purchase_stage_reminder_events WHERE claim_key=?").get(key).n,2);
});

test('an older backup can omit warehouse assignments only before the first assignment',async()=>{
 const d1=setup();
 database.exec('CREATE TABLE warehouse_catalog_assignments(warehouse_id TEXT, catalog_item_id TEXT, PRIMARY KEY(warehouse_id,catalog_item_id))');
 const current=await engine.createBackupSnapshot(d1,'test');
 const legacy=structuredClone(current);
 legacy.tables=legacy.tables.filter(t=>t!=='warehouse_catalog_assignments');delete legacy.data.warehouse_catalog_assignments;
 await prepareBackupRestore(d1,legacy,current,current.tables);
 database.exec("INSERT INTO warehouse_catalog_assignments VALUES('W','C')");
 const assigned=await engine.createBackupSnapshot(d1,'test');
 await assert.rejects(prepareBackupRestore(d1,legacy,assigned,assigned.tables),BackupValidationError);
 await prepareBackupRestore(d1,assigned,assigned,assigned.tables);
});

test('pre-supervision snapshots are accepted only while supervision is empty',async()=>{
 const d1=setup();
 database.exec("CREATE TABLE personnel(id TEXT PRIMARY KEY); INSERT INTO personnel VALUES('worker')");
 const legacy=await engine.createBackupSnapshot(d1,'test');
 database.exec(readFileSync(new URL('drizzle/0162_personnel_supervision_overrides.sql',root),'utf8'));
 const empty=await engine.createBackupSnapshot(d1,'test');
 await prepareBackupRestore(d1,legacy,empty,empty.tables);
 database.exec("INSERT INTO personnel_supervision_overrides(personnel_id,direct_supervisor_user_id,revision,updated_by_user_id) VALUES('worker','KEEP',1,'KEEP')");
 const assigned=await engine.createBackupSnapshot(d1,'test');
 await assert.rejects(prepareBackupRestore(d1,legacy,assigned,assigned.tables),BackupValidationError);
});

test('restoring a snapshot from before physical softener tracking preserves recorded deliveries',async()=>{
 const d1=setup();
 database.exec('CREATE TABLE injection_softener_deliveries(request_id TEXT PRIMARY KEY, grams REAL NOT NULL)');
 const empty=await engine.createBackupSnapshot(d1,'test');
 const legacy=structuredClone(empty);
 legacy.tables=legacy.tables.filter(table=>table!=='injection_softener_deliveries');
 delete legacy.data.injection_softener_deliveries;
 await prepareBackupRestore(d1,legacy,empty,empty.tables);
 database.exec("INSERT INTO injection_softener_deliveries VALUES('receipt',125.5)");
 const recorded=await engine.createBackupSnapshot(d1,'test');
 await assert.rejects(prepareBackupRestore(d1,legacy,recorded,recorded.tables),BackupValidationError);
 await prepareBackupRestore(d1,recorded,recorded,recorded.tables);
});
