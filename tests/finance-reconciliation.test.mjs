import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileFinanceRows,normalizeFinanceDate} from '../app/lib/finance-reconciliation.mjs';

test('reconciliation never matches canceled history against a bank statement',()=>{
 const result=reconcileFinanceRows([{date:'1405/07/01',amount:-10}],[{transactionDate:'1405/07/01',debit:0,credit:10,status:'cancelled'}]);assert.equal(result.systemCount,0);assert.equal(result.systemTotal,0);assert.equal(result.unmatchedBank.length,1);
});
test('finance matches dates and signed amounts, regardless of descriptions, once per row',()=>{
 const bank=[{date:'۱۴۰۵/۶/۲',amount:-100,description:'بانک'},{date:'1405-06-02',amount:-100}];
 const rows=[{id:'1',transactionDate:'1405/06/02',debit:0,credit:100,description:'متفاوت'},{id:'2',transactionDate:'1405/06/02',debit:100,credit:0},{id:'3',transactionDate:'1405/05/01',debit:0,credit:100}];
 const result=reconcileFinanceRows(bank,rows);
 assert.equal(result.systemCount,2);assert.equal(result.unmatchedBank.length,1);assert.equal(result.unmatchedSystem[0].id,'2');
});
test('finance exact amount and date normalization',()=>{
 assert.equal(normalizeFinanceDate('١٤٠٥/٦/٢ 12:30'),'1405/06/02');
 assert.throws(()=>normalizeFinanceDate('invalid'));
 assert.throws(()=>reconcileFinanceRows([],[]));
 assert.equal(reconcileFinanceRows([{date:'1405/06/02',amount:100}], [{transactionDate:'1405/06/02',debit:100.5,credit:0}]).unmatchedBank.length,1);
});
