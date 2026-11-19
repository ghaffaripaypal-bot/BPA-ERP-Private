import test from 'node:test';
import assert from 'node:assert/strict';
import {managerOverviewLocation,managerOverviewUrl,managerRowMatches} from '../app/lib/manager-overview-navigation.mjs';
import {formatStockQuantity} from '../app/lib/stock-quantity.mjs';

test('overview links retain exact month, product identity and selected count filter across report/home traversal',()=>{
 const state={mode:'obstacles',period:'1405/08',productId:'sample-id-A',filter:'overdue',query:'کار نمونه'};
 const url=managerOverviewUrl(state);
 assert.deepEqual(managerOverviewLocation(url.split('?')[1]),state);
 const home=managerOverviewUrl(state,{home:true});
 assert.equal(new URL(home,'https://fixture.invalid').searchParams.get('view'),'dashboard');
 assert.equal(managerOverviewLocation(home.split('?')[1]).productId,state.productId);
 assert.equal(managerOverviewLocation('overview_period=invalid&overview_filter=other',new Date('2026-11-19T08:00:00Z')).period,'1405/08');
});
test('search matches every query word, Persian digits and common Arabic letter forms without changing source rows',()=>{
 const row={id:'SAMPLE-123',name:'كيك نمونه',orderCodes:['SAMPLE-ORDER']};
 assert.equal(managerRowMatches(row,'کیک ۱۲۳'),true);
 assert.equal(managerRowMatches(row,'کیک ناشناخته'),false);
 assert.equal(managerRowMatches(row,'SAMPLE-ORDER'),true);
});
test('small positive material needs remain visible instead of being formatted as zero',()=>{
 for(const value of [0.01,0.00001,0.0000001]){
  assert.notEqual(formatStockQuantity(value),'۰');
  assert.equal(Number(formatStockQuantity(value).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace('٫','.')),value);
 }
});
