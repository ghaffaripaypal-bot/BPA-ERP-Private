import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';

const id='0152-injection-request-catalog-source';
const migration=releaseMigrations.find(row=>row.id===id);
const options={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
const workerSql=readFileSync(new URL('../drizzle/0152_injection_request_catalog_source.sql',import.meta.url),'utf8');
function fixture(t){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE inventory_catalog(id TEXT PRIMARY KEY); CREATE TABLE injection_material_requests(id TEXT PRIMARY KEY, material_item_id TEXT NOT NULL, material_lot TEXT NOT NULL); INSERT INTO inventory_catalog VALUES('NEW'); INSERT INTO injection_material_requests VALUES('OLD','ITEM','LOT');");
 return db;
}

test('host and Worker migration agree, preserve old rows and keep catalog lineage on replay',async t=>{
 assert.equal(migration?.file,'0152_injection_request_catalog_source.sql');
 assert.equal(workerSql,readFileSync(new URL('../deployment/node-host/release-migrations/'+migration.file,import.meta.url),'utf8'));
 const db=fixture(t);
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[id]);
 const row=()=>({...db.prepare("SELECT * FROM injection_material_requests WHERE id='OLD'").get()});
 assert.deepEqual(row(),{id:'OLD',material_item_id:'ITEM',material_lot:'LOT',requested_material_catalog_id:null});
 db.exec("INSERT INTO injection_material_requests VALUES('PENDING','','','NEW')");
 assert.throws(()=>db.exec("DELETE FROM inventory_catalog WHERE id='NEW'"),/FOREIGN KEY/);
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);
 assert.deepEqual(row(),{id:'OLD',material_item_id:'ITEM',material_lot:'LOT',requested_material_catalog_id:null});
});

test('host accepts a correctly preinstalled Worker column but rejects malformed prior shape',async t=>{
 const synced=fixture(t);
 synced.exec(workerSql);
 assert.deepEqual((await applyPublisherReleaseMigrations(synced,options)).applied,[id]);
 const invalid=fixture(t);
 invalid.exec('ALTER TABLE injection_material_requests ADD COLUMN requested_material_catalog_id TEXT');
 await assert.rejects(applyPublisherReleaseMigrations(invalid,options),/INJECTION_REQUEST_CATALOG_SCHEMA_MISMATCH/);
 assert.equal(invalid.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id=?").get(id).n,0);
});
