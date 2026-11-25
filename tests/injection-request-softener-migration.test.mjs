import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import {seed0420AdditiveFixture} from './helpers/host-migration-fixture.mjs';

test('publisher migration adds nullable softener once, preserves old rows and rejects invalid prior schema',async(t)=>{
 const filename='0124_injection_request_softener.sql',root=new URL('../',import.meta.url);
 assert.equal(readFileSync(new URL('drizzle/'+filename,root),'utf8'),readFileSync(new URL('deployment/node-host/release-migrations/'+filename,root),'utf8'));
 const setup=(definition)=>{const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE injection_material_requests(id TEXT PRIMARY KEY'+definition+'); CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');for(const table of ['warehouses','inventory_catalog','personnel','factory_users','personnel_leaves'])db.exec(`CREATE TABLE ${table}(id TEXT PRIMARY KEY)`);db.exec(readFileSync(new URL('drizzle/0134_injection_weight_standards.sql',root),'utf8'));seed0420AdditiveFixture(db);const add=db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)');for(const m of releaseMigrations)if(m.id!=='0124-injection-request-softener')add.run(m.id);db.exec("INSERT INTO injection_material_requests(id) VALUES('OLD')");return db;};
 const sqlDirectory=mkdtempSync(join(tmpdir(),'bpa-softener-migration-'));t.after(()=>rmSync(sqlDirectory,{recursive:true,force:true}));
 for(const m of releaseMigrations)copyFileSync(new URL('drizzle/'+(m.source||m.file),root),join(sqlDirectory,m.file));
 const options={environment:'liara-production',productionEnabled:'0',backupVerified:true,sqlDirectory,migrations:releaseMigrations.filter(m=>m.file===filename)};
 const db=setup('');assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,['0124-injection-request-softener']);assert.equal(db.prepare("SELECT softener_weight_grams FROM injection_material_requests WHERE id='OLD'").get().softener_weight_grams,null);assert.throws(()=>db.exec("UPDATE injection_material_requests SET softener_weight_grams=-1"));assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);db.close();
 const existing=setup(',softener_weight_grams REAL CHECK (softener_weight_grams IS NULL OR softener_weight_grams >= 0)');assert.deepEqual((await applyPublisherReleaseMigrations(existing,options)).applied,['0124-injection-request-softener']);existing.close();
 const invalid=setup(',softener_weight_grams REAL');await assert.rejects(applyPublisherReleaseMigrations(invalid,options),/INJECTION_SOFTENER_SCHEMA_MISMATCH/);assert.equal(invalid.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0124-injection-request-softener'").get().n,0);invalid.close();
});
