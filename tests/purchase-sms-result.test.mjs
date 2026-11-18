import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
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
 assert.match(await purchaseSmsNotice({smsStatus:'partial'},()=>assert.fail()),/بعضی گیرندگان/);
 assert.match(await purchaseSmsNotice({smsStatus:'unknown'},()=>assert.fail()),/قبلاً ثبت شده/);
});

test('server-private purchase SMS signs and sends directly, without relaying through the caller or retrying uncertain delivery',async()=>{
 const source=readFileSync(new URL('../db/sms.ts',import.meta.url),'utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 const settings={SMS_RELAY_URL:'https://relay.test/sms',SMS_RELAY_SECRET:'local-test-key'};
 const module={exports:{}};let calls=0,mode='acknowledged';
 const fakeFetch=async(url,init)=>{
  calls++;assert.equal(url,settings.SMS_RELAY_URL);assert.equal(init.method,'POST');assert.ok(init.signal instanceof AbortSignal);
  assert.equal(init.headers['X-BPA-Signature'],createHmac('sha256',settings.SMS_RELAY_SECRET).update(`${init.headers['X-BPA-Timestamp']}.${init.body}`).digest('hex'));
  assert.deepEqual(JSON.parse(init.body),{mobile:'LOCAL-TEST-RECIPIENT',code:'123456',event:'purchase_created',patternCode:'k51vi7wwib03if6',params:{code:'123456',requester:'local'}});
  if(mode==='unreachable')throw Error('test unknown delivery');
  if(mode==='gateway')return new Response('<html>Gateway response</html>',{status:200,headers:{'Content-Type':'text/html'}});
  return Response.json({ok:true});
 };
 new Function('require','exports','fetch',outputText)(name=>{assert.equal(name,'cloudflare:workers');return {env:settings};},module.exports,fakeFetch);
 const send=module.exports.sendWorkflowSms;
 const result=await send('LOCAL-TEST-RECIPIENT','test','purchase_created','123456',{requester:'local'},'server');
 assert.equal(result.sent,true);assert.equal(calls,1);assert.equal(result.relayRequest,undefined);
 mode='gateway';
 const unconfirmed=await send('LOCAL-TEST-RECIPIENT','test','purchase_created','123456',{requester:'local'},'server');
 assert.equal(unconfirmed.sent,false);assert.equal(calls,2);assert.equal(unconfirmed.relayRequest,undefined);
 mode='unreachable';
 await assert.rejects(send('LOCAL-TEST-RECIPIENT','test','purchase_created','123456',{requester:'local'},'server'),/test unknown delivery/);
 assert.equal(calls,3);
 const legacy=await send('LOCAL-TEST-RECIPIENT','test','purchase_approved','123456');
 assert.equal(calls,3);assert.equal(JSON.parse(legacy.relayRequest.body).event,'purchase_approved');
});

test('server-private purchase SMS on the direct provider targets each approver once',async()=>{
 const source=readFileSync(new URL('../db/sms.ts',import.meta.url),'utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 const settings={IP_PANEL_API_TOKEN:'local-test-token',IP_PANEL_SENDER:'09000000000',IP_PANEL_PURCHASE_MANAGER_PATTERN:'local-manager-pattern'};
 const module={exports:{}};const recipients=[],logs=[];
 const fakeFetch=async(url,init)=>{
  assert.equal(url,'https://edge.ippanel.com/v1/api/send');assert.equal(init.method,'POST');assert.ok(init.signal instanceof AbortSignal);
  const payload=JSON.parse(init.body);
  assert.equal(payload.sending_type,'pattern');assert.equal(payload.code,'local-manager-pattern');assert.equal(payload.params.code,'123456');
  assert.equal(payload.recipients.length,1);recipients.push(payload.recipients[0]);
  return payload.recipients[0].endsWith('1')?Response.json({data:{message_outbox_ids:['test-message']}}):new Response('provider payload containing '+payload.recipients[0],{status:503});
 };
 new Function('require','exports','fetch','console',outputText)(name=>{assert.equal(name,'cloudflare:workers');return {env:settings};},module.exports,fakeFetch,{error:(...args)=>logs.push(args)});
 const send=module.exports.sendWorkflowSms;
 const results=await Promise.all(['09000000001','09000000002'].map(mobile=>send(mobile,'test','purchase_created','123456',{},'server')));
 assert.deepEqual(recipients,['+989000000001','+989000000002']);
 assert.deepEqual(results.map(result=>result.sent),[true,false]);
 assert.equal(results[0].messageId,'test-message');assert.equal(results[1].reason,'pattern_http_503');
 assert.ok(results.every(result=>!result.relayRequest));assert.doesNotMatch(JSON.stringify(logs),/989000000002/);
});
