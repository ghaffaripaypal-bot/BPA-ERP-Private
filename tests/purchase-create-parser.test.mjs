import test from 'node:test';import assert from 'node:assert/strict';
import * as form from '../app/lib/purchase-form.mjs';
const valid=[['۱۲۰',120],['١٢٠',120],['120',120],['۲٫۵',2.5],['٢٫٥',2.5],['2.5',2.5],['۱٬۲۳۴٫۵۶۷',1234.567],['١٬٢٣٤٫٥٦٧',1234.567],['1,234.567',1234.567],['1 234.567',1234.567],['.125',.125],['2.',2],[' ۱۲۰ ',120]];
test('CREATE text parser uses the actual existing form grammar for Persian, Arabic, Latin decimals and valid grouping',()=>{
 assert.equal(typeof form.purchaseCreateQuantity,'function');
 for(const [raw,number] of valid){assert.equal(form.purchaseCreateQuantity(raw),number);assert.equal(form.purchaseCreateQuantity(raw),form.purchaseQuantity(raw));}
});
test('CREATE text parser rejects scientific strings, malformed grouping, nonpositive values and nonnumeric coercions',()=>{
 assert.equal(typeof form.purchaseCreateQuantity,'function');
 for(const raw of ['1e3','2E+3','1e-3','0x10','abc','',' ','0','-5','1,23','1 2','2.5.0','NaN','Infinity',null,true,false,[],[120],{},0,-5,NaN,Infinity])assert.ok(Number.isNaN(form.purchaseCreateQuantity(raw)),JSON.stringify(raw));
});
test('CREATE numeric input preserves existing finite positive values, including exponent-represented numbers and count policy',()=>{
 assert.equal(typeof form.purchaseCreateQuantity,'function');
 for(const value of [120,2.5,.1234567,1e-19,1e3,999999999999])assert.equal(form.purchaseCreateQuantity(value),value);
 const count=form.purchaseCreateQuantity('۲٫۵');assert.equal(form.purchaseCreateQuantityIssues([{unit:'عدد',quantity:count}])[0].path,'items[0].quantity');
 assert.deepEqual(form.purchaseCreateQuantityIssues([{unit:'کیلوگرم',quantity:count}]),[]);
});
