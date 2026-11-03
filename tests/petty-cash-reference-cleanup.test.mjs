import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
const planner=await import('../app/lib/petty-cash-reference-cleanup.mjs').catch(()=>({}));

test('eix cleanup planning is read-only, active-petty-only, deterministic and never bypasses cancelled guards',()=>{
 assert.equal(typeof planner.planPettyCashReferenceCleanup,'function');
 const snapshot={accounts:[{id:'A',account_type:'petty_cash',is_active:0},{id:'B',account_type:'bank'}],transactions:[
  {id:'active',account_id:'A',entry_source:'account',counterparty:'نام قبلی',counterparty_id:'P',reference_no:'DOC',debit:0,credit:100,transaction_type:'payment'},
  {id:'cancelled',account_id:'A',entry_source:'account',counterparty_id:'P',debit:200,credit:0,transaction_type:'receipt'},
  {id:'unlinked',account_id:'A',entry_source:'account',counterparty_id:null,debit:1,credit:0,transaction_type:'receipt'},
  {id:'bank',account_id:'B',entry_source:'account',counterparty_id:'P'},
  {id:'tehran',account_id:'A',entry_source:'tehran',counterparty_id:'P'}],cancellations:[{transaction_id:'cancelled'}],counterparties:[{id:'P',name:'مرجع'}],triggers:[{name:'immutability',sql:'BEFORE UPDATE ON finance_transactions'}]};
 const original=JSON.stringify(snapshot),plan=planner.planPettyCashReferenceCleanup(snapshot);
 assert.equal(JSON.stringify(snapshot),original);assert.equal(plan.mode,'dry-run');
 assert.deepEqual(plan.counts,{pettyAccounts:1,pettyTransactions:3,receipts:2,payments:1,linkedActive:1,linkedCancelled:1,unlinked:1,linkedReceipts:1,linkedPayments:1,masterRows:1});
 assert.equal(plan.blockedCancelledCount,1);assert.equal(plan.candidates.length,1);
 assert.equal(plan.candidates[0].id,'active');assert.deepEqual(plan.candidates[0].after,{counterparty_id:null});assert.deepEqual(Object.keys(plan.candidates[0].before),['counterparty_id']);
 assert.match(plan.candidates[0].expectedRowFingerprint,/^[a-f0-9]{64}$/);assert.match(plan.fingerprint,/^[a-f0-9]{64}$/);
 const reordered={...snapshot,transactions:[...snapshot.transactions].reverse()};assert.equal(planner.planPettyCashReferenceCleanup(reordered).fingerprint,plan.fingerprint);
 const changed=structuredClone(snapshot);changed.transactions[0].reference_no='OTHER';assert.notEqual(planner.planPettyCashReferenceCleanup(changed).fingerprint,plan.fingerprint);
 changed.transactions[0].counterparty_id=null;assert.equal(planner.planPettyCashReferenceCleanup(changed).candidates.length,0);
});

test('eix cleanup fingerprint keeps exact large integers and blob bytes without numeric rounding',()=>{
 const snapshot={accounts:[{id:'A',account_type:'petty_cash',opening_balance:9007199254740993n}],transactions:[{id:'T',account_id:'A',entry_source:'account',counterparty_id:'P',credit:9007199254740993n,blob:Buffer.from([0,128,255])}],cancellations:[]};
 const plan=planner.planPettyCashReferenceCleanup(snapshot);assert.match(plan.fingerprint,/^[a-f0-9]{64}$/);
 const changed=structuredClone(snapshot);changed.transactions[0].credit=9007199254740992n;
 assert.notEqual(planner.planPettyCashReferenceCleanup(changed).fingerprint,plan.fingerprint);
 changed.transactions[0].credit=9007199254740993n;changed.transactions[0].blob=Buffer.from([0,128,254]);assert.notEqual(planner.planPettyCashReferenceCleanup(changed).fingerprint,plan.fingerprint);
});

test('eix local SQLite CLI defaults to read-only counts and rejects apply with no row loss',()=>{
 const directory=mkdtempSync(join(tmpdir(),'petty-cleanup-')),file=join(directory,'fixture.sqlite');
 let db;
 try{
  db=new DatabaseSync(file);db.exec("CREATE TABLE finance_accounts(id,account_type);CREATE TABLE finance_transactions(id,account_id,entry_source,counterparty_id,transaction_type,amount);CREATE TABLE finance_transaction_cancellations(transaction_id);CREATE TABLE finance_counterparties(id);INSERT INTO finance_accounts VALUES('A','petty_cash');INSERT INTO finance_transactions VALUES('T','A','account','P','receipt',9007199254740993);INSERT INTO finance_counterparties VALUES('P')");
  const snapshot=()=>JSON.stringify(db.prepare('SELECT id,counterparty_id,CAST(amount AS TEXT) AS exact_amount FROM finance_transactions').all());const before=snapshot();
  const run=args=>spawnSync(process.execPath,['scripts/plan-petty-cash-reference-cleanup.mjs',...args],{encoding:'utf8'});
  const result=run([file]);assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).counts.linkedActive,1);
  assert.notEqual(run([file,'--apply']).status,0);assert.equal(snapshot(),before);
 }finally{db?.close();assert.equal(dirname(resolve(directory)),resolve(tmpdir()));assert.ok(basename(directory).startsWith('petty-cleanup-'));rmSync(directory,{recursive:true,force:true});}
});
