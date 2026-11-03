import test from 'node:test';
import assert from 'node:assert/strict';
import {supplyModuleSources,UNKNOWN_SUPPLY_MODULE} from '../app/lib/purchase-shortage-modules.mjs';
import {summarizeSupply} from '../app/lib/production-supply-summary.mjs';

const line=(shortage,lineIds,unit='عدد')=>({catalogItemId:'C',unit,lineIds,shortage,purchaseUncoveredQuantity:shortage,purchaseEligible:true});
test('exact issued revision and line IDs show shared-part module lineage without duplicating purchase quantity',()=>{
 const orders=[{id:'O1',orderCode:'DT1',bomRevisionId:'R1',lines:[line(.4,['L1','L2','L1'])]},
  {id:'O2',orderCode:'DT2',bomRevisionId:'R2',lines:[line(.3,['L1'])]}];
 const source=[{id:'L1',bomRevisionId:'R1',section:'ماژول الف'},{id:'L2',bomRevisionId:'R1',section:'ماژول ب'},
  {id:'L1',bomRevisionId:'R2',section:'ماژول ج'},{id:'L1',bomRevisionId:'ACTIVE',section:'نسخه فعال اشتباه'}];
 const before=JSON.stringify(orders),[row]=summarizeSupply(orders),sources=supplyModuleSources(orders,source).get('C|عدد');
 assert.deepEqual(sources.map(s=>[s.orderId,s.section,s.lineIds]),[['O1','ماژول الف',['L1']],['O1','ماژول ب',['L2']],['O2','ماژول ج',['L1']]]);
 assert.equal(row.shortage,.7);assert.equal(row.expectedShortage,.7);assert.equal(row.purchaseUncoveredQuantity,1);
 assert.equal(JSON.stringify(orders),before);assert.deepEqual([...summarizeSupply(orders)],[row]);
});
test('missing, blank or ambiguous source stays explicitly unknown and units remain separate',()=>{
 const order={id:'O',orderCode:'DT',bomRevisionId:'R',lines:[line(.000001,['blank','absent','duplicate']),line(.1234567,[], 'کیلوگرم')]};
 const source=[{id:'blank',bomRevisionId:'R',section:' '},{id:'absent',bomRevisionId:'OTHER',section:'ماژول حدسی'},
  {id:'duplicate',bomRevisionId:'R',section:'الف'},{id:'duplicate',bomRevisionId:'R',section:'ب'}];
 const sources=supplyModuleSources([order],source);
 assert.equal(sources.get('C|عدد').length,1);assert.equal(sources.get('C|عدد')[0].section,UNKNOWN_SUPPLY_MODULE);
 assert.deepEqual(sources.get('C|عدد')[0].lineIds,['blank','absent','duplicate']);
 assert.equal(sources.get('C|کیلوگرم')[0].section,UNKNOWN_SUPPLY_MODULE);
 assert.equal(summarizeSupply([order]).find(r=>r.unit==='کیلوگرم').purchaseUncoveredQuantity,.1234567);
 assert.equal(supplyModuleSources([order]).get('C|عدد')[0].section,UNKNOWN_SUPPLY_MODULE);
});
