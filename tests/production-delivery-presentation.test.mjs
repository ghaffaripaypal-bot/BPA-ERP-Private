import test from 'node:test';
import assert from 'node:assert/strict';
import {productionDeliveryPresentation} from '../app/lib/production-delivery-presentation.mjs';
import {DANESH_LABEL_HANDOFF_RULE} from '../app/lib/assembly-label-handoff.mjs';
const source={labelHandoff:{rule:DANESH_LABEL_HANDOFF_RULE,source:'owner-approved',sourceModuleId:'M',deferredInputs:[]}};
test('new unlabeled Stapler source displays Danesh custody rather than the legacy final-warehouse shortcut',()=>{
 const result=productionDeliveryPresentation({stapler:true,requiresSource:true,source,warehouseName:'انبار بسته‌بندی دانش'});
 assert.equal(result.route,'دریافت و بسته‌بندی (انبار بسته‌بندی دانش) → انبار محصول نهایی');
 assert.match(result.note,/بدون لیبل/);assert.match(result.note,/دانش/);assert.doesNotMatch(result.route,/QC نهایی/);
});
test('historical unmarked Stapler source keeps its original completed-packing presentation',()=>{
 const result=productionDeliveryPresentation({stapler:true,requiresSource:true,source:{id:'old'},warehouseName:'محصول نهایی'});
 assert.equal(result.route,'QC نهایی → محصول نهایی');assert.match(result.note,/قدیمی/);
});
test('unselected source does not promise a destination before provenance is known',()=>{
 const result=productionDeliveryPresentation({stapler:true,requiresSource:true,source:null,warehouseName:'محصول نهایی'});
 assert.match(result.route,/انتخاب منبع/);assert.doesNotMatch(result.route,/محصول نهایی/);
});
test('non-Stapler unlabeled source uses the same Danesh handoff',()=>{
 const result=productionDeliveryPresentation({stapler:false,requiresSource:true,source,warehouseName:'بسته‌بندی'});
 assert.match(result.route,/بسته‌بندی/);assert.match(result.note,/بدون لیبل/);
});
