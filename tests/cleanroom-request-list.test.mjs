import test from 'node:test';
import assert from 'node:assert/strict';
import {selectCleanroomRequests as select} from '../app/lib/cleanroom-request-list.mjs';
const request=(id,status,createdAt,neededDate,extra={})=>({id,requestNo:'CR-'+id,status,createdAt,neededDate,lines:[],...extra});

test('default list retains completed and cancelled requests in deterministic newest-registration order',()=>{
 const rows=[request('a','requested','2026-10-01 01:00:00','1405/07/09'),request('c','cancelled','2026-10-03 01:00:00','1405/07/07'),request('b','delivered','2026-10-03 01:00:00','1405/07/08')];
 assert.deepEqual(select(rows).map(row=>row.id),['c','b','a']);assert.deepEqual(rows.map(row=>row.id),['a','c','b']);
});

test('status and exact ID, order, item-code and Persian-digit search apply to all rows before display limit',()=>{
 const rows=Array.from({length:251},(_,i)=>request('r'+String(i).padStart(3,'0'),i===0?'partially_delivered':'delivered','2026-10-01 01:00:00','1405/07/09',{orderCode:i===0?'PO-123':'',lines:[{itemName:'قطعه',itemCode:i===0?'PART-42':''}]}));
 for(const search of ['r000','PO-۱۲۳','PART-٤٢'])assert.equal(select(rows,{status:'open',search}).slice(0,20)[0]?.id,'r000');
 assert.equal(select(rows,{status:'closed'}).length,250);assert.equal(select(rows).length,251);
});

test('need-date order normalizes Persian Arabic and Latin digits and both calendars with unknown dates last',()=>{
 const rows=[request('later','requested','2026-10-01','۱۴۰۵/۷/۱۲'),request('earlier','requested','2026-10-01','١٤٠٥/٧/٢'),request('latest','requested','2026-10-01','2026-10-19'),request('unknown','requested','2026-10-01','')];
 assert.deepEqual(select(rows,{sort:'needed-asc'}).map(row=>row.id),['earlier','later','latest','unknown']);
 assert.deepEqual(select(rows,{sort:'needed-desc'}).map(row=>row.id),['latest','later','earlier','unknown']);
});

test('delivery draft survives search/status/focus filters, and order remains stable',()=>{
 const rows=[request('old','delivered','2026-10-01','1405/07/09',{lines:[{id:'line-old'}]}),request('new','requested','2026-10-02','1405/07/10')];
 assert.deepEqual(select(rows,{search:'unmatched',status:'open',focusId:'new',pinnedIds:['old']}).map(row=>row.id),['new','old']);
 assert.deepEqual(select(rows,{sort:'created-asc'}).map(row=>row.id),['old','new']);
});

test('missing registration dates remain unknown instead of sorting as a manufactured zero',()=>{
 const rows=[request('unknown','requested','',''),request('known','requested','2026-10-01 01:00:00','')];
 for(const sort of ['created-asc','created-desc'])assert.deepEqual(select(rows,{sort}).map(row=>row.id),['known','unknown']);
});
