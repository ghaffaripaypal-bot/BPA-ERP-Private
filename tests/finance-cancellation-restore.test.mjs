import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {prepareBackupRestore} from '../app/lib/backup-restore-plan.mjs';
function fixture(){const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE finance_transactions(id TEXT PRIMARY KEY,credit REAL);CREATE TABLE finance_transaction_cancellations(transaction_id TEXT PRIMARY KEY,reason TEXT);CREATE TABLE unrelated(id TEXT);INSERT INTO finance_transactions VALUES('T',10);INSERT INTO finance_transaction_cancellations VALUES('T','old');INSERT INTO unrelated VALUES('before')");const d1={prepare(sql){let args=[];return{bind(...a){args=a;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return{results:db.prepare(sql).all(...args)};},run(){return db.prepare(sql).all(...args);},sql};}};return {db,d1};}
const snapshot=data=>({system:'BPA ERP',format:'bpa-backup-v1',tables:Object.keys(data),data});
test('legacy finance snapshot clears sidecar atomically while preserving restored original',async()=>{
 const {db,d1}=fixture(),allowed=['finance_transactions','finance_transaction_cancellations'];
 const current=snapshot(Object.fromEntries(allowed.map(n=>[n,db.prepare('SELECT * FROM '+n).all()]))),target=snapshot({finance_transactions:[{id:'T',credit:20}]});
 const plan=await prepareBackupRestore(d1,target,current,allowed);db.exec('BEGIN');for(const statement of plan.statements)statement.run();db.exec('COMMIT');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transaction_cancellations').get().n,0);assert.equal(db.prepare('SELECT credit FROM finance_transactions').get().credit,20);
});
test('unrelated partial restore keeps cancellation; sidecar-only restore is refused',async()=>{
 const {db,d1}=fixture();const plan=await prepareBackupRestore(d1,snapshot({unrelated:[{id:'after'}]}),snapshot({unrelated:[{id:'before'}]}),['unrelated']);db.exec('BEGIN');for(const s of plan.statements)s.run();db.exec('COMMIT');assert.equal(db.prepare('SELECT reason FROM finance_transaction_cancellations').get().reason,'old');
 await assert.rejects(()=>prepareBackupRestore(d1,snapshot({finance_transaction_cancellations:[]}),snapshot({finance_transaction_cancellations:[{transaction_id:'T',reason:'old'}]}),['finance_transaction_cancellations']),/گردش/);
});
test('same-snapshot finance restore retains cancellation and rejects orphan history before mutation',async()=>{
 const {db,d1}=fixture(),allowed=['finance_transactions','finance_transaction_cancellations'];
 const current=snapshot(Object.fromEntries(allowed.map(n=>[n,db.prepare('SELECT * FROM '+n).all()]))),target=structuredClone(current);target.data.finance_transactions[0].credit=20;
 const plan=await prepareBackupRestore(d1,target,current,allowed);db.exec('BEGIN');for(const s of plan.statements)s.run();db.exec('COMMIT');assert.equal(db.prepare('SELECT reason FROM finance_transaction_cancellations').get().reason,'old');
 const orphan=structuredClone(target);orphan.data.finance_transaction_cancellations[0].transaction_id='MISSING';await assert.rejects(()=>prepareBackupRestore(d1,orphan,target,allowed),/همین پشتیبان/);
 await assert.rejects(()=>prepareBackupRestore(d1,snapshot({finance_transactions:[]}),snapshot({finance_transactions:target.data.finance_transactions}),['finance_transactions']),/ابطال/);
});
