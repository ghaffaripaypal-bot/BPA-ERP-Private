// Prepare a local-only rehearsal database. The supplied snapshot is read-only.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {constants,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,statSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';

const approvedSnapshotHash = '0e6bc1a94c2231a5201fe0f5c3938ec26c7a1ee1c713068f464047888a660d91';
const [sourceArg,expectedHash] = process.argv.slice(2);
assert.equal(process.argv.length,4,'Pass only the verified snapshot path and SHA-256');
assert.ok(sourceArg && /^[a-f0-9]{64}$/.test(expectedHash || ''), 'Usage: node scripts/prepare-production-no-reservations-copy.mjs SNAPSHOT SHA256');
assert.equal(expectedHash,approvedSnapshotHash,'Only the verified November 16 rehearsal snapshot is authorized');
assert.ok(path.isAbsolute(sourceArg),'Use an absolute snapshot path');
const source = realpathSync(sourceArg);
const snapshotDir = path.dirname(source);
assert.ok(/^fresh-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]sqlite$/i.test(path.basename(source))
  && /^release-[0-9]+$/.test(path.basename(snapshotDir))
  && path.basename(path.dirname(snapshotDir)) === 'output'
  && statSync(source).isFile(), 'Source must be the verified release snapshot artifact');
assert.equal(path.resolve(sourceArg),source,'Use the canonical artifact path without links');
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
assert.equal(hash(source), expectedHash);
for (const suffix of ['-wal','-journal']) {
  assert.ok(!existsSync(source+suffix) || statSync(source+suffix).size === 0, 'Snapshot must be independently checkpointed');
}

const output = fileURLToPath(new URL('../output/', import.meta.url));
mkdirSync(output, {recursive:true});
const canonicalOutput=realpathSync(output);
assert.equal(canonicalOutput,path.resolve(output),'Use the canonical workspace output directory');
const run = mkdtempSync(path.join(canonicalOutput, 'production-no-reservations-copy-'));
const destination = path.join(run, 'erp.sqlite');
assert.notEqual(source,destination,'Source and destination must differ');
copyFileSync(source,destination,constants.COPYFILE_EXCL);
assert.equal(hash(destination),expectedHash,'Copy must match the verified snapshot before opening SQLite');
assert.equal(realpathSync(destination),destination,'Destination must stay in the new local output directory');
const db = new DatabaseSync(destination);
const activeProduction = "source_type='production_order' AND status='active'";
const eventId = 'COPY-PRODUCTION-RESERVATIONS-RETIREMENT';
try {
  db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
  const before = db.prepare('SELECT * FROM stock_reservations WHERE '+activeProduction+' ORDER BY id').all();
  const protect = () => JSON.stringify({
    independent:db.prepare("SELECT * FROM stock_reservations WHERE source_type<>'production_order' ORDER BY id").all(),
    stock:db.prepare('SELECT * FROM inventory_items ORDER BY id').all(),
    movements:db.prepare('SELECT * FROM inventory_movements ORDER BY id').all(),
    allocations:db.prepare('SELECT * FROM production_stock_allocations ORDER BY reservation_id').all(),
    usage:db.prepare('SELECT * FROM production_reservation_usage ORDER BY id').all(),
  });
  const unchanged = protect();
  const modified = db.prepare("UPDATE stock_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE "+activeProduction).run();
  assert.equal(modified.changes,before.length);
  if(before.length)db.prepare(`INSERT INTO audit_events
    (id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
    VALUES(?,'production','retire_production_reservations','order_supply','',?,?,?,'system-codex','Codex · نسخه آزمایشی')`)
    .run(eventId,'آزادسازی رزرو تولید فقط روی کپی آزمایشی',JSON.stringify(before),
      JSON.stringify({source:expectedHash,count:before.length,status:'cancelled',cloneOnly:true}));
  assert.equal(protect(),unchanged);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM stock_reservations WHERE '+activeProduction).get().n,0);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  db.exec('COMMIT');
  const proof={cloneOnly:true,sourceHash:expectedHash,productionReservationsRetired:before.length,independentHoldsPreserved:true,physicalStockAndHistoryPreserved:true,integrity:'ok'};
  assert.equal(hash(source),expectedHash);
  writeFileSync(path.join(run,'proof.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({...proof,database:destination}));
} catch (error) {
  if(db.isTransaction)db.exec('ROLLBACK');
  throw error;
} finally {
  db.close();
}
