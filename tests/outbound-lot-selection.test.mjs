import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveOutboundLot} from '../app/lib/outbound-lot-selection.mjs';
const a={id:'a',warehouseId:'own',catalogItemId:'cat',unit:'عدد',lotNumber:'LOT-A',currentQty:10};
const b={...a,id:'b',lotNumber:'LOT-B'};
test('typed lot resolves exact existing stock row without renaming',()=>{const selected=resolveOutboundLot([a,b],a,'LOT-B');assert.equal(selected,b);assert.equal(a.lotNumber,'LOT-A');assert.equal(resolveOutboundLot([a],a,'LOT-A'),a);});
test('missing, depleted, other warehouse, other catalog and ambiguous stock are rejected',()=>{for(const items of [[],[{...b,currentQty:0}],[{...b,warehouseId:'other'}],[{...b,catalogItemId:'other'}],[b,{...b,id:'duplicate'}]])assert.throws(()=>resolveOutboundLot(items,a,'LOT-B'));});
test('unlinked stock cannot resolve by name alone and LOT case and literal digits remain identities',()=>{assert.throws(()=>resolveOutboundLot([{...b,catalogItemId:''}],{...a,catalogItemId:''},'LOT-B'));assert.throws(()=>resolveOutboundLot([a],a,'lot-a'));assert.throws(()=>resolveOutboundLot([{...a,lotNumber:'LOT-۱'}],a,'LOT-1'));});
test('an explicit row selection disambiguates duplicate lots without changing identity',()=>{assert.equal(resolveOutboundLot([b,{...b,id:'duplicate'}],b,'LOT-B'),b);});
