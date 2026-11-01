import test from 'node:test';
import assert from 'node:assert/strict';
import {requiredOutboundStock} from '../app/lib/outbound-stock-quantity.mjs';
import {compareExactQuantity} from '../app/lib/purchase-receipts.mjs';

test('outbound stock must cover the request and the existing rounded document quantity',()=>{
 assert.equal(requiredOutboundStock(2.2504,2.25),2.2504);
 assert.equal(requiredOutboundStock(2.2506,2.251),2.251);
 assert.equal(requiredOutboundStock('2.25',2.25),2.25);
 assert.equal(requiredOutboundStock('2.2499999999999999999',2.25),2.25);
 assert.equal(requiredOutboundStock(String(Number.MAX_SAFE_INTEGER),Number.MAX_SAFE_INTEGER),Number.MAX_SAFE_INTEGER);
});

test('decimal text rounding down is covered by the smallest larger representable SQL bound',()=>{
 for(const text of ['2.2500000000000000001','1.0000000000000000001','0.100000000000000000001']){
  const bound=requiredOutboundStock(text,Number(text));
  assert.ok(bound>Number(text));assert.ok(compareExactQuantity(bound,text)>=0);
  const view=new DataView(new ArrayBuffer(8));view.setFloat64(0,bound);view.setBigUint64(0,view.getBigUint64(0)-1n);
  assert.ok(compareExactQuantity(view.getFloat64(0),text)<0,'previous double must be insufficient');
 }
});

test('form numerals and existing decimal spellings retain the same stock boundary',()=>{
 for(const text of ['۲٫۲۵','٢٫٢٥','+2.250e0','2.25e+0'])assert.equal(requiredOutboundStock(text,2.25),2.25);
 for(const text of ['.25','+.25','0.25'])assert.equal(requiredOutboundStock(text,0.25),0.25);
 assert.equal(requiredOutboundStock('1.',1),1);
 assert.ok(requiredOutboundStock('۲٫۲۵۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۱',2.25)>2.25);
 assert.equal(requiredOutboundStock('۲٬۲۵۰٫۲۵',2250.25),2250.25);
});
