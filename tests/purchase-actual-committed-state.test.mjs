import test from'node:test';import assert from'node:assert/strict';import {committedPurchase,purchaseSnapshotCaughtUp} from'../app/lib/purchase-committed-state.mjs';
const row={id:'P',status:'purchasing',items:'[]'};
test('manual waiting commits locally without requiring a manager approval response',()=>{assert.equal(committedPurchase(row,'await-confirmation',{purchaseRequest:{id:'P',status:'awaiting_confirmation'}}).status,'awaiting_confirmation')});
test('polling never restores an older waiting or purchasing state during a manual roundtrip',()=>{assert.equal(purchaseSnapshotCaughtUp({...row,status:'awaiting_confirmation'},row),false);assert.equal(purchaseSnapshotCaughtUp(row,{...row,status:'awaiting_confirmation'}),false);assert.equal(purchaseSnapshotCaughtUp({...row,status:'purchased'},{...row,status:'awaiting_confirmation'}),true)});
test('same-status old list cannot discard the confirmed actual quantity metadata',()=>{const confirmed={...row,status:'purchased',items:JSON.stringify([{lineId:'L',quantity:10,actualPurchaseVersion:1,purchasedQuantity:6}])};assert.equal(purchaseSnapshotCaughtUp({...confirmed,items:JSON.stringify([{lineId:'L',quantity:10}])},confirmed),false);assert.equal(purchaseSnapshotCaughtUp({...confirmed},confirmed),true)});

test('a stale purchase list cannot undo a saved receipt note, while a later revision can replace it',()=>{
 const snapshot = revision => ({...row,status:'received',receiptState:{receipts:[
  {id:'R1',discrepancies:[{lineId:'L',note:revision?{revision}:null}]},
  {id:'R2',discrepancies:[{lineId:'L',note:{revision:1}}]},
 ]}});
 assert.equal(purchaseSnapshotCaughtUp(snapshot(0),snapshot(1)),false);
 assert.equal(purchaseSnapshotCaughtUp(snapshot(1),snapshot(1)),true);
 assert.equal(purchaseSnapshotCaughtUp(snapshot(2),snapshot(1)),true);
});
