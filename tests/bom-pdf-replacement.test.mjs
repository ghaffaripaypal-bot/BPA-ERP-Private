import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync,mkdtempSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {bomReadiness} from '../app/lib/definition-readiness.mjs';
import {releaseMigrations,applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import {buildPdfBomReplacementSql} from '../scripts/build-bom-pdf-replacement.mjs';
import {seed0420AdditiveFixture} from './helpers/host-migration-fixture.mjs';

const root=new URL('../',import.meta.url);
const data=JSON.parse(readFileSync(new URL('docs/data/bom-pdf-20261031/definitions.json',root),'utf8'));
const migrationUrl=new URL('drizzle/0119_bom_pdf_replacement.sql',root);
const migration=existsSync(migrationUrl)?readFileSync(migrationUrl,'utf8'):'';
function fixture(){
 const db=new DatabaseSync(':memory:');
 for(const file of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.*\.sql$/.test(f)&&Number(f.slice(0,4))<119).sort())db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
 for(const [table,column] of [['bom_revisions','bom_name'],['bom_lines','catalog_item_id']])if(!db.prepare(`PRAGMA table_info(${table})`).all().some(c=>c.name===column))db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
 const masters=new Map(data.definitions.flatMap(d=>d.rows).filter(r=>r.catalogCode).map(r=>[r.catalogCode,r]));
 for(const [code,r]of masters)db.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)').run('CAT-'+code,code,r.catalogName,r.catalogBaseUnit);
 db.exec(`INSERT INTO products(id,code,name,bom_status) VALUES('OLD-P','BPD-10','تروکار 10 دوقلو','ready'),('NO-PDF','PA-BF-18','فورسپس سایز 18','ready');
 INSERT INTO bom_revisions(id,product_id,revision_no,status,bom_name,source_name,notes) VALUES('OLD','OLD-P',7,'active','نسخه قدیمی','قدیم','اصل'),('OLD-ALT','OLD-P',6,'available','گزینه قدیمی','قدیم','اصل'),('OLD-DRAFT','OLD-P',8,'draft','مالی قدیمی','قدیم','اصل'),('NO-PDF-BOM','NO-PDF',1,'active','بدون PDF','قدیم','اصل');
 INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('HISTORY','OLD','مونتاژ','تاریخی','99','عدد');
 INSERT INTO production_plans(id,plan_code,plan_month,product_name,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/08','تروکار 10 دوقلو','OLD',7,1,'1405/08/01','1405/08/30','test','آزمون');
 INSERT INTO warehouses(id,code,name) VALUES('WH','TEST-WH','انبار آزمون');
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('STOCK','WH','قطعه','عدد',30);
 INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,needed_date,created_by_user_id,created_by_name) VALUES('RES','WH','CAT','قطعه','production_order','ORDER','HISTORY',3,'1405/08/01','test','آزمون');
 INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,unit) VALUES('RES','STOCK','OLD','raw','','عدد');`);
 for(const d of [...new Map(data.definitions.map(d=>[d.productCode,d])).values()])if(!db.prepare('SELECT 1 FROM products WHERE code=?').get(d.productCode))db.prepare('INSERT INTO products(id,code,name) VALUES(?,?,?)').run('BASIS-'+d.productCode,d.productCode,d.productName);
 return db;
}
function apply(db){db.exec('BEGIN IMMEDIATE');try{db.exec(migration);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}
const history=db=>JSON.stringify({lines:db.prepare("SELECT * FROM bom_lines WHERE id='HISTORY'").all(),plans:db.prepare('SELECT * FROM production_plans').all(),reservations:db.prepare('SELECT * FROM stock_reservations').all(),allocations:db.prepare('SELECT * FROM production_stock_allocations').all()});

test('replacement retires ALL previous choices, preserves historical rows/references and inserts 26 independent PDF definitions',()=>{
 const db=fixture(),before=history(db);apply(db);
 assert.equal(db.prepare("SELECT status FROM bom_revisions WHERE id='OLD'").get().status,'archived');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM bom_revisions WHERE id IN ('OLD','OLD-ALT','OLD-DRAFT','NO-PDF-BOM') AND status='archived'").get().n,4);
 assert.equal(history(db),before);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM bom_revisions WHERE id LIKE 'BOM-PDF-20261031-%'").get().n,26);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM bom_revisions WHERE status='active'").get().n,15);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM bom_revisions WHERE status='available'").get().n,11);
 assert.equal(db.prepare("SELECT bom_status FROM products WHERE id='NO-PDF'").get().bom_status,'needs_source');
 assert.equal(db.prepare("SELECT product_id FROM bom_revisions WHERE id='BOM-PDF-20261031-BPD-10-1'").get().product_id,'OLD-P');
 assert.equal(db.prepare("SELECT MIN(revision_no) n FROM bom_revisions WHERE id LIKE 'BOM-PDF-20261031-BPD-10-%'").get().n,9);
 db.close();
});
test('every page keeps its own exact description and its count/consumption rows without polymer group weights',()=>{
 const db=fixture();apply(db);
 for(const d of data.definitions){
  const revision=db.prepare('SELECT * FROM bom_revisions WHERE id=?').get(d.id);
  assert.ok(revision,d.id);assert.equal(revision.notes,d.description);assert.ok(revision.source_name.includes(d.sourceFile));
  const rows=db.prepare('SELECT * FROM bom_lines WHERE bom_revision_id=? ORDER BY id').all(d.id);assert.equal(rows.length,d.rows.length);
  for(const [i,r]of d.rows.entries()){
   const row=db.prepare('SELECT * FROM bom_lines WHERE id=?').get(`${d.id}-ROW-${String(i+1).padStart(3,'0')}`);
   assert.equal(row.quantity,r.quantity);assert.equal(row.unit,r.unit);
   const meta=JSON.parse(row.notes);assert.equal(meta.sourceSha256,d.sourceSha256);assert.equal(meta.page,d.sourcePage);assert.equal(meta.sourceRow,r.sourceRow);
   if(r.quantityBasis==='pieceCount'){assert.equal(row.unit,'عدد');assert.ok(Number.isSafeInteger(Number(row.quantity))&&Number(row.quantity)>0)}
  }
 }
 const zero=data.definitions.find(d=>d.productCode==='STP-60P').rows.findIndex(r=>r.name==='محافظ قفل')+1;
 assert.equal(db.prepare('SELECT quantity,unit FROM bom_lines WHERE id=?').get(`BOM-PDF-20261031-STP-60P-1-ROW-${String(zero).padStart(3,'0')}`).quantity,'1');
 db.close();
});
test('original PDF assets are all present, unchanged, exactly 15 files and 26 source pages',()=>{
 const files=new Map(data.definitions.map(d=>[d.sourceFile,d.sourceSha256]));assert.equal(files.size,15);assert.equal(data.definitions.length,26);
 assert.equal(data.definitions.reduce((n,d)=>n+d.rows.length,0),546);
 for(const [name,hash]of files)assert.equal(createHash('sha256').update(readFileSync(new URL('docs/data/bom-pdf-20261031/'+name,root))).digest('hex'),hash);
 const stp=data.definitions.find(d=>d.productCode==='STP-60P');assert.deepEqual(stp.rows.filter(r=>r.name.startsWith('سوزن منگنه')).map(r=>r.quantity),['60','60','60']);
 assert.deepEqual(stp.rows.filter(r=>r.name.startsWith('پوشر')).map(r=>r.quantity),['30','30']);
});
test('replay leaves new edits and new history untouched and retired definitions cannot reactivate',()=>{
 const db=fixture();apply(db);const count=db.prepare('SELECT COUNT(*) n FROM bom_revisions').get().n;
 db.prepare("UPDATE bom_revisions SET notes='ویرایش پس از ورود' WHERE id='BOM-PDF-20261031-BPD-10-1'").run();
 const before=history(db);apply(db);assert.equal(history(db),before);assert.equal(db.prepare('SELECT COUNT(*) n FROM bom_revisions').get().n,count);
 assert.equal(db.prepare("SELECT notes FROM bom_revisions WHERE id='BOM-PDF-20261031-BPD-10-1'").get().notes,'ویرایش پس از ورود');
 assert.throws(()=>db.exec("UPDATE bom_revisions SET status='active' WHERE id='OLD-ALT'"),/BOM_REVISION_RETIRED/);db.close();
});
test('an insert failure rolls back retirement, new products, lines and receipt together',()=>{
 const db=fixture(),before=history(db);db.exec("CREATE TRIGGER fail_pdf BEFORE INSERT ON bom_lines WHEN NEW.id LIKE 'BOM-PDF-%' BEGIN SELECT RAISE(ABORT,'FORCED_PDF_FAILURE'); END");
 assert.throws(()=>apply(db),/FORCED_PDF_FAILURE/);assert.equal(db.prepare("SELECT status FROM bom_revisions WHERE id='OLD'").get().status,'active');assert.equal(history(db),before);assert.equal(db.prepare("SELECT COUNT(*) n FROM bom_revisions WHERE id LIKE 'BOM-PDF-%'").get().n,0);db.close();
});
test('master conflicts are held unlinked, never replaced with guessed codes or master data edits',()=>{
 const db=fixture();db.exec("UPDATE inventory_catalog SET name='نام تغییرکرده' WHERE code='ET001'");const before=db.prepare('SELECT * FROM inventory_catalog ORDER BY id').all();apply(db);
 const d=data.definitions.find(d=>d.productCode==='BPD-5'),i=d.rows.findIndex(r=>r.catalogCode==='ET001');
 const row=db.prepare('SELECT * FROM bom_lines WHERE id=?').get(`${d.id}-ROW-${String(i+1).padStart(3,'0')}`);
 assert.ok(row);assert.equal(row.catalog_item_id,'');assert.equal(row.item_code,'');assert.deepEqual(db.prepare('SELECT * FROM inventory_catalog ORDER BY id').all(),before);db.close();
});
test('approved fractions and approved unit conversions remain usable for PDF readiness',()=>{
 for(const [quantity,unit,catalog]of [['0.30/200','رول',{id:'C',code:'V',baseUnit:'رول'}],['0.28/70','رول',{id:'C',code:'V',baseUnit:'رول'}],['1','عدد',{id:'C',code:'ec013',baseUnit:'رول'}]])
  assert.deepEqual(bomReadiness([{id:'L',section:'مصرفی',itemName:'قلم',catalogItemId:'C',quantity,unit}],[catalog]),[]);
});
test('the reproducible packaged migration stays publisher-only and ordinary startup does not replace BOM data',async t=>{
 const sqlDirectory=mkdtempSync(join(tmpdir(),'bpa-bom-migrations-'));
 t.after(()=>{assert.equal(dirname(resolve(sqlDirectory)),resolve(tmpdir()));rmSync(sqlDirectory,{recursive:true,force:true});});
 // New publisher SQL is versioned with the host; older SQL remains in Drizzle.
 for(const m of releaseMigrations){
  const packaged=new URL('deployment/node-host/release-migrations/'+m.file,root);
  copyFileSync(existsSync(packaged)?packaged:new URL('drizzle/'+(m.source||m.file),root),join(sqlDirectory,m.file));
 }
 assert.equal(buildPdfBomReplacementSql(data),migration);
 assert.equal(readFileSync(new URL('deployment/node-host/release-migrations/0119_bom_pdf_replacement.sql',root),'utf8'),migration);
 assert.equal(releaseMigrations.find(m=>m.id==='0119-bom-pdf-replacement').mode,'publisher');
 const db=fixture();db.exec(readFileSync(new URL('drizzle/0134_injection_weight_standards.sql',root),'utf8'));db.exec('CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT DEFAULT CURRENT_TIMESTAMP)');
 seed0420AdditiveFixture(db);
 // These newer additive schemas are already installed in the simulated host below.
 for(const migration of releaseMigrations.filter(row=>row.mode==='additive'&&Number(row.file.slice(0,4))>=160)){
  db.exec(readFileSync(join(sqlDirectory,migration.file),'utf8'));
 }
 // Install the reviewed BOM structures at startup, then exercise publisher replay.
 const pending = new Set([
  '0118-bom-revision-source-columns','0119-bom-pdf-replacement','0156-bom-revision-amendments',
  '0157-bom-plan-cutovers','0159-erp-assistant-private-history',
 ]);
 for(const m of releaseMigrations.filter(m=>!pending.has(m.id)))db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(m.id);
 const before=history(db);await applyAdditiveReleaseMigrations(db,{sqlDirectory});
 assert.equal(history(db),before);assert.equal(db.prepare("SELECT status FROM bom_revisions WHERE id='OLD'").get().status,'active');
 assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='bom_pdf_replacement_runs'").get(),undefined);
 await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,environment:'liara-production',productionEnabled:'1',backupVerified:true}),/MAINTENANCE/);
 assert.equal(history(db),before);
 await applyPublisherReleaseMigrations(db,{sqlDirectory,environment:'liara-production',productionEnabled:'0',backupVerified:true});
 assert.ok(db.prepare("SELECT 1 FROM host_schema_updates WHERE id='0156-bom-revision-amendments'").get());
 await applyPublisherReleaseMigrations(db,{sqlDirectory,environment:'liara-production',productionEnabled:'0',backupVerified:true});
 assert.equal(history(db),before);assert.equal(db.prepare("SELECT status FROM bom_revisions WHERE id='OLD'").get().status,'archived');db.close();
});
test('metal/plastic shafts and single/four-piece valves remain independent exact PDF choices',()=>{
 const d=(code,page)=>data.definitions.find(d=>d.productCode===code&&d.sourcePage===page);
 const quantity=(d,name)=>d.rows.find(r=>r.name===name)?.quantity;
 assert.equal(quantity(d('BPD-10',1),'سیلیکون 1 تکه'),'2');assert.equal(quantity(d('BPD-10',3),'سیلیکون 4 تکه'),'8');
 assert.equal(quantity(d('BPS-10',1),'سیلیکون 1 تکه'),'1');assert.equal(quantity(d('BPS-10',3),'سیلیکون 4 تکه'),'4');
 assert.equal(quantity(d('BPD-10',1),'شفت سایز 10'),'1');assert.equal(quantity(d('BPD-10',2),'شفت10'),'1');
 for(const page of [1,2,3,4])assert.equal(quantity(d('BPD-10',page),'قفل کانولا'),'4');
 assert.equal(quantity(d('BPS-5',2),'شفت5'),'1');assert.equal(quantity(d('BPS-5',2),'پین'),'2');
});
test('a missing product basis cannot create guessed masters or partially retire the existing set',()=>{
 const db=fixture();db.exec("DELETE FROM products WHERE code='BPS-5'");const before=history(db);apply(db);
 assert.equal(db.prepare("SELECT status FROM bom_revisions WHERE id='OLD'").get().status,'active');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM bom_revisions WHERE id LIKE 'BOM-PDF-%'").get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM products WHERE code='BPS-5'").get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM bom_pdf_replacement_runs').get().n,0);assert.equal(history(db),before);db.close();
});
test('a publisher cannot mark a missing product basis as an installed replacement',async()=>{
 const db=fixture();db.exec(readFileSync(new URL('drizzle/0134_injection_weight_standards.sql',root),'utf8'));db.exec("DELETE FROM products WHERE code='BPS-5';CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT DEFAULT CURRENT_TIMESTAMP)");
 for(const m of releaseMigrations.filter(m=>m.id!=='0119-bom-pdf-replacement'))db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(m.id);
 const before=history(db);await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory:new URL('drizzle/',root),environment:'liara-production',productionEnabled:'0',backupVerified:true}),/BOM_PDF_PRODUCT_BASIS_REQUIRED/);
 assert.equal(db.prepare("SELECT status FROM bom_revisions WHERE id='OLD'").get().status,'active');assert.equal(history(db),before);
 assert.equal(db.prepare("SELECT 1 FROM host_schema_updates WHERE id='0119-bom-pdf-replacement'").get(),undefined);db.close();
});
