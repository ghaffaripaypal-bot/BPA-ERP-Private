import test from 'node:test';
import assert from 'node:assert/strict';
import {financeLedgerWindow} from '../app/lib/finance-ledger-window.mjs';

test('ledger export period includes its boundary dates and computes opening balance from earlier entries',()=>{
 const account={openingBalance:100};
 const ledger=[
  {transactionDate:'1405/07/01',debit:10,credit:0},
  {transactionDate:'1405/06/30',debit:0,credit:5},
  {transactionDate:'1405/06/01',debit:20,credit:0},
  {transactionDate:'1405/05/31',debit:0,credit:10}
 ];
 const period=financeLedgerWindow(account,ledger,'1405/06/01','1405/06/30');
 assert.deepEqual(period.rows.map(row=>row.transactionDate),['1405/06/01','1405/06/30']);
 assert.equal(period.openingBalance,90);assert.equal(period.closingBalance,105);
 const all=financeLedgerWindow(account,ledger);assert.equal(all.rows.length,4);assert.equal(all.openingBalance,100);assert.equal(all.closingBalance,115);
 const empty=financeLedgerWindow(account,ledger,'1405/04/01','1405/04/30');assert.equal(empty.rows.length,0);assert.equal(empty.openingBalance,100);assert.equal(empty.closingBalance,100);
});

test('ledger export period requires a complete valid ordered Jalali range',()=>{
 for(const [from,to] of [['1405/06/01',''],['','1405/06/30'],['1405/06/30','1405/06/01'],['1405/07/31','1405/07/31'],['1405/12/30','1405/12/30']]){
  assert.throws(()=>financeLedgerWindow({openingBalance:0},[],from,to));
 }
});
