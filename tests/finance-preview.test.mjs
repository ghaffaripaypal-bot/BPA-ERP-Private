import test from 'node:test';
import assert from 'node:assert/strict';
const module = await import('../app/lib/finance-preview.mjs').catch(error => {
  if(error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return {};
});
const account = {id:'cash-a',name:'صندوق',balance:1000};
const base = {direction:'debit',amount:'250',account,counterparty:'طرف الف',transactionDate:'1405/08/05'};
test('FIN02 pure transaction preview preserves account arithmetic and explicit direction', async t => {
  assert.equal(typeof module.financeTransactionPreview,'function','preview implementation is missing');
  const preview=module.financeTransactionPreview;
  for(const [name,input,want] of [
    ['receipt increases account',base,{valid:true,delta:250,projectedBalance:1250,negativeBalance:false,sign:'+',directionLabel:'دریافت'}],
    ['payment decreases account',{...base,direction:'credit'},{valid:true,delta:-250,projectedBalance:750,negativeBalance:false,sign:'−',directionLabel:'پرداخت'}],
    ['negative is informative',{...base,direction:'credit',amount:'1250'},{valid:true,projectedBalance:-250,negativeBalance:true}],
    ['zero is not negative',{...base,direction:'credit',amount:'1000'},{valid:true,projectedBalance:0,negativeBalance:false}],
    ['edit receipt removes old receipt',{...base,previous:{accountId:'cash-a',debit:400,credit:0}},{projectedBalance:850}],
    ['edit switches payment to receipt',{...base,previous:{accountId:'cash-a',debit:0,credit:400}},{projectedBalance:1650}],
    ['edit switches receipt to payment',{...base,direction:'credit',previous:{accountId:'cash-a',debit:400,credit:0}},{projectedBalance:350}],
    ['changed account leaves old movement out',{...base,previous:{accountId:'cash-b',debit:400,credit:0}},{projectedBalance:1250}],
    ['unknown balance is not zero',{...base,account:{id:'cash-a',name:'صندوق'}},{projectedBalance:null,negativeBalance:false}],
    ['null balance is not zero',{...base,account:{...account,balance:null}},{projectedBalance:null}],
    ['unsafe balance stays unknown',{...base,account:{...account,balance:Number.MAX_SAFE_INTEGER+1}},{projectedBalance:null}],
    ['overflow stays unknown',{...base,account:{...account,balance:Number.MAX_SAFE_INTEGER}},{projectedBalance:null}],
    ['exact intermediate arithmetic',{...base,amount:'1',account:{...account,balance:Number.MAX_SAFE_INTEGER},previous:{accountId:'cash-a',debit:0,credit:1}},{projectedBalance:null}],
    ['bad old movement stays unknown',{...base,previous:{accountId:'cash-a',debit:10,credit:10}},{projectedBalance:null}],
    ['independent ledger does not predict account',{...base,direction:'credit',independentLedger:true},{projectedBalance:null,negativeBalance:false}],
    ['Persian grouped money uses existing parser',{...base,amount:'۱٬۲۵۰'},{valid:true,amount:1250,projectedBalance:2250}],
    ['maximum valid money',{...base,amount:'10000000000000'},{valid:true,amount:10000000000000}],
    ['above maximum money',{...base,amount:'10000000000001'},{valid:false,projectedBalance:null}],
    ['zero is invalid',{...base,amount:'0'},{valid:false,projectedBalance:null}],
    ['negative is invalid',{...base,amount:'-250'},{valid:false,projectedBalance:null}],
    ['fraction is invalid',{...base,amount:'2.5'},{valid:false,projectedBalance:null}],
    ['missing direction is invalid',{...base,direction:undefined},{valid:false,projectedBalance:null}],
    ['unknown direction is invalid',{...base,direction:'receive'},{valid:false,projectedBalance:null}],
  ]) await t.test(name,()=>{const actual=preview(input);for(const [key,value] of Object.entries(want))assert.equal(actual[key],value,key);});
  await t.test('review exposes selected identity and signed directional submit amount',()=>{
    const actual=preview(base);
    assert.equal(actual.accountName,'صندوق');assert.equal(actual.counterparty,'طرف الف');assert.equal(actual.transactionDate,'1405/08/05');
    assert.match(actual.submitLabel,/دریافت/);assert.match(actual.submitLabel,/۲۵۰/);assert.match(actual.submitLabel,/ریال/);
    assert.match(preview({...base,direction:'credit'}).submitLabel,/پرداخت/);
    assert.equal(actual.signedAmount,'+۲۵۰');
    assert.equal(preview({...base,direction:'credit'}).signedAmount,'−۲۵۰');
  });
});
