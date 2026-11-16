import test from 'node:test';
import assert from 'node:assert/strict';
import { createWarehouseDiagnosticReporter, warehouseGuardReason, warehouseGuardSql } from '../app/lib/warehouse-diagnostics.mjs';

test('only known server outcomes get an opaque trace, a fixed label, and no response or event data changes',async()=>{
 const events=[];
 const report=createWarehouseDiagnosticReporter({emit:line=>events.push(JSON.parse(line))});
 const body={error:'some text',code:'original',sensitive:'order-SENSITIVE 78'};
 const result=report(Response.json(body,{status:409,headers:{'Idempotency-Status':'rejected'}}),'warehouse:out','stock-balance');
 const trace=result.headers.get('X-BPA-Diagnostic-Id');
 assert.match(trace,/^[0-9a-f-]{36}$/);
 assert.deepEqual(events,[{event:'WAREHOUSE_ACTION_REJECTED',trace,route:'warehouse',phase:'out',reason:'stock-balance',status:409}]);
 assert.deepEqual(await result.json(),body);
 assert.equal(result.status,409);
 assert.equal(result.headers.get('Idempotency-Status'),'rejected');
 for(const [status,reason] of [[200,'stock-balance'],[403,'stock-balance'],[409,'malformed JSON'],[409,'order-SENSITIVE']]){
  assert.equal(report(Response.json({}, {status}),'warehouse:out',reason).headers.has('X-BPA-Diagnostic-Id'),false);
 }
 assert.equal(events.length,1);
 assert.equal(warehouseGuardReason(new Error('malformed JSON')),null);
 assert.match(warehouseGuardSql('stock-balance'),/json_extract/);
});

test('burst limiting omits diagnostics without suppressing response and recovers after a minute',()=>{
 let now=0,seen=0;
 const report=createWarehouseDiagnosticReporter({now:()=>now,emit:()=>seen++});
 const call=()=>report(Response.json({}, {status:409}),'transfer:dispatch','transfer-state');
 for(let n=0;n<30;n++) assert.ok(call().headers.has('X-BPA-Diagnostic-Id'));
 const dropped=call();
 assert.equal(dropped.status,409);
 assert.equal(dropped.headers.has('X-BPA-Diagnostic-Id'),false);
 assert.equal(seen,30);
 now+=60_000;
 assert.ok(call().headers.has('X-BPA-Diagnostic-Id'));
 assert.equal(seen,31);
});

test('failed stdout logging leaves no unbacked trace and preserves the original reply',async()=>{
 const response=Response.json({error:'original'},{status:409});
 const report=createWarehouseDiagnosticReporter({emit:()=>{throw Error('sink unavailable');}});
 assert.equal(report(response,'cleanroom:deliver','delivery-line-or-stock'),response);
 assert.equal(response.headers.has('X-BPA-Diagnostic-Id'),false);
 assert.deepEqual(await response.json(),{error:'original'});
});
