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

test('PUR06 weight/volume display has three decimals and never hides a tiny positive quantity as zero',()=>{
 assert.equal(presentation.purchaseShortageDisplay(20.833333,'کیلوگرم'),'۲۰٫۸۳۳');
 assert.equal(presentation.purchaseShortageDisplay(.000001,'لیتر'),'کمتر از ۰٫۰۰۱');
 assert.equal(presentation.purchaseShortageDisplay(0,'گرم'),'۰');
 assert.equal(presentation.purchaseShortageDisplay(.000001,'رول'),'۰٫۰۰۰۰۰۱');
 assert.equal(presentation.purchaseShortageDisplay(20.833333,'عدد'),'۲۱');
});
