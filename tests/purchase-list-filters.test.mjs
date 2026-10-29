import test from 'node:test';import assert from 'node:assert/strict';import * as filters from '../app/lib/purchase-list-filters.mjs';
test('delay filter uses verified server state and keeps unknown distinct from on time',()=>{
 assert.equal(filters.matchesPurchaseList({status:'purchased',delay:{known:true,overdue:false}},{delay:'overdue'}),false);
 assert.equal(filters.matchesPurchaseList({status:'purchased'},{delay:'overdue'}),false);
 assert.equal(filters.matchesPurchaseList({status:'purchased'},{delay:'unknown'}),true);
 assert.equal(filters.matchesPurchaseList({status:'purchased',delay:{known:true,overdue:true}},{delay:'overdue'}),true);
});
test('purchase filters combine identity, Persian text, status and inclusive dates',()=>{
 assert.equal(typeof filters.matchesPurchaseList,'function');
 const row={status:'pending',requestedByUserId:'A',requestedByName:'فاطمه رستمی',subject:'پین استیل',createdAt:'2026-10-02T09:00:00Z'};
 assert.equal(filters.matchesPurchaseList(row,{query:'پين',person:'A',status:'pending',from:'۱۴۰۵/۰۷/۱۰',to:'1405/07/10'}),true);
 for(const patch of [{person:'B'},{status:'approved'},{from:'1405/07/11'},{to:'1405/07/09'},{from:'1405/08/01',to:'1405/07/01'}])assert.equal(filters.matchesPurchaseList(row,{...patch}),false);
 assert.equal(filters.matchesPurchaseList({...row,requestedByUserId:''},{person:'name:فاطمه رستمی'}),true);
});
