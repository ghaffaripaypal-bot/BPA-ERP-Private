import test from 'node:test';
import assert from 'node:assert/strict';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';

test('legacy BOM with an explicit quantity unit uses it when the separate unit is empty',()=>{
 const catalog=[{id:'PART',baseUnit:'عدد'}];
 const line={catalogItemId:'PART',quantity:'۲ عدد',unit:''};
 const before=JSON.stringify(line);
 assert.equal(safeBomAmount(line,catalog).valid,true);
 assert.equal(safeBomAmount(line,catalog).amount,2);
 assert.equal(JSON.stringify(line),before,'frozen BOM source must remain unchanged');
});

test('missing unit never invents an inventory conversion or ignores a contradictory explicit unit',()=>{
 const catalog=[{id:'ROLL',baseUnit:'رول'}];
 assert.equal(safeBomAmount({catalogItemId:'ROLL',quantity:'1 عدد',unit:''},catalog).valid,false);
 assert.equal(safeBomAmount({quantity:'1 عدد',unit:'گرم'},[]).valid,false);
 assert.equal(safeBomAmount({quantity:'1',unit:''},[]).valid,false);
});

test('an incomplete fraction or expression is never mistaken for an embedded unit',()=>{
 for(const quantity of ['1/','1+','1.','1*','۱/','2-','1/2/']){
  assert.equal(safeBomAmount({quantity,unit:''}).valid,false,quantity);
  assert.equal(safeBomAmount({catalogItemId:'L',quantity,unit:''},[{id:'L',code:'EL009',baseUnit:'رول'}]).valid,false,quantity);
 }
});

test('EL009 uses the new 500-label roll while EL012 retains its earlier approval',()=>{
 for(const code of ['EL009','EL012']){
  const result=safeBomAmount({catalogItemId:'LABEL',quantity:'2 عدد',unit:'',el009LinePolicy:'owner-500-v1'},[{id:'LABEL',code,baseUnit:'رول'}]);
  assert.equal(result.valid,true);assert.equal(result.amount,code==='EL009'?0.004:2);
  assert.equal(result.conversion.code,code);assert.equal(result.conversion.factor,code==='EL009'?1/500:1);
 }
 assert.equal(safeBomAmount({catalogItemId:'LABEL',quantity:'2 عدد',unit:''},[{id:'LABEL',code:'EL023',baseUnit:'رول'}]).valid,false);
});

test('metric mass is converted exactly and a numeric legacy amount uses its explicitly linked catalog unit',()=>{
 assert.equal(safeBomAmount({catalogItemId:'M',quantity:'۲۶٫۱۶ گرم',unit:'گرم'},[{id:'M',baseUnit:'کیلوگرم'}]).amount,0.02616);
 assert.equal(safeBomAmount({catalogItemId:'B',quantity:'1/6',unit:''},[{id:'B',baseUnit:'عدد'}]).amount,1/6);
 assert.equal(safeBomAmount({catalogItemId:'B',quantity:'1/6',unit:''},[]).valid,false);
 assert.equal(safeBomAmount({catalogItemId:'M',quantity:'26.16 گرم',unit:'کیلوگرم'},[{id:'M',baseUnit:'کیلوگرم'}]).valid,false);
});

test('the owner stapler label correction changes the calculation to one and leaves the old BOM value intact',()=>{
 const row={catalogItemId:'L',productName:'استپلر 60P',quantity:'1.175 عدد',unit:'رول',el009LinePolicy:'legacy-v1'},before=JSON.stringify(row);
 const result=safeBomAmount(row,[{id:'L',code:'EL009',baseUnit:'رول'}]);
 assert.equal(result.valid,true);assert.equal(result.amount,0.002);assert.ok(result.amountApproval);
 assert.equal(JSON.stringify(row),before);
 assert.equal(safeBomAmount({...row,productName:'محصول دیگر'},[{id:'L',code:'EL009',baseUnit:'رول'}]).amount,1.175/500);
});
