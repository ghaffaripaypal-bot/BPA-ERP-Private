import test from 'node:test';
import assert from 'node:assert/strict';
import {jalaliMonthDays} from '../app/lib/production-period.mjs';

test('payroll calendar uses the Persian calendar for leap and ordinary Esfand and all normal month lengths',()=>{
 for(const [period,days] of [['1403/12',30],['1404/12',29],['1399/12',30],['1400/12',29],['1405/01',31],['1405/06',31],['1405/07',30],['1405/11',30],['۱۴۰۳/۱۲',30]])assert.equal(jalaliMonthDays(period),days,period);
 for(const period of ['',null,'invalid','1299/12','1500/01','1403/00','1403/13','1403/1','1403/12/30'])assert.equal(jalaliMonthDays(period),null,String(period));
});
