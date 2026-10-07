import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceMatchesSearch} from '../app/lib/payroll-advance.mjs';
const row={advanceNo:'MS-14050701-X',personnelName:'علی قوام‌زاده',requestDate:'1405/07/01',amount:2345678,installmentCount:2,installmentAmount:1172839,firstDeductionPeriod:'1405/07',notes:'هزینه ناهار',createdByName:'ثبت‌کننده آزمایشی',status:'settled'};
const person={fullName:'علی  قوام زاده جدید',personnelNo:'۱۲۳'};
test('advance search normalizes Persian names, whitespace, word order and current or recorded identity',()=>{
 for(const query of ['قوام زاده','قوامزاده','قوام‌زاده','علي قوام زاده','قوام زاده علی','  علی   قوام زاده  ','عَلِي','جدید','۱۲۳','123','تسویه شده','هزینه‌ناهار'])assert.equal(advanceMatchesSearch(row,person,query),true,query);
 for(const query of ['رستمی','۱۲۴','قوام زاده ناشناس'])assert.equal(advanceMatchesSearch(row,person,query),false,query);
 assert.equal(advanceMatchesSearch(row,undefined,'قوام زاده'),true);assert.equal(advanceMatchesSearch(row,undefined,'جدید'),false);
});
test('advance search handles numeric/date formats and matches every requested term within the same row',()=>{
 for(const query of ['۲٬۳۴۵٬۶۷۸','2,345,678','٢٣٤٥٦٧٨','1405/7/1','۱۴۰۵-۰۷-۰۱','1405/07','MS 14050701 X','قوام زاده 2345678','۱۱۷۲۸۳۹','', '   '])assert.equal(advanceMatchesSearch(row,person,query),true,query);
 assert.equal(advanceMatchesSearch(row,person,'1405/07/02'),false);assert.equal(advanceMatchesSearch({...row,amount:400},person,'قوام زاده 2345678'),false);
 const rows=[row,{...row,personnelName:'نفر دیگر',amount:400}];assert.equal(rows.filter(r=>advanceMatchesSearch(r,undefined,'قوام زاده 400')).length,0);
});
