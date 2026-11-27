import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import {migrationDelta} from '../scripts/release/lib/migrations.mjs';
import {stageHostMigrationFixture} from './helpers/host-migration-fixture.mjs';

const drizzle=new URL('../drizzle/',import.meta.url);
const markers=['0156-bom-revision-amendments','0157-bom-plan-cutovers'];
const pair=releaseMigrations.filter(m=>markers.includes(m.id));
const prior=releaseMigrations.filter(m=>m.id.slice(0,4)<'0156');
const maintenance={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:pair};

function baseline(t){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 for(const name of readdirSync(drizzle).filter(f=>/^\d{4}_.*\.sql$/.test(f)&&f<'0156').sort())
  db.exec(readFileSync(new URL(name,drizzle),'utf8'));
 db.exec('CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT DEFAULT CURRENT_TIMESTAMP)');
 for(const {id} of prior)db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(id);
 db.exec("INSERT INTO products(id,code,name) VALUES('fixture-product','fixture','fixture'); INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('old','fixture-product',1,'active'); INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('fixture-line','old','fixture','original','2','piece')");
 return db;
}
const objects=db=>db.prepare("SELECT name,type,tbl_name,sql FROM sqlite_schema ORDER BY name").all();
const applied=db=>db.prepare("SELECT id FROM host_schema_updates WHERE id LIKE '0156-%' OR id LIKE '0157-%' ORDER BY id").all().map(row=>row.id);

test('the two BOM migrations rehearse at startup on existing records and replay on both host paths',async t=>{
 const db=baseline(t),sqlDirectory=stageHostMigrationFixture(t);
 const delta=migrationDelta(prior,releaseMigrations);
 assert.deepEqual(delta.ids.slice(0,markers.length),markers);
 assert.deepEqual(pair.map(m=>m.mode),['additive','additive']);
 assert.deepEqual(pair.map(m=>m.atomicGroup),['bom-plan-amendments','bom-plan-amendments']);
 const startupMigrations=delta.additive.map(m=>m.id);
 const rows=()=>db.prepare("SELECT * FROM bom_lines WHERE id='fixture-line'").get();
 const before=rows();
 assert.deepEqual((await applyAdditiveReleaseMigrations(db,{sqlDirectory})).applied,startupMigrations);
 assert.deepEqual(applied(db),markers);
 assert.deepEqual(rows(),before);
 for(const table of ['bom_revision_amendments','bom_plan_cutovers'])
  assert.equal(db.prepare('SELECT count(*) AS count FROM '+table).get().count,0);
 const after=objects(db);
 assert.deepEqual((await applyAdditiveReleaseMigrations(db,{sqlDirectory})).applied,[]);
 const installedMigrations=releaseMigrations.filter(m=>prior.includes(m)||delta.additive.includes(m));
 assert.deepEqual((await applyPublisherReleaseMigrations(db,{...maintenance,migrations:installedMigrations,sqlDirectory})).applied,[]);
 assert.deepEqual(objects(db),after);
 assert.deepEqual(rows(),before);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 db.exec("DROP TRIGGER bom_amendment_line_update; CREATE TRIGGER bom_amendment_line_update AFTER UPDATE ON bom_lines BEGIN SELECT 1; END");
 await assert.rejects(applyAdditiveReleaseMigrations(db,{sqlDirectory}),/BOM_AMENDMENT_SCHEMA_MISMATCH/);
});

test('changed trigger SQL, changed view SQL and partial BOM receipts fail before commit',async t=>{
 const db=baseline(t),sqlDirectory=stageHostMigrationFixture(t),before=objects(db);
 for(const [migration,from,to,error] of [
  [pair[0],'content_version+1','content_version+2',/BOM_AMENDMENT_SCHEMA_MISMATCH/],
  [pair[1],'SUM(w.total_count)','SUM(w.accepted_count)',/BOM_CUTOVER_SCHEMA_MISMATCH/],
 ]){
  const file=new URL(migration.file,sqlDirectory),valid=readFileSync(file,'utf8');
  assert.ok(valid.includes(from));writeFileSync(file,valid.replace(from,to));
  await assert.rejects(applyAdditiveReleaseMigrations(db,{sqlDirectory}),error);
  assert.deepEqual(objects(db),before);assert.deepEqual(applied(db),[]);
  writeFileSync(file,valid);
 }
 db.exec('CREATE VIEW bom_order_revision_segments AS SELECT 0 AS revision_id');
 await assert.rejects(applyPublisherReleaseMigrations(db,{...maintenance,sqlDirectory}),/BOM_CUTOVER_SCHEMA_MISMATCH/);
 assert.deepEqual(applied(db),[]);
 db.exec('DROP VIEW bom_order_revision_segments');
 db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(markers[0]);
 await assert.rejects(applyAdditiveReleaseMigrations(db,{sqlDirectory}),/PARTIAL_RELEASE_MIGRATION_GROUP/);
 assert.deepEqual(objects(db),before);assert.deepEqual(applied(db),[markers[0]]);
});
