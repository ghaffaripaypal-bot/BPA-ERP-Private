import test from 'node:test';
import assert from 'node:assert/strict';
import {financeMoney,financeMoneyWords} from '../app/lib/finance-money.mjs';
test('transaction editor normalizes localized digits, leading zeros and valid grouping',()=>{
 for(const v of ['000500000','۵۰۰٬۰۰۰','٥٠٠,٠٠٠'])assert.deepEqual(financeMoney(v),{valid:true,text:'500,000',value:500000});
 for(const v of ['0','','-500','abc','1234567.89','10000000000001','12345678901234567890','1,23'])assert.equal(financeMoney(v).valid,false,v);
 assert.equal(financeMoney('10000000000000').value,10000000000000);
});
test('Persian amount words include exact rial unit up to cap',()=>{
 assert.equal(financeMoneyWords(500000),'پانصد هزار ریال');assert.equal(financeMoneyWords(1234567),'یک میلیون و دویست و سی و چهار هزار و پانصد و شصت و هفت ریال');assert.equal(financeMoneyWords(10000000000000),'ده تریلیون ریال');
});
