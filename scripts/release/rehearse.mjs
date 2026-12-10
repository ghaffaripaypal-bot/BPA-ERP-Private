import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {hash, loadCandidate} from './lib/identity.mjs';
import {privateDirectory, verifyPrivate} from './lib/private-backup.mjs';
import {readJson, writeExclusive, assert, same} from './lib/io.mjs';

export function schemaState(database, digest=hash) {
  const schema = database.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  const migrations = database.prepare('SELECT id FROM host_schema_updates ORDER BY id').all().map(row => row.id);
  const tables = database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row => row.name);
  const fingerprints = {};
  for (const name of tables) {
    const rows = database.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '" ORDER BY rowid').all();
    fingerprints[name] = {rows: rows.length, sha256: digest(JSON.stringify(rows))};
  }
  return {
    schemaSha256: digest(JSON.stringify(schema)),
    migrations,
    fingerprints,
    integrity: database.pragma('integrity_check', {simple: true}),
    foreignKeyViolations: database.pragma('foreign_key_check').length,
  };
}

// These are the only reviewed additions that initialize a new column on existing business rows.
// A preexisting column (including a populated historical value) stays in the old projection.
const reviewedColumns=[
  {migration:'0145-daily-report-reminder-structure',table:'payroll_entries',column:'daily_report_fine',type:'REAL',defaultSql:'0',defaultValue:0},
  {migration:'0146-chat-read-cursor',table:'conversation_members',column:'last_read_message_id',type:'TEXT',defaultSql:"''",defaultValue:''},
  {migration:'0152-injection-request-catalog-source',table:'injection_material_requests',column:'requested_material_catalog_id',type:'TEXT',defaultSql:null,defaultValue:null,
   foreignKey:{table:'inventory_catalog',to:'id',onDelete:'RESTRICT'}},
  {migration:'0166-raw-parts-transfer-catalog',table:'warehouse_transfers',column:'raw_parts_catalog_id',type:'TEXT',defaultSql:null,defaultValue:null,
   foreignKey:{table:'inventory_catalog',to:'id',onDelete:'RESTRICT'}},
  {migration:'0170-purchase-receipt-invoice-no',table:'purchase_receipts',column:'invoice_no',type:'TEXT',defaultSql:"''",defaultValue:''},
  {migration:'0171-inventory-movement-invoice-no',table:'inventory_movements',column:'invoice_no',type:'TEXT',defaultSql:"''",defaultValue:''},
  {migration:'0174-qc-invoice-no',table:'qc_inspections',column:'invoice_no',type:'TEXT',defaultSql:"''",defaultValue:''},
  {migration:'0174-qc-invoice-no',table:'qc_manual_trace_forms',column:'invoice_no',type:'TEXT',defaultSql:"''",defaultValue:''},
];
const ident=name=>'"'+name.replaceAll('"','""')+'"';
const tableColumns=(db,table)=>db.prepare('SELECT * FROM pragma_table_xinfo(?) ORDER BY cid').all(table);
const relatedObjects=(db,table)=>db.prepare("SELECT type,name,sql FROM sqlite_schema WHERE tbl_name=? AND type<>'table' ORDER BY type,name").all(table);
const tableDdl=(db,table)=>db.prepare("SELECT sql FROM sqlite_schema WHERE name=? AND type='table'").get(table)?.sql;

function rowProjection(db,table,columns){
 const aliases=new Set(columns.map(c=>c.name.toLowerCase()));
 const rowid=['rowid','_rowid_','oid'].find(name=>!aliases.has(name));
 assert(rowid,'REHEARSAL_ROW_ID_UNAVAILABLE');
 // Use raw rowids, storage classes and exact 64-bit integers. No private values enter the receipt.
 const query='SELECT '+[rowid,...columns.map(c=>ident(c.name))].join(',')+' FROM '+ident(table)+' ORDER BY '+rowid;
 const digest=createHash('sha256');let rows=0;
 for(const row of db.prepare(query).raw().safeIntegers().iterate()){
  const encoded=row.map(value=>{
   if(typeof value==='bigint')return ['integer',value.toString()];
   if(typeof value==='number'){
    const bytes=Buffer.allocUnsafe(8);bytes.writeDoubleBE(value);return ['real',bytes.toString('hex')];
   }
   if(Buffer.isBuffer(value))return ['blob',value.toString('base64')];
   return value;
  });
  digest.update(JSON.stringify(encoded)+'\n');rows++;
 }
 return {rows,sha256:digest.digest('hex')};
}

