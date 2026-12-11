import {ensureBomRuntimeColumns} from './helpers/bom-runtime-columns.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {readFileSync} from 'node:fs';
import {monthlyFixture} from './fixtures/monthly-product-api.mjs';
import {releaseMigrations,applyAdditiveReleaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import {requiredMigrations,releasePaths} from '../scripts/lib/liara-release-intent.mjs';
import {seed0420AdditiveFixture} from './helpers/host-migration-fixture.mjs';
const id='0117-monthly-plan-product',file='0117_monthly_plan_product.sql',root=new URL('../',import.meta.url);
const catalogSourceMigration='0152-injection-request-catalog-source';
function laterSqlTables(applied){
 const tables=new Set();
 for(const appliedId of applied.filter(item=>item!==id)){
  const migration=releaseMigrations.find(item=>item.id===appliedId);
  const sql=readFileSync(new URL('drizzle/'+migration.file,root),'utf8');
  for(const match of sql.matchAll(/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM|ALTER\s+TABLE|CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?)\s+(?:IF\s+NOT\s+EXISTS\s+)?["']?([A-Za-z_][A-Za-z0-9_]*)/gi))tables.add(match[1]);
 }
 return tables;
}
test('0117 registered and mirrored; real SQLite runs twice without changing any old cell or other row hash',async()=>{
 assert.deepEqual(releaseMigrations.find(m=>m.id===id),{id,file,mode:'additive'});assert.ok(requiredMigrations.includes(id));assert.ok(releasePaths.includes('release-migrations/'+file));assert.equal(readFileSync(new URL('drizzle/'+file,root),'utf8'),readFileSync(new URL('deployment/node-host/release-migrations/'+file,root),'utf8'));
 const f=monthlyFixture({pre117:true}),d=f.raw;try{
  d.exec("INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('SYN-OLD','SYN-OLD','آبان 1405','نام تاریخی حفظ شود',17,'2026-10-23','2026-11-21','synthetic','synthetic');CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT DEFAULT CURRENT_TIMESTAMP)");
  d.exec(`INSERT INTO conversations(id,type,created_by_user_id,created_by_name) VALUES('SYN-CHAT','group','usr-milad-zamani','synthetic');
    INSERT INTO conversation_members(id,conversation_id,user_id,last_read_at) VALUES
    ('SYN-READ','SYN-CHAT','usr-milad-zamani','2026-10-23 08:00:00'),('SYN-UNREAD','SYN-CHAT','usr-abdoli','')`);
  d.exec(`INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,
    material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name)
    VALUES('SYN-INJECT','SYN-INJECT','2026-10-23','SYN-MACHINE','SYN-STOCK','Synthetic material',9,'synthetic','synthetic')`);
  d.exec(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
    VALUES('SYN-OLD-MOVE','production_consume','SYN-WH','SYN-STOCK','Synthetic material','عدد',-3,'SYN-LOT','2026-10-23','SYN-ORDER','synthetic','synthetic')`);
  const oldMembers=d.prepare('SELECT rowid AS original_rowid,* FROM conversation_members ORDER BY rowid').all();
  const already=new Set();
  for(const m of releaseMigrations.filter(m=>m.id<id)){d.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(m.id);already.add(m.id);}
  ensureBomRuntimeColumns(d);d.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run('0118-bom-revision-source-columns');already.add('0118-bom-revision-source-columns');
  seed0420AdditiveFixture(d);
  for(const m of releaseMigrations.filter(m=>m.atomicGroup==='0420-operational-metadata')){d.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(m.id);already.add(m.id);}
  const pending=releaseMigrations.filter(m=>m.mode==='additive'&&!already.has(m.id)).map(m=>m.id);
  const tables=d.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name<>'host_schema_updates' ORDER BY name").all().map(r=>r.name);
  // This pre-0117 fixture receives later registered additive updates in the
  // same startup pass. Compare the exact original schema plus each addition.
  const invoiceColumn="invoice_no TEXT NOT NULL DEFAULT ''";
  const expectedAdditions={
    conversation_members:"last_read_message_id TEXT NOT NULL DEFAULT ''",
    injection_material_requests:'requested_material_catalog_id TEXT REFERENCES inventory_catalog(id) ON DELETE RESTRICT',
    inventory_movements:invoiceColumn,
    purchase_receipts:invoiceColumn,
    qc_inspections:invoiceColumn,
    qc_manual_trace_forms:invoiceColumn,
    warehouse_transfers:'raw_parts_catalog_id TEXT REFERENCES inventory_catalog(id) ON DELETE RESTRICT',
  };
  const columnList=table=>d.prepare(`PRAGMA table_info(${table})`).all().map(row=>row.name).join(',');
  const preexistingColumns=new Map(['production_plans',...Object.keys(expectedAdditions)].map(table=>[table,columnList(table)]));
  const snapshot=()=>Object.fromEntries(tables.map(table=>{
   const rows=d.prepare('SELECT '+(preexistingColumns.get(table)||'*')+' FROM '+table).all();
   return [table,{count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')}];
  }));
  const schemaExceptPlans=()=>d.prepare("SELECT type,name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name<>'production_plans' ORDER BY type,name").all();
  const before=snapshot(),oldSchema=schemaExceptPlans(),options={sqlDirectory:new URL('drizzle/',root)};
  const first=await applyAdditiveReleaseMigrations(d,options);
  assert.ok(first.applied.includes(id));
  assert.ok(first.applied.includes(catalogSourceMigration));
  assert.deepEqual(first.applied,pending);
  const after=snapshot(),touched=laterSqlTables(first.applied);
  for(const table of Object.keys(before))if(!touched.has(table))assert.deepEqual(after[table],before[table],table);
  const newSchema=schemaExceptPlans();
  const tableConstraints={
   purchase_receipts:',\n UNIQUE(received_by_user_id,operation_key)',
   qc_manual_trace_forms:',\n  UNIQUE(root_id,revision)',
  };
  for(const obj of oldSchema){
   const addition=obj.type==='table'?expectedAdditions[obj.name]:undefined;
   const anchor=tableConstraints[obj.name]||/\)$/;
   const expectedSql=addition?obj.sql.replace(anchor,match=>`, ${addition}${match}`):obj.sql;
   assert.equal(newSchema.find(item=>item.type===obj.type&&item.name===obj.name)?.sql,expectedSql,obj.name);
  }
  for(const table of Object.keys(expectedAdditions)){
   assert.deepEqual(after[table],before[table],table+' retains all prior values');
   const name=expectedAdditions[table].split(' ')[0];
   const column=d.prepare('SELECT * FROM pragma_table_info(?) WHERE name=?').get(table,name);
   assert.equal(column.type,'TEXT',table);
   const defaultValue=expectedAdditions[table].includes("DEFAULT ''")?"''":null;
   assert.equal(column.notnull,Number(defaultValue!==null),table);
   assert.equal(column.dflt_value,defaultValue,table);
  }
  assert.ok(first.applied.includes('0171-inventory-movement-invoice-no'));
  assert.equal(d.prepare("SELECT invoice_no FROM inventory_movements WHERE id='SYN-OLD-MOVE'").get().invoice_no,'');
  const sourceColumn=d.prepare('PRAGMA table_info(injection_material_requests)').all().find(row=>row.name==='requested_material_catalog_id');
  assert.equal(sourceColumn.type,'TEXT');
  assert.equal(sourceColumn.notnull,0);
  assert.equal(sourceColumn.dflt_value,null);
  const catalogFk=d.prepare('PRAGMA foreign_key_list(injection_material_requests)').all().find(row=>row.from==='requested_material_catalog_id');
  assert.deepEqual([catalogFk.table,catalogFk.to,catalogFk.on_delete],['inventory_catalog','id','RESTRICT']);
  assert.deepEqual(d.prepare('SELECT requested_material_catalog_id FROM injection_material_requests ORDER BY id').all().map(row=>row.requested_material_catalog_id),[null]);
  const migratedMembers=d.prepare('SELECT rowid AS original_rowid,* FROM conversation_members ORDER BY rowid').all();
  assert.deepEqual(migratedMembers.map(row=>({...row})),oldMembers.map(row=>({...row,last_read_message_id:''})));
  const column=d.prepare('PRAGMA table_info(production_plans)').all().find(c=>c.name==='product_id');assert.equal(column.type,'TEXT');assert.equal(column.notnull,0);assert.equal(column.dflt_value,null);assert.equal(d.prepare('SELECT product_id FROM production_plans').get().product_id,null);assert.deepEqual((await applyAdditiveReleaseMigrations(d,options)).applied,[]);assert.deepEqual(snapshot(),after);assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.deepEqual(d.prepare('PRAGMA foreign_key_check').all(),[]);
  console.log(JSON.stringify({kind:'synthetic-migration-preservation',tables:tables.length,applied:first.applied,before,integrity:'ok',foreignKeys:0}));
 }finally{f.close();}
});
