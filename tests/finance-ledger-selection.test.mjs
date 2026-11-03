import test from 'node:test';
import assert from 'node:assert/strict';
import * as ledger from '../app/lib/finance-ledger-window.mjs';

test('FIN04 shared selection filters account, Persian text, category and inclusive dates before deterministic pagination',()=>{
 assert.equal(typeof ledger.financeLedgerSelection,'function');
 const base={accountId:'A',transactionDate:'1405/07/02',createdAt:'2026-10-01 01:00:00',category:'هدف',description:'پرداخت علي ۱۲',debit:0,credit:100,runningBalance:900};
 const rows=[{...base,id:'2'},{...base,id:'1'},{...base,id:'3',createdAt:'2026-10-01 02:00:00'},
  {...base,id:'4',transactionDate:'1405/07/03'}, {...base,id:'old',transactionDate:'1405/07/01'},
  {...base,id:'other-account',accountId:'B'}, {...base,id:'other-category',category:'دیگر'},
  {...base,id:'other-text',description:'نامرتبط'}, {...base,id:'cancelled',status:'cancelled'}];
 const before=JSON.stringify(rows);
 const selected=ledger.financeLedgerSelection(rows,{accountId:'A',search:'علی 12',category:'هدف',from:'1405/07/02',to:'1405/07/03'});
 assert.deepEqual(selected.map(row=>row.id),['4','3','2','1']);
 assert.ok(selected.every(row=>row.runningBalance===900));assert.equal(JSON.stringify(rows),before);
 assert.deepEqual(ledger.financeLedgerSelection(rows,{accountId:'C'}),[]);
 assert.throws(()=>ledger.financeLedgerSelection(rows,{accountId:'A',from:'1405/07/02'}));
});

test('FIN04 row selection keeps legacy unknown balances visible and date-only filters exclude cancelled history',()=>{
 const rows=[{id:'visible',accountId:'A',transactionDate:'1405/07/02',runningBalance:null},
  {id:'cancelled',accountId:'A',transactionDate:'1405/07/02',cancelledAt:'2026-10-03'},
  {id:'outside',accountId:'A',transactionDate:'1405/07/01'}];
 assert.deepEqual(ledger.financeLedgerSelection(rows,{accountId:'A',from:'1405/07/02',to:'1405/07/02'}).map(row=>row.id),['visible']);
 assert.throws(()=>ledger.financeLedgerSelection(rows,{from:'1405/07/03',to:'1405/07/02'}));
 assert.throws(()=>ledger.financeLedgerSelection(rows,{from:'1405/07/31',to:'1405/07/31'}));
});