export function captureReviewedColumns(db,markers){
 const baseline=[];
 for(const rule of reviewedColumns){
  if(!markers.includes(rule.migration))continue;
  const ddl=tableDdl(db,rule.table);if(!ddl)continue;
  const columns=tableColumns(db,rule.table);
  baseline.push({rule,ddl,columns,objects:relatedObjects(db,rule.table),rows:rowProjection(db,rule.table,columns)});
 }
 return baseline;
}

export function checkBusinessRecords(db,before,after,reviewed){
 const additions=[];
 for(const {rule,ddl,columns,objects,rows} of reviewed){
  const actual=tableColumns(db,rule.table);
  const existing=columns.some(c=>c.name===rule.column);
  const column=actual.find(c=>c.name===rule.column);
  const nullable=rule.defaultSql===null;
  const foreignKey=rule.foreignKey;
  assert(column&&column.type.toUpperCase()===rule.type&&column.notnull===(nullable?0:1)&&column.pk===0&&column.hidden===0&&column.dflt_value===rule.defaultSql,'REHEARSAL_COLUMN_DECLARATION_CHANGED');
  if(foreignKey){
   const references=db.prepare('SELECT * FROM pragma_foreign_key_list(?)').all(rule.table);
   const matches=references.filter(key=>key.from===rule.column);
   const key=matches[0];
   const singleColumn=key&&references.filter(other=>other.id===key.id).length===1;
   assert(matches.length===1&&singleColumn&&key.seq===0&&key.table===foreignKey.table&&key.to===foreignKey.to&&key.on_delete===foreignKey.onDelete&&key.on_update==='NO ACTION'&&key.match==='NONE','REHEARSAL_COLUMN_DECLARATION_CHANGED');
  }
  assert(same(existing?actual:actual.slice(0,-1),columns)&&same(relatedObjects(db,rule.table),objects),'REHEARSAL_OLD_SCHEMA_CHANGED');
  if(existing){
   assert(tableDdl(db,rule.table)===ddl,'REHEARSAL_OLD_SCHEMA_CHANGED');
  }else{
   const defaultClause=nullable?'':' NOT NULL DEFAULT '+rule.defaultSql;
   const referenceClause=foreignKey?' REFERENCES '+foreignKey.table+'('+foreignKey.to+') ON DELETE '+foreignKey.onDelete:'';
   const fragment=', '+rule.column+' '+rule.type+defaultClause+referenceClause;
   const newDdl=tableDdl(db,rule.table);
   assert(actual.at(-1)?.name===rule.column&&newDdl?.includes(fragment)&&newDdl.replace(fragment,'')===ddl,'REHEARSAL_OLD_SCHEMA_CHANGED');
   const field=ident(rule.column);
   const wrong=db.prepare('SELECT 1 FROM '+ident(rule.table)+' WHERE typeof('+field+')<>? OR '+field+' IS NOT ? LIMIT 1').get(nullable?'null':rule.type.toLowerCase(),rule.defaultValue);
   assert(!wrong,'REHEARSAL_ADDED_COLUMN_VALUE_CHANGED');
   additions.push({table:rule.table,column:rule.column,rows:rows.rows});
  }
  assert(same(rows,rowProjection(db,rule.table,columns)),'REHEARSAL_UNEXPECTED_BUSINESS_RECORD_CHANGES');
 }
 const allowed=new Set(additions.map(item=>item.table));
 const changedTables=Object.keys(before).filter(name=>name!=='host_schema_updates'&&!allowed.has(name)&&!same(before[name],after[name]));
 assert(!changedTables.length,'REHEARSAL_UNEXPECTED_BUSINESS_RECORD_CHANGES');
 return {changedTables,additions};
}

export function rehearsedMigrationMarkersMatch(before, applied, after, expected) {
  // The host applies in registry order while schema snapshots read markers ordered by ID.
  return same(applied, expected) && same(after, [...before, ...expected].sort());
}

