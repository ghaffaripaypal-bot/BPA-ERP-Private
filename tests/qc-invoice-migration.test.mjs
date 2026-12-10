import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {captureReviewedColumns,checkBusinessRecords,schemaState} from '../scripts/release/rehearse.mjs';
import {BackupValidationError,prepareBackupRestore} from '../app/lib/backup-restore-plan.mjs';

const migrationId='0174-qc-invoice-no';
const migrations=releaseMigrations.filter(row=>row.id===migrationId);
const sqlDirectory=new URL('../deployment/node-host/release-migrations/',import.meta.url);
const qcTables=['qc_inspections','qc_manual_trace_forms'];
const apply=db=>applyPublisherReleaseMigrations(db,{
  sqlDirectory,environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations,
});

function oldDatabase(t){
  const d1=new SqliteBinding(':memory:');
  const db=d1.database;
  t.after(()=>db.close());
  db.exec('CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  for(const [index,table] of qcTables.entries()){
    db.exec(`CREATE TABLE ${table}(id TEXT PRIMARY KEY, lot_number TEXT NOT NULL);
      INSERT INTO ${table} VALUES('OLD-${index}','LOT-${index}');`);
  }
  return d1;
}

test('QC invoice migration keeps existing identities and lots, then replays with the populated invoice intact',async t=>{
  assert.equal(migrations[0]?.mode,'additive');
  const file=migrations[0].file;
  assert.deepEqual(readFileSync(new URL(file,sqlDirectory)),readFileSync(new URL('../drizzle/'+file,import.meta.url)));
  const {database:db}=oldDatabase(t);
  const before=schemaState(db).fingerprints;
  const reviewed=captureReviewedColumns(db,[migrationId]);
  assert.deepEqual(await apply(db),{applied:[migrationId]});
  assert.deepEqual(checkBusinessRecords(db,before,schemaState(db).fingerprints,reviewed).additions,
    qcTables.map(table=>({table,column:'invoice_no',rows:1})));
  for(const [index,table] of qcTables.entries()){
    assert.deepEqual({...db.prepare(`SELECT * FROM ${table}`).get()},
      {id:`OLD-${index}`,lot_number:`LOT-${index}`,invoice_no:''});
    db.prepare(`UPDATE ${table} SET invoice_no=?`).run('00017/ب');
  }
  assert.deepEqual(await apply(db),{applied:[]});
  for(const table of qcTables)assert.equal(db.prepare(`SELECT invoice_no FROM ${table}`).get().invoice_no,'00017/ب');
});

test('QC invoice migration accepts a valid pre-installed column and fails atomically on incompatible schema',async t=>{
  const {database:db}=oldDatabase(t);
  const {database:partial}=oldDatabase(t);
  db.exec("ALTER TABLE qc_inspections ADD COLUMN invoice_no TEXT NOT NULL DEFAULT ''; UPDATE qc_inspections SET invoice_no='001';");
  assert.deepEqual(await apply(db),{applied:[migrationId]});
  assert.equal(db.prepare('SELECT invoice_no FROM qc_inspections').get().invoice_no,'001');
  assert.equal(db.prepare('SELECT invoice_no FROM qc_manual_trace_forms').get().invoice_no,'');
  partial.exec('ALTER TABLE qc_manual_trace_forms ADD COLUMN invoice_no INTEGER');
  await assert.rejects(apply(partial),/QC_INVOICE_SCHEMA_MISMATCH/);
  assert.equal(partial.prepare('SELECT 1 FROM host_schema_updates WHERE id=?').get(migrationId),undefined);
  assert.ok(!partial.prepare('PRAGMA table_info(qc_inspections)').all().some(column=>column.name==='invoice_no'));
});

test('QC JSON backup restores both old blank and new exact invoice values',async t=>{
  const d1=oldDatabase(t);
  const db=d1.database;
  const snapshot=()=>({
    system:'BPA ERP',format:'bpa-backup-v1',tables:qcTables,
    data:Object.fromEntries(qcTables.map(table=>[table,db.prepare(`SELECT * FROM ${table}`).all()])),
  });
  const legacy=snapshot();
  await apply(db);
  for(const table of qcTables)db.prepare(`UPDATE ${table} SET invoice_no=?`).run('00031/ب');
  const numbered=snapshot();
  for(const target of [legacy,numbered]){
    const plan=await prepareBackupRestore(d1,target,snapshot(),qcTables);
    await d1.batch(plan.statements);
    assert.deepEqual(qcTables.map(table=>snapshot().data[table][0].invoice_no),
      target===legacy?['','']:['00031/ب','00031/ب']);
  }
  const invalid=structuredClone(numbered);
  invalid.data.qc_manual_trace_forms[0].invoice_no=31;
  await assert.rejects(prepareBackupRestore(d1,invalid,snapshot(),qcTables),BackupValidationError);
});
