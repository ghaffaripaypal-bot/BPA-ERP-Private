import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';

test('trocar dismantling records counts without changing stock or stock ledger', async t => {
 const f=assemblyRuntimeFixture();t.after(()=>f.close());
 f.stock('قطعه آزمون',20);
 const rows=table=>f.sql.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
 const before={items:rows('inventory_items'),movements:rows('inventory_movements'),receipts:rows('assembly_module_receipts')};
 const options=await f.options('تروکار 12');assert.equal(options.status,200);
 assert.ok((await options.json()).routes.some(r=>r.label==='دمونتاژ پیش تولید ماژول 1'));
 const body=await f.payload({productName:'تروکار 12',moduleName:'دمونتاژ پیش تولید ماژول 1',inventoryPolicy:'if_available'});
 delete body.definitionRevisionId;
 const response=await f.post(body);assert.equal(response.status,201,await response.clone().text());
 const created=await response.json();assert.equal(created.record.total_count,10);
 assert.deepEqual({items:rows('inventory_items'),movements:rows('inventory_movements'),receipts:rows('assembly_module_receipts')},before);
 const operational=await f.payload({productName:'تروکار 12',moduleName:'دمونتاژ پیش تولید ماژول 1'});
 delete operational.definitionRevisionId;delete operational.recordMode;
 const saved=await f.post(operational);assert.equal(saved.status,201,await saved.clone().text());
 assert.deepEqual({items:rows('inventory_items'),movements:rows('inventory_movements'),receipts:rows('assembly_module_receipts')},before);
});
