import test from 'node:test';
import assert from 'node:assert/strict';
import {purchaseSmsCode,purchaseSmsNotice} from '../app/lib/purchase-sms-result.mjs';
test('purchase SMS sends the numeric request reference, never UUID letters',()=>{
 assert.equal(purchaseSmsCode('DRK-2026-123456-A12F09'),'123456');
 assert.equal(purchaseSmsCode('DRK-2026-012345'),'012345');
 assert.throws(()=>purchaseSmsCode('PR-A12F09'));
});
test('relay 422 or network failure is a saved-purchase notice, not a failed form',async()=>{
 for(const error of ['INVALID_RECIPIENT_OR_CODE','Failed to fetch']){
  const notice=await purchaseSmsNotice({relayRequest:{}},async()=>{throw Error(error);});
  assert.match(notice,/درخواست ثبت شده است/);assert.match(notice,/دوباره ثبت نکنید/);
 }
 assert.equal(await purchaseSmsNotice({relayRequest:{}},async()=>true),'');
});
test('server SMS failure and replay uncertainty are reported without resubmitting',async()=>{
 assert.match(await purchaseSmsNotice({smsStatus:'failed'},()=>assert.fail()),/پیامک ارسال نشد/);
 assert.match(await purchaseSmsNotice({smsStatus:'unknown'},()=>assert.fail()),/قبلاً ثبت شده/);
});
