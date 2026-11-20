import {stageHostMigrationFixture} from './helpers/host-migration-fixture.mjs';
import {ensureBomRuntimeColumns,isolateOwnerBomDataMigration} from './helpers/bom-runtime-columns.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {releaseMigrations,applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import {releasePaths,requiredMigrations} from '../scripts/lib/liara-release-intent.mjs';

const root=new URL('../',import.meta.url),drizzleDirectory=new URL('drizzle/',root),sqlDirectory=stageHostMigrationFixture(test);
const additions=[
 {id:'0114-leave-entitlement',file:'0114_leave_entitlement.sql',mode:'publisher'},
 {id:'0115-manual-attendance',file:'0115_manual_attendance.sql',mode:'publisher'},
];
const tables=['personnel_leave_entitlements','personnel_leave_allocations','attendance_manual_requests','attendance_manual_audit'];
const triggers=['manual_attendance_audit_no_update','manual_attendance_audit_no_delete','manual_attendance_original_immutable','manual_attendance_request_no_delete'];
const maintenance={sqlDirectory,environment:'liara-production',productionEnabled:'0',backupVerified:true};
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 const files=readdirSync(drizzleDirectory).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&f<'0114').sort();
 for(const file of files.filter(f=>f<'0086'))db.exec(readFileSync(new URL(file,drizzleDirectory),'utf8'));
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-vahedi','synthetic-migration-keeper','Synthetic keeper','مسئول انبار کلین‌روم',1);
 INSERT INTO warehouses(id,code,name,keeper_user_id,keeper_name,is_active,created_by_user_id) VALUES('SYNTH-W','WH-CLEAN','Synthetic','usr-vahedi','Synthetic keeper',1,'synthetic');
 INSERT INTO personnel(id,personnel_no,full_name) VALUES('SYNTH-P','SYNTH-P','Synthetic person');
 INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES('SYNTH-F','bank','Synthetic account',125,'synthetic','Synthetic actor');`);
 for(const file of files.filter(f=>f>='0086'))db.exec(readFileSync(new URL(file,drizzleDirectory),'utf8'));
 // This scenario proves only114/115. Install unrelated later schema and
 // custody changes before the historical fingerprints, including injection120.
 // The owner BOM data packet119 is explicitly isolated by the shared helper;
 // its actual guarded replacement has independent tests with real prerequisites.
 for(const m of releaseMigrations.filter(m=>Number(m.id.slice(0,4))>115&&m.id!=='0119-bom-pdf-replacement'&&!files.includes(m.source??m.file)))db.exec(readFileSync(new URL(m.file,sqlDirectory),'utf8'));
 ensureBomRuntimeColumns(db);isolateOwnerBomDataMigration(db);
 const targetIds=new Set(additions.map(m=>m.id));
 for(const m of releaseMigrations.filter(m=>!targetIds.has(m.id)))db.prepare('INSERT OR IGNORE INTO host_schema_updates(id) VALUES(?)').run(m.id);
 return db;
}
const names=db=>db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name);
function fingerprints(db,selected){return Object.fromEntries(selected.map(name=>{
 const statement=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"');statement.setReadBigInts(true);
 const rows=statement.all();
 const encoded=rows.map(row=>JSON.stringify(row,(_key,value)=>typeof value==='bigint'?{integer:value.toString()}:value instanceof Uint8Array?{blob:Buffer.from(value).toString('hex')}:value)).sort();
 return [name,{rows:rows.length,sha256:createHash('sha256').update(encoded.join('\n')).digest('hex')}];
}));}

test('finance114/115 enter the guarded publisher, intent manifest and byte-identical deployment SQL',()=>{
 for(const expected of additions){
  assert.deepEqual(releaseMigrations.find(m=>m.id===expected.id),expected);
  assert.ok(requiredMigrations.includes(expected.id));
  assert.ok(releasePaths.includes('release-migrations/'+expected.file));
  assert.equal(readFileSync(new URL('deployment/node-host/release-migrations/'+expected.file,root),'utf8'),readFileSync(new URL(expected.file,sqlDirectory),'utf8'));
 }
 const prepare=readFileSync(new URL('scripts/prepare-liara-release.mjs',root),'utf8');
 assert.match(prepare,/for\(const migration of releaseMigrations\)await fs\.copyFile/);
});

test('pre114 synthetic schema installs empty HR sidecars only after verified maintenance; replay changes no old rows',async()=>{
 const db=fixture();try{
  const oldTables=names(db).filter(n=>n!=='host_schema_updates'),before=fingerprints(db,oldTables);
  const oldSchema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  assert.ok(oldTables.length>100,'Representative pre114 repository schema');
  await applyAdditiveReleaseMigrations(db,{sqlDirectory});
  assert.ok(tables.every(n=>!names(db).includes(n)));
  for(const change of [{environment:'liara-copy'},{productionEnabled:'1'},{backupVerified:false}]){
   await assert.rejects(()=>applyPublisherReleaseMigrations(db,{...maintenance,...change}),/PRODUCTION|MAINTENANCE|BACKUP/);
   assert.ok(tables.every(n=>!names(db).includes(n)));assert.deepEqual(fingerprints(db,oldTables),before);
  }
  assert.deepEqual((await applyPublisherReleaseMigrations(db,maintenance)).applied,additions.map(m=>m.id));
  for(const name of tables)assert.equal(db.prepare('SELECT count(*) n FROM '+name).get().n,0);
  assert.deepEqual(db.prepare("SELECT name FROM sqlite_schema WHERE type='trigger' AND tbl_name IN ('attendance_manual_requests','attendance_manual_audit') ORDER BY name").all().map(r=>r.name),[...triggers].sort());
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE type='index' AND name IN ('idx_leave_allocations_person','idx_manual_attendance_pending','idx_manual_attendance_history','idx_manual_attendance_source')").get().n,4);
  assert.deepEqual(fingerprints(db,oldTables),before);
  for(const original of oldSchema)assert.deepEqual(db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE type=? AND name=?').get(original.type,original.name),original,'Old schema unchanged: '+original.name);
  const after=fingerprints(db,names(db)),changes=db.prepare('SELECT total_changes() n').get().n;
  assert.deepEqual((await applyPublisherReleaseMigrations(db,maintenance)).applied,[]);
  assert.equal(db.prepare('SELECT total_changes() n').get().n,changes);
  assert.deepEqual(fingerprints(db,names(db)),after);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  // The pre114 table definitions remain usable for a code-only release100 rollback.
  for(const name of oldTables)assert.ok(db.prepare('SELECT * FROM "'+name+'" LIMIT 0').all());
 }finally{db.close();}
});
