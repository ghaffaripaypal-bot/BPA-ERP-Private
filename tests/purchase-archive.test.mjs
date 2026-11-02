import test from 'node:test';
import assert from 'node:assert/strict';
import * as lifecycle from '../app/lib/purchase-list-filters.mjs';

test('PUR08 only received, rejected and cancelled are terminal; purchased and partial stay open',()=>{
 assert.deepEqual(lifecycle.PURCHASE_TERMINAL_STATUSES,['received','rejected','cancelled']);
 for(const status of ['pending','under_review','approved','purchasing','awaiting_confirmation','purchased','partially_received','received','rejected','cancelled']){
  assert.equal(lifecycle.isPurchaseTerminal(status),['received','rejected','cancelled'].includes(status),status);
 }
 assert.equal(lifecycle.isPurchaseTerminal('unknown'),false);
});

test('PUR08 open/archive partition is disjoint and preserves historical values',()=>{
 const rows=['purchased','partially_received','received','rejected','cancelled'].map((status,i)=>({id:String(i),status,receivedAt:status==='purchased'?'old unverified date':''}));
 const before=JSON.stringify(rows),open=rows.filter(row=>!lifecycle.isPurchaseTerminal(row.status)),archive=rows.filter(row=>lifecycle.isPurchaseTerminal(row.status));
 assert.deepEqual(open.map(row=>row.status),['purchased','partially_received']);
 assert.deepEqual(archive.map(row=>row.status),['received','rejected','cancelled']);
 for(const status of lifecycle.PURCHASE_TERMINAL_STATUSES)assert.equal(archive.filter(row=>lifecycle.matchesPurchaseList(row,{status})).length,1);
 assert.equal(JSON.stringify(rows),before);
});