export async function rehearseMigrations(repo) {
  const candidate = await loadCandidate(repo);
  const [seal, fresh, reference] = await Promise.all([
    readJson(path.join(candidate.out, 'candidate-seal-' + candidate.commit + '.json')),
    readJson(path.join(candidate.out, 'fresh-independent-preflight.json')),
    readJson(path.join(candidate.out, 'initial-readonly-preflight.json')),
  ]);
  const {id: sealId, proof} = seal;
  const source = path.resolve(fresh.restoredDatabase || '');
  const relative = path.relative(path.resolve(os.homedir(), '.codex'), source);
  assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && await fs.realpath(source) === source, 'PRIVATE_RESTORED_DATABASE_REQUIRED');
  assert(fresh.format === 'bpa-scratch-independent-v1' && fresh.independent === true && fresh.restored === true && fresh.version === reference.baseline.version && fresh.release === reference.baseline.release && fresh.manifestSha256 === fresh.proof?.manifestSha256, 'EXACT_INDEPENDENT_RESTORE_REQUIRED');
  const data = await fs.readFile(source);
  const sourceSha256 = hash(data);
  const nativeManifest = await fs.readFile(path.join(path.dirname(source), 'manifest.private.json'));
  assert(hash(nativeManifest) === fresh.manifestSha256, 'EXACT_RESTORED_MANIFEST_REQUIRED');
  assert(!fresh.restoredDatabaseSha256 || sourceSha256 === fresh.restoredDatabaseSha256, 'RESTORED_DATABASE_HASH_DRIFT');
  assert(proof.version === candidate.version && proof.commit === candidate.commit && hash(JSON.stringify(proof)) === sealId, 'EXACT_CANDIDATE_SEAL_REQUIRED');
  const {dir, sid} = await privateDirectory('rehearsal-');
  const copied = path.join(dir, 'erp-copy.sqlite');
  await fs.writeFile(copied, data, {mode: 0o600, flag: 'wx'});
  verifyPrivate(dir, sid);
  const {applyAdditiveReleaseMigrations} = await import(pathToFileURL(path.join(proof.stage, 'release-migrations.mjs')).href);
  const requireHost = createRequire(pathToFileURL(path.join(repo, 'deployment/node-host/package.json')));
  const Database = requireHost('better-sqlite3');
  const database = new Database(copied, {fileMustExist: true});
  try {
    const before = schemaState(database, hash);
    assert(before.integrity === 'ok' && !before.foreignKeyViolations && before.schemaSha256 === reference.baselineRuntime.schemaSha256 && same(before.migrations, reference.baselineRuntime.migrations), 'REHEARSAL_BASELINE_DRIFT');
    const options = {sqlDirectory: path.join(proof.stage, 'release-migrations')};
    const expectedMarkers = proof.startupMigrationIds || [];
    const reviewed=captureReviewedColumns(database,expectedMarkers);
    const first = await applyAdditiveReleaseMigrations(database, options);
    const after = schemaState(database, hash);
    assert(after.integrity === 'ok' && !after.foreignKeyViolations && rehearsedMigrationMarkersMatch(before.migrations, first.applied, after.migrations, expectedMarkers), 'ADDITIVE_SCHEMA_REHEARSAL_FAILED');
    const beforeEntries = Object.entries(before.fingerprints);
    const {changedTables,additions}=checkBusinessRecords(database,before.fingerprints,after.fingerprints,reviewed);
    const addedTables = Object.keys(after.fingerprints).filter(name => !Object.hasOwn(before.fingerprints, name)).sort();
    assert(same((await applyAdditiveReleaseMigrations(database, options)).applied, []) && same(schemaState(database, hash), after), 'ADDITIVE_SCHEMA_REPLAY_FAILED');
    assert(hash(await fs.readFile(source)) === sourceSha256, 'INDEPENDENT_ORIGINAL_CHANGED');
    const addedObjects = after.schemaSha256 === before.schemaSha256 ? [] : undefined;
    const evidence = {
      commit: candidate.commit,
      sealId,
      baseline: reference.baseline,
      backupSha256: fresh.sha256,
      backupManifestSha256: fresh.manifestSha256,
      sourceSha256,
      candidateManifestSha256: proof.manifestSha256,
      beforeSchemaSha256: before.schemaSha256,
      afterSchemaSha256: after.schemaSha256,
      addedObjects: [],
      addedTables,
      verifiedAdditiveColumns:additions,
      addedTableCounts: Object.fromEntries(addedTables.map(name => [name, after.fingerprints[name].rows])),
      beforeMarkers: before.migrations,
      afterMarkers: after.migrations,
      tablesUnchanged: beforeEntries.length - changedTables.length,
      changedTables,
      integrity: after.integrity,
      foreignKeyViolations: after.foreignKeyViolations,
      replaySkipped: true,
      originalUnchanged: true,
      liveWrites: false,
      at: new Date().toISOString(),
    };
    // additive schema changes may alter sqlite_master without adding tables; record schema hash shift only.
    evidence.schemaChanged = evidence.beforeSchemaSha256 !== evidence.afterSchemaSha256;
    void addedObjects;
    await writeExclusive(path.join(candidate.out, 'additive-rehearsal-' + candidate.commit + '.json'), evidence);
    return evidence;
  } finally {
    database.close();
  }
}
