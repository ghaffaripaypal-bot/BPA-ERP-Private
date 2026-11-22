import test from 'node:test';
import assert from 'node:assert/strict';
import {payrollImportReceiptDetail,parsePayrollImportReceipt} from '../app/lib/payroll-import-receipt.mjs';

test('payroll import receipt records pending before entries and can mark complete or failed',()=>{
  const pending=payrollImportReceiptDetail({status:'pending',unmatched:['row-1']});
  assert.deepEqual(JSON.parse(pending),{status:'pending',unmatched:['row-1']});
  assert.equal(parsePayrollImportReceipt(payrollImportReceiptDetail({status:'complete',unmatched:[]})).status,'complete');
  assert.equal(parsePayrollImportReceipt(payrollImportReceiptDetail({status:'failed',unmatched:[],error:'chunk'})).status,'failed');
  assert.deepEqual(parsePayrollImportReceipt('["legacy-row"]').unmatched,['legacy-row']);
});
