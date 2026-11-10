import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {planTehranCounterpartyCleanup,applyTehranCounterpartyCleanup} from '../app/lib/tehran-counterparty-cleanup.mjs';

function setup(){const db=new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE finance_counterparties(id TEXT PRIMARY KEY,canonical_id TEXT REFERENCES finance_counterparties(id) ON DELETE RESTRICT,name TEXT);
 CREATE TABLE finance_transactions(id TEXT PRIMARY KEY,entry_source TEXT,counterparty_id TEXT REFERENCES finance_counterparties(id) ON DELETE RESTRICT,counterparty TEXT,credit INTEGER,created_at TEXT);
 CREATE TABLE finance_transaction_cancellations(transaction_id TEXT PRIMARY KEY);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);
 INSERT INTO finance_counterparties VALUES('TEH','TEH','tehran'),('FREE','FREE','unused'),('SHARED','SHARED','shared'),('ALIAS','SHARED','alias'),('CANCEL','CANCEL','cancelled');
 INSERT INTO finance_transactions VALUES('T1','tehran','TEH','old name',100,'first'),('T2','tehran','TEH','another name',200,'second'),('T3','tehran','SHARED','shared',300,'third'),('BANK','account','SHARED','bank',50,'fourth'),('T4','tehran','CANCEL','cancel',40,'fifth');
 INSERT INTO finance_transaction_cancellations VALUES('T4');`);return db;}
const snapshot=db=>({transactions:db.prepare('SELECT * FROM finance_transactions').all(),counterparties:db.prepare('SELECT * FROM finance_counterparties').all(),cancellations:db.prepare('SELECT * FROM finance_transaction_cancellations').all()});
const actor={id:'TEST',name:'TEST',reason:'owner request'};

for (const includeUnused of [false,true]) test('delete only safe Tehran references and preserve payment fields; includeUnused='+includeUnused,()=>{
 const db=setup(),before=snapshot(db),plan=planTehranCounterpartyCleanup({...before,includeUnused});
 assert.deepEqual(plan.referenceIds,includeUnused?['FREE','TEH']:['TEH']);assert.deepEqual(plan.transactionIds,['T1','T2']);assert.equal(plan.blockedLinked,2);
 const result=applyTehranCounterpartyCleanup(db,plan,actor);assert.equal(result.referencesDeleted,includeUnused?2:1);assert.equal(result.paymentsDetached,2);
 const after=snapshot(db);assert.deepEqual(after.transactions.map(r=>({...r,counterparty_id:before.transactions.find(x=>x.id===r.id).counterparty_id})),before.transactions.map(r=>({...r})));
 assert.equal(db.prepare('SELECT counterparty_id FROM finance_transactions WHERE id=?').get('T1').counterparty_id,null);
 assert.equal(db.prepare('SELECT counterparty_id FROM finance_transactions WHERE id=?').get('T3').counterparty_id,'SHARED');
 assert.ok(db.prepare('SELECT id FROM finance_counterparties WHERE id=?').get('CANCEL'));
 assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,2+result.referencesDeleted);assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);db.close();
});
test('snapshot change and audit failure abort every mutation',()=>{
 const db=setup(),plan=planTehranCounterpartyCleanup({...snapshot(db),includeUnused:true});db.prepare("UPDATE finance_transactions SET credit=101 WHERE id='T1'").run();
 assert.throws(()=>applyTehranCounterpartyCleanup(db,plan,actor),/SNAPSHOT_CHANGED/);assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,0);
 const next=planTehranCounterpartyCleanup({...snapshot(db),includeUnused:true});db.exec("CREATE TRIGGER deny_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'no audit'); END");
 assert.throws(()=>applyTehranCounterpartyCleanup(db,next,actor));assert.equal(db.prepare("SELECT counterparty_id FROM finance_transactions WHERE id='T1'").get().counterparty_id,'TEH');assert.ok(db.prepare("SELECT id FROM finance_counterparties WHERE id='TEH'").get());db.close();
});
test('a trigger changing payment text fails preservation and rolls back audit and deletions',()=>{
 const db=setup(),plan=planTehranCounterpartyCleanup({...snapshot(db),includeUnused:true});
 db.exec("CREATE TRIGGER unexpected_change AFTER UPDATE OF counterparty_id ON finance_transactions BEGIN UPDATE finance_transactions SET counterparty='unexpected' WHERE id=NEW.id; END");
 assert.throws(()=>applyTehranCounterpartyCleanup(db,plan,actor),/PRESERVATION_FAILED/);
 assert.equal(db.prepare("SELECT counterparty FROM finance_transactions WHERE id='T1'").get().counterparty,'old name');assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,0);assert.ok(db.prepare("SELECT id FROM finance_counterparties WHERE id='TEH'").get());db.close();
});
