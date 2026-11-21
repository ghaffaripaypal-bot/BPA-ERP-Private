import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ncrReinspectionDisposition} from '../app/lib/ncr-reinspection.mjs';

test('a partial passing reinspection keeps the NCR open for the remaining rejected quantity', () => {
  assert.deepEqual(ncrReinspectionDisposition({overall:'pass', existingRejectedQty:10, receivedQty:3}), {
    status:'awaiting_disposition', rejectedQty:7, closed:false, clearFollowup:true,
  });
  assert.deepEqual(ncrReinspectionDisposition({overall:'pass', existingRejectedQty:3, receivedQty:3}), {
    status:'closed_released', rejectedQty:0, closed:true, clearFollowup:false,
  });
  assert.equal(ncrReinspectionDisposition({overall:'fail', existingRejectedQty:10, receivedQty:3}).status, 'reopened');
});

test('qc reinspection close uses remaining rejected quantity instead of always closing', () => {
  const source=readFileSync(new URL('../app/api/qc-inspections/route.ts',import.meta.url),'utf8');
  assert.match(source,/ncrReinspectionDisposition/);
  assert.doesNotMatch(source,/overall === "pass" \? "closed_released"/);
});