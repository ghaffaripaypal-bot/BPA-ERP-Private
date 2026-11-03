import test from 'node:test';import assert from 'node:assert/strict';
import {planPurchaseLegacyMigration} from '../scripts/lib/purchase-legacy-migration-plan.mjs';
import {purchaseReceiptState} from '../app/lib/purchase-receipts.mjs';
const policy=await import('../scripts/lib/purchase-ac06-decision.mjs').catch(()=>({}));
const cutoff='2026-11-03T11:28:50.919Z';
function snapshot(){return {requests:[{id:'LOCAL-ONLY',request_no:'DRK-2026-794847',status:'purchased',receipt_tracking_version:0,received_at:'',created_at:'2026-10-01 00:00:00',items:'[ {"itemName":"تست 11","unit":"عدد","quantity":0.001,"unknown":{"keep":true}}, {"itemName":"وزن آزمون","unit":"گرم","quantity":0.1234567} ]'}],receipts:[],receiptLines:[],movements:[],catalog:[],sources:[],claims:[],coverage:[],history:[]};}
test('owner AC06 decision prepares only the named legacy count and its effective receivable amount becomes one',()=>{
 assert.equal(typeof policy.preparePurchaseAc06Decision,'function');const source=snapshot(),before=JSON.stringify(source),options=policy.preparePurchaseAc06Decision(source,{cutoff});
 assert.deepEqual(options.roundingApprovals,[{requestId:'LOCAL-ONLY',index:0,from:.001,to:1}]);assert.equal(options.liveApplyAuthorization,'requires_separate_owner_confirmation');
 const plan=planPurchaseLegacyMigration(source,options);assert.equal(plan.changes.length,1);const change=plan.changes[0];assert.equal(change.after.items,source.requests[0].items.replace('0.001','1'));assert.equal(change.after.status,'purchased');
 const receipt=purchaseReceiptState({...source.requests[0],...change.after},[],[]);assert.equal(receipt.lines[0].purchasedQuantity,1);assert.equal(receipt.lines[0].remainingQuantity,1);assert.equal(receipt.lines[0].receivedQuantity,0);assert.equal(receipt.lines[1].purchasedQuantity,.1234567);assert.equal(JSON.stringify(source),before);
});
test('owner AC06 decision fails closed on ambiguous or changed target identity and quantity',()=>{
 assert.equal(typeof policy.preparePurchaseAc06Decision,'function');
 for(const alter of [s=>{s.requests[0].request_no='OTHER'},s=>{s.requests.push({...s.requests[0],id:'SECOND'})},s=>{s.requests[0].items=s.requests[0].items.replace('تست 11','قلم دیگر')},s=>{s.requests[0].items=s.requests[0].items.replace('عدد','رول')},s=>{s.requests[0].items=s.requests[0].items.replace('0.001','0.002')},s=>{s.requests[0].status='received'},s=>{s.requests[0].receipt_tracking_version=1},s=>{s.requests[0].items='not-json'}]){const source=snapshot();alter(source);const before=JSON.stringify(source);assert.throws(()=>policy.preparePurchaseAc06Decision(source,{cutoff}),/AC06_/);assert.equal(JSON.stringify(source),before);}
 const duplicate=snapshot();duplicate.requests[0].items=JSON.stringify(Array(2).fill({itemName:'تست 11',unit:'عدد',quantity:.001}));assert.throws(()=>policy.preparePurchaseAc06Decision(duplicate,{cutoff}),/AC06_/);
});
