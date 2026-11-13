import test from 'node:test';
import assert from 'node:assert/strict';
import * as presentation from '../app/lib/purchase-shortage-presentation.mjs';
import {summarizeSupply} from '../app/lib/production-supply-summary.mjs';

test('PUR06 count suggestions round up once after aggregation, exact shortage and non-count quantities stay intact',()=>{
 for(const unit of ['عدد','کارتن','بسته','ست'])assert.equal(presentation.purchaseShortageOrderQuantity(20.833333,unit),21);
 for(const unit of ['گرم','کیلوگرم','لیتر','میلیلیتر','رول',''])assert.equal(presentation.purchaseShortageOrderQuantity(20.833333,unit),20.833333);
 const orders=[.4,.3].map((shortage,index)=>({id:String(index),orderCode:String(index),lines:[{catalogItemId:'C',unit:'عدد',shortage,purchaseEligible:true,purchaseUncoveredQuantity:shortage}]}));
 const [row]=summarizeSupply(orders);
 assert.equal(row.shortage,.7);assert.equal(row.expectedShortage,.7);assert.equal(row.purchaseUncoveredQuantity,1);
 assert.deepEqual(row.orderCoverage.map(r=>r.remainingQuantity),[1,1]);
});


test('PUR-04-AC03 option A (owner 13 Nov 2026): countable 12.3 pre-fills 13, measured 12.3 stays exact',()=>{
 for(const unit of ['عدد','کارتن','بسته','ست']){
  assert.equal(presentation.isPurchaseCountUnit(unit),true);
  assert.equal(presentation.purchaseShortageOrderQuantity(12.3,unit),13);
  assert.equal(presentation.purchaseShortageOrderQuantity(12,unit),12);
  const [row]=summarizeSupply([{id:'1',orderCode:'1',lines:[{catalogItemId:'C',unit,shortage:12.3,purchaseEligible:true,purchaseUncoveredQuantity:12.3}]}]);
  assert.equal(row.shortage,12.3);assert.equal(row.purchaseUncoveredQuantity,13);
 }
 for(const unit of ['کیلوگرم','گرم','لیتر','میلیلیتر','میلی‌لیتر']){
  assert.equal(presentation.isPurchaseCountUnit(unit),false);
  assert.equal(presentation.purchaseShortageOrderQuantity(12.3,unit),12.3);
  const [row]=summarizeSupply([{id:'1',orderCode:'1',lines:[{catalogItemId:'C',unit,shortage:12.3,purchaseEligible:true,purchaseUncoveredQuantity:12.3}]}]);
  assert.equal(row.shortage,12.3);assert.equal(row.purchaseUncoveredQuantity,12.3);
 }
});


test('PUR06 weight/volume display has three decimals and never hides a tiny positive quantity as zero',()=>{
 assert.equal(presentation.purchaseShortageDisplay(20.833333,'کیلوگرم'),'۲۰٫۸۳۳');
 assert.equal(presentation.purchaseShortageDisplay(.000001,'لیتر'),'کمتر از ۰٫۰۰۱');
 assert.equal(presentation.purchaseShortageDisplay(0,'گرم'),'۰');
 assert.equal(presentation.purchaseShortageDisplay(.000001,'رول'),'۰٫۰۰۰۰۰۱');
 assert.equal(presentation.purchaseShortageDisplay(20.833333,'عدد'),'۲۱');
});
