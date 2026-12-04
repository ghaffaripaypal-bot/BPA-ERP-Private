import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,existsSync,mkdtempSync,linkSync,symlinkSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const root=new URL('../',import.meta.url),modulePath=new URL('app/lib/warehouse-lot-reconciliation.mjs',root);
const load=async()=>{assert.ok(existsSync(modulePath),'read-only historical reconciliation exists');return import(modulePath);};
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE inventory_items(id TEXT PRIMARY KEY,warehouse_id TEXT,item_name TEXT,unit TEXT,lot_number TEXT,supplier TEXT,current_qty REAL);
 CREATE TABLE inventory_movements(id TEXT PRIMARY KEY,item_id TEXT,warehouse_id TEXT,item_name TEXT,unit TEXT,lot_number TEXT,supplier TEXT,quantity REAL,movement_type TEXT,reference_no TEXT);
 CREATE TABLE unrelated(id TEXT PRIMARY KEY,value TEXT);INSERT INTO unrelated VALUES('KEEP','unchanged');
 CREATE TABLE operation_revision(id INTEGER PRIMARY KEY,revision INTEGER);INSERT INTO operation_revision VALUES(1,7);
 CREATE TABLE production_supply_revision(id INTEGER PRIMARY KEY,revision INTEGER);INSERT INTO production_supply_revision VALUES(1,9);
 INSERT INTO inventory_items VALUES('I','W','Part','unit','LOT','Supplier',7),('BLANK','W','Unknown Lot','unit','','Supplier',2);
 INSERT INTO inventory_movements VALUES('IN','I','W','Part','unit','LOT','Supplier',7,'initial_import','import'),('OUT','I','W','Part','unit','LOT','Supplier',2,'out','legacy'),('BASE','I','W','Part','unit','LOT','Supplier',2,'ledger_baseline_in','baseline'),('UNKNOWN','BLANK','W','Unknown Lot','unit','','Supplier',2,'in','legacy');`);return db;
}
const entireDb=db=>JSON.stringify({schema:db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name").all(),data:db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,db.prepare(`SELECT * FROM "${name}" ORDER BY 1`).all()])});
test('already linked known and unknown Lot rows produce documented NOOP while every original row/schema and ledger gross/net remain unchanged',async()=>{
 const m=await load(),db=fixture();try{const before=entireDb(db),report=m.reconcileWarehouseLotReferences(m.readLotTraceSnapshot(db));
 assert.equal(report.disposition,'no-op-existing-references');assert.equal(report.summary.existingReferences,4);assert.equal(report.summary.validExistingReferences,4);assert.equal(report.summary.knownLotReferences,3);assert.equal(report.summary.unknownLotReferences,1);assert.equal(report.summary.emptyReferences,0);assert.equal(report.candidates.length,0);assert.equal(report.unmatched.length,0);
 assert.deepEqual(report.ledger.find(row=>row.inventoryItemId==='I'),{inventoryItemId:'I',currentQty:7,grossIn:9,grossOut:2,net:7,baselineCount:1,initialImportCount:1});assert.equal(report.accountingDelta,0);assert.equal(report.writesPerformed,0);assert.equal(entireDb(db),before);assert.equal(m.applyWarehouseLotTrace,undefined);
 }finally{db.close();}
});
test('signed production refunds restore the offline ledger without changing movements or stock',async t=>{
 const m=await load(),db=fixture();
 t.after(()=>db.close());
 db.exec(`INSERT INTO inventory_movements VALUES
  ('USE','I','W','Part','unit','LOT','Supplier',-3,'production_consume','module'),
  ('REFUND','I','W','Part','unit','LOT','Supplier',3,'production_consume','module')`);
 const before=entireDb(db);
 const report=m.reconcileWarehouseLotReferences(m.readLotTraceSnapshot(db));
 const ledger=report.ledger.find(row=>row.inventoryItemId==='I');
 assert.deepEqual([ledger.grossIn,ledger.grossOut,ledger.net,ledger.currentQty],[12,5,7,7]);
 assert.equal(entireDb(db),before);
});

test('source and report hashes are deterministic independent of source row/key ordering and change on relevant source changes',async()=>{
 const m=await load(),db=fixture();try{const source=m.readLotTraceSnapshot(db),first=m.reconcileWarehouseLotReferences(source),reordered={movements:[...source.movements].reverse(),items:[...source.items].reverse(),schema:[...source.schema].reverse(),format:source.format};assert.deepEqual(m.reconcileWarehouseLotReferences(reordered),first);assert.match(first.sourceSha256,/^[a-f0-9]{64}$/);assert.match(first.reportSha256,/^[a-f0-9]{64}$/);db.exec("UPDATE inventory_items SET current_qty=8 WHERE id='I'");assert.notEqual(m.reconcileWarehouseLotReferences(m.readLotTraceSnapshot(db)).sourceSha256,first.sourceSha256);}finally{db.close();}
});
test('empty historical reference yields an exact unique CANDIDATE only; no accounting or persistent trace is created',async()=>{
 const m=await load(),db=fixture();try{db.exec("UPDATE inventory_movements SET item_id='' WHERE id='IN'");const before=entireDb(db),report=m.reconcileWarehouseLotReferences(m.readLotTraceSnapshot(db));assert.equal(report.disposition,'review-required-no-writes');assert.deepEqual(report.candidates,[{movementId:'IN',inventoryItemId:'I',matchBasis:'exact_legacy_tuple',status:'candidate-only-unapplied'}]);assert.equal(report.summary.emptyReferences,1);assert.equal(report.summary.candidateReferences,1);assert.equal(report.writesPerformed,0);assert.equal(entireDb(db),before);assert.equal(db.prepare("SELECT item_id FROM inventory_movements WHERE id='IN'").get().item_id,'');}finally{db.close();}
});
test('ambiguous, blank-Lot, missing and whitespace-different legacy text stays unmatched with exact candidate IDs',async()=>{
 const m=await load(),db=fixture();try{db.exec(`UPDATE inventory_movements SET item_id='';UPDATE inventory_movements SET supplier=' Supplier' WHERE id='OUT';INSERT INTO inventory_items SELECT 'DUP',warehouse_id,item_name,unit,lot_number,supplier,current_qty FROM inventory_items WHERE id='I';`);const before=entireDb(db),report=m.reconcileWarehouseLotReferences(m.readLotTraceSnapshot(db));assert.equal(report.candidates.length,0);assert.deepEqual(report.unmatched.map(row=>[row.movementId,row.reason,row.candidateIds]),[['BASE','ambiguous_exact_tuple',['DUP','I']],['IN','ambiguous_exact_tuple',['DUP','I']],['OUT','no_exact_tuple',[]],['UNKNOWN','unknown_lot',[]]]);assert.equal(entireDb(db),before);}finally{db.close();}
});
test('invalid or missing existing references are reported without guessing or replacing them',async()=>{
 const m=await load(),db=fixture();try{db.exec("UPDATE inventory_movements SET item_id='MISSING' WHERE id='IN';UPDATE inventory_movements SET unit='other' WHERE id='OUT';UPDATE inventory_movements SET item_id=NULL WHERE id='BASE'");const before=entireDb(db),report=m.reconcileWarehouseLotReferences(m.readLotTraceSnapshot(db));assert.deepEqual(report.references.map(row=>[row.movementId,row.status]),[['BASE','invalid_reference'],['IN','missing_item'],['OUT','identity_mismatch'],['UNKNOWN','valid']]);assert.deepEqual(report.references.find(row=>row.movementId==='OUT').mismatchFields,['unit']);assert.equal(report.candidates.length,0);assert.equal(report.summary.invalidExistingReferences,3);assert.equal(entireDb(db),before);}finally{db.close();}
});
test('malformed exact-match tuple is preserved and cannot become a candidate',async()=>{
 const m=await load(),db=fixture();try{db.exec("UPDATE inventory_movements SET item_id='',unit=NULL WHERE id='IN'");const report=m.reconcileWarehouseLotReferences(m.readLotTraceSnapshot(db));assert.equal(report.candidates.length,0);assert.equal(report.unmatched[0].reason,'invalid_legacy_tuple');assert.throws(()=>m.reconcileWarehouseLotReferences({format:'wrong'}),/SOURCE_INVALID/);}finally{db.close();}
});
test('established placeholder Lot text stays unknown and never becomes an exact-match candidate',async()=>{const m=await load();for(const placeholder of ['—','-','بدون','نامشخص','   ']){const db=fixture();try{db.prepare("UPDATE inventory_items SET lot_number=? WHERE id='I'").run(placeholder);db.prepare("UPDATE inventory_movements SET lot_number=? WHERE item_id='I'").run(placeholder);let report=m.reconcileWarehouseLotReferences(m.readLotTraceSnapshot(db));assert.equal(report.summary.knownLotReferences,0);assert.equal(report.summary.unknownLotReferences,4);db.exec("UPDATE inventory_movements SET item_id='' WHERE id='IN'");const before=entireDb(db);report=m.reconcileWarehouseLotReferences(m.readLotTraceSnapshot(db));assert.equal(report.candidates.length,0);assert.equal(report.unmatched[0].reason,'unknown_lot');assert.equal(entireDb(db),before);}finally{db.close();}}});
test('CLI reads an absolute source read-only, writes only requested private manifest, and rejects all apply attempts',async()=>{
 await load();const db=fixture(),dir=mkdtempSync(path.join(tmpdir(),'bpa-lot-readonly-')),dbPath=path.join(dir,'source.sqlite'),manifest=path.join(dir,'mapping.json'),cli=fileURLToPath(new URL('scripts/reconcile-warehouse-lots.mjs',root));db.exec(`VACUUM INTO '${dbPath.replaceAll("'","''")}'`);db.close();const before=readFileSync(dbPath);
 let run=spawnSync(process.execPath,[cli,'--db',dbPath,'--plan-out',manifest],{encoding:'utf8'});assert.equal(run.status,0,run.stderr);const report=JSON.parse(readFileSync(manifest,'utf8'));assert.equal(report.references.length,4);assert.equal(JSON.parse(run.stdout).disposition,'no-op-existing-references');assert.deepEqual(readFileSync(dbPath),before);
 for(const args of [['--apply'],['--apply','--disposable-copy'],['--actor-id','actor']]){run=spawnSync(process.execPath,[cli,'--db',dbPath,...args],{encoding:'utf8'});assert.notEqual(run.status,0);assert.deepEqual(readFileSync(dbPath),before);}
 run=spawnSync(process.execPath,[cli,'--db','relative.sqlite'],{encoding:'utf8'});assert.notEqual(run.status,0);assert.match(run.stderr,/ABSOLUTE_DB_PATH_REQUIRED/);assert.deepEqual(readFileSync(dbPath),before);
 run=spawnSync(process.execPath,[cli,'--db',dbPath,'--plan-out',dbPath],{encoding:'utf8'});assert.notEqual(run.status,0);assert.deepEqual(readFileSync(dbPath),before);
});
test('CLI rejects source companions and existing hardlink/symlink aliases as manifest output before any file change',async()=>{
 await load();const db=fixture(),dir=mkdtempSync(path.join(tmpdir(),'bpa-lot-collisions-')),dbPath=path.join(dir,'source.sqlite'),cli=fileURLToPath(new URL('scripts/reconcile-warehouse-lots.mjs',root));db.exec(`VACUUM INTO '${dbPath.replaceAll("'","''")}'`);db.close();const main=readFileSync(dbPath);
 for(const suffix of ['-wal','-shm','-journal']){const output=dbPath+suffix;assert.equal(existsSync(output),false);const run=spawnSync(process.execPath,[cli,'--db',dbPath,'--plan-out',output],{encoding:'utf8'});assert.notEqual(run.status,0,run.stdout);assert.match(run.stderr,/SOURCE|COMPANION/);assert.equal(existsSync(output),false);assert.deepEqual(readFileSync(dbPath),main);}
 const hardlink=path.join(dir,'alias.sqlite');linkSync(dbPath,hardlink);let run=spawnSync(process.execPath,[cli,'--db',dbPath,'--plan-out',hardlink],{encoding:'utf8'});assert.notEqual(run.status,0);assert.deepEqual(readFileSync(dbPath),main);assert.deepEqual(readFileSync(hardlink),main);
 const directoryAlias=path.join(dir,'directory-alias');try{symlinkSync(dir,directoryAlias,process.platform==='win32'?'junction':'dir');}catch(error){if(!['EPERM','EACCES'].includes(error.code))throw error;}if(existsSync(directoryAlias)){run=spawnSync(process.execPath,[cli,'--db',dbPath,'--plan-out',path.join(directoryAlias,'source.sqlite-wal')],{encoding:'utf8'});assert.notEqual(run.status,0);assert.match(run.stderr,/SOURCE|COMPANION/);assert.equal(existsSync(dbPath+'-wal'),false);}
 if(process.platform==='win32'){run=spawnSync(process.execPath,[cli,'--db',dbPath,'--plan-out',dbPath.toUpperCase()],{encoding:'utf8'});assert.notEqual(run.status,0);assert.match(run.stderr,/SOURCE|COMPANION/);}
 const symlink=path.join(dir,'alias-link.sqlite');try{symlinkSync(dbPath,symlink);}catch(error){if(!['EPERM','EACCES'].includes(error.code))throw error;}if(existsSync(symlink)){run=spawnSync(process.execPath,[cli,'--db',dbPath,'--plan-out',symlink],{encoding:'utf8'});assert.notEqual(run.status,0);assert.deepEqual(readFileSync(symlink),main);}
 const existing=path.join(dir,'existing-manifest.json');writeFileSync(existing,'preserve');run=spawnSync(process.execPath,[cli,'--db',dbPath,'--plan-out',existing],{encoding:'utf8'});assert.notEqual(run.status,0);assert.equal(readFileSync(existing,'utf8'),'preserve');assert.deepEqual(readFileSync(dbPath),main);
 for(const suffix of ['-wal','-shm','-journal']){writeFileSync(dbPath+suffix,'preserve companion');run=spawnSync(process.execPath,[cli,'--db',dbPath,'--plan-out',dbPath+suffix],{encoding:'utf8'});assert.notEqual(run.status,0);assert.match(run.stderr,/SOURCE|COMPANION/);assert.equal(readFileSync(dbPath+suffix,'utf8'),'preserve companion');assert.deepEqual(readFileSync(dbPath),main);}
});
