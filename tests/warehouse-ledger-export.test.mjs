import test from 'node:test';import assert from 'node:assert/strict';
import {warehouseLedgerFixture} from './fixtures/warehouse-ledger98-api.mjs';
import {loadWarehouseLedgerExport} from '../app/lib/warehouse-ledger-export.mjs';
test('ledger export reads every authorized filtered page and refuses a changing stock ledger',async()=>{
 const f=await warehouseLedgerFixture();try{
 let calls=0;const fetchPage=async p=>{calls++;const r=await f.get(p.toString());assert.equal(r.status,200);return r.json();};
 const rows=await loadWarehouseLedgerExport(new URLSearchParams('sort=date&direction=asc'),fetchPage);assert.equal(rows.length,138);assert.equal(new Set(rows.map(r=>r.id)).size,138);assert.equal(calls,2);
 calls=0;await assert.rejects(loadWarehouseLedgerExport(new URLSearchParams(),async p=>{if(++calls===2)f.movement('NEW-DURING-EXPORT');return(await f.get(p.toString())).json();}),/هم‌زمان تغییر/);
 }finally{f.close();}
});
