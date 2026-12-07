import {seedVerifiedHostSchema} from './helpers/host-migration-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {applyAdditiveReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';

const drizzle=new URL('../drizzle/',import.meta.url);
const packaged=new URL('../deployment/node-host/release-migrations/',import.meta.url);
const ids=['0136-warehouse-stock-locations','0137-two-stage-leave'];
const files=['0136_warehouse_stock_locations.sql','0137_two_stage_leave.sql'];
const tables=['warehouse_stock_locations','personnel_leave_supervisors','personnel_leave_approvals'];
const options={sqlDirectory:drizzle};

function fixture(t){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 for(const file of readdirSync(drizzle).filter(file=>/^\d{4}_.+\.sql$/.test(file)&&file<'0135').sort())
  db.exec(readFileSync(new URL(file,drizzle),'utf8'));
 db.exec("CREATE TABLE IF NOT EXISTS host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 seedVerifiedHostSchema(db);
 db.exec(readFileSync(new URL('0169_inventory_catalog_consolidations.sql',packaged),'utf8'));
 const mark=db.prepare('INSERT OR IGNORE INTO host_schema_updates(id) VALUES(?)');
 for(const migration of releaseMigrations.filter(m=>!ids.includes(m.id)))mark.run(migration.id);
 return db;
}
const schema=(db,names)=>db.prepare(`SELECT name FROM sqlite_schema WHERE name IN (${names.map(()=>'?').join(',')}) ORDER BY name`).all(...names).map(row=>row.name);
const markers=db=>db.prepare('SELECT id FROM host_schema_updates WHERE id IN (?,?) ORDER BY id').all(...ids).map(row=>row.id);

test('0.42.0 installs only the paired additive tables and index before serving, preserving the previous schema and rows',async t=>{
 const db=fixture(t);
 const migrations=releaseMigrations.filter(m=>ids.includes(m.id));
 assert.deepEqual(migrations.map(m=>m.id),ids);
 assert.deepEqual(migrations.map(m=>m.mode),['additive','additive']);
 assert.ok(migrations[0].atomicGroup && migrations[0].atomicGroup===migrations[1].atomicGroup);
 for(const file of files)assert.deepEqual(readFileSync(new URL(file,drizzle)),readFileSync(new URL(file,packaged)));
 db.exec(`INSERT INTO warehouses(id,code,name) VALUES('OLD-W','OLD-W','Existing warehouse');
 INSERT INTO inventory_catalog(id,code,name) VALUES('OLD-C','OLD-C','Existing component');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,current_qty,lot_number) VALUES('OLD-I','OLD-W','OLD-C','Existing component',29,'L-1');
 INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_date,status,created_by_user_id,created_by_name)
 VALUES('OLD-L','OLD-P','Existing person','daily','1405/08/27','registered','OLD-U','Existing actor');`);
 const stock=db.prepare('SELECT * FROM inventory_items ORDER BY id');
 const leaves=db.prepare('SELECT * FROM personnel_leaves ORDER BY id');
 const audits=db.prepare('SELECT * FROM audit_events ORDER BY id');
 const previous=()=>[stock.all(),leaves.all(),audits.all()];
 const oldSchema=db.prepare("SELECT name,type,sql FROM sqlite_schema WHERE tbl_name NOT IN ('warehouse_stock_locations','personnel_leave_supervisors','personnel_leave_approvals') ORDER BY name");
 const before=previous(),definitions=oldSchema.all();
 assert.deepEqual(schema(db,tables),[]);
 assert.deepEqual((await applyAdditiveReleaseMigrations(db,options)).applied,ids);
 assert.deepEqual(markers(db),ids);
 assert.deepEqual(schema(db,tables),[...tables].sort());
 for(const table of tables)assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0);
 assert.deepEqual(previous(),before);assert.deepEqual(oldSchema.all(),definitions);
 assert.deepEqual((await applyAdditiveReleaseMigrations(db,options)).applied,[]);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
});

test('new group rolls back both markers and does not replace an incompatible existing table',async t=>{
 const db=fixture(t);
 db.exec("CREATE TABLE personnel_leave_approvals(leave_id TEXT PRIMARY KEY,existing_data TEXT); INSERT INTO personnel_leave_approvals VALUES('OLD','keep')");
 await assert.rejects(()=>applyAdditiveReleaseMigrations(db,options),/RELEASE_0420_SCHEMA_MISMATCH/);
 assert.deepEqual(schema(db,tables),['personnel_leave_approvals']);
 assert.deepEqual(markers(db),[]);
 assert.equal(db.prepare('SELECT existing_data FROM personnel_leave_approvals').get().existing_data,'keep');
});

test('marker presence cannot bypass verification or silently recover a partial group',async t=>{
 const db=fixture(t);
 db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(ids[0]);
 await assert.rejects(()=>applyAdditiveReleaseMigrations(db,options),/PARTIAL_RELEASE_MIGRATION_GROUP/);
 db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(ids[1]);
 await assert.rejects(()=>applyAdditiveReleaseMigrations(db,options),/RELEASE_0420_SCHEMA_MISMATCH/);
 assert.deepEqual(markers(db),ids);
 assert.deepEqual(schema(db,tables),[]);
});
