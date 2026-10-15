import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectSmsRelay,completeSmsTest} from '../app/lib/sms-diagnostics.mjs';
const settings={SMS_RELAY_URL:'https://relay.example/secret-path?key=private-value',SMS_RELAY_SECRET:'private-secret'};
const origin='https://erp.evotecmed.com';
test('diagnostic performs only OPTIONS and never returns private URL, secret or response content',async()=>{
 let calls=0;
 const result=await inspectSmsRelay(settings,origin,async(url,init)=>{calls++;assert.equal(url,settings.SMS_RELAY_URL);assert.equal(init.method,'OPTIONS');assert.equal(init.body,undefined);assert.equal(init.headers['X-BPA-Signature'],undefined);return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-BPA-Timestamp, X-BPA-Signature'}});});
 assert.equal(calls,1);assert.equal(result.ready,true);assert.equal(result.host,'relay.example');assert.doesNotMatch(JSON.stringify(result),/secret-path|private-value|private-secret/);
});
test('old-origin-only, wildcard or incomplete preflight cannot be shown as ready',async()=>{
 for(const headers of [{'Access-Control-Allow-Origin':'https://kavkanabadi.site'},{'Access-Control-Allow-Origin':'*'},{'Access-Control-Allow-Origin':origin}]){
  const result=await inspectSmsRelay(settings,origin,async()=>new Response(null,{status:204,headers}));assert.equal(result.ready,false);
 }
 const failed=await inspectSmsRelay(settings,origin,async()=>{throw Error('private connection detail');});assert.equal(failed.ready,false);assert.doesNotMatch(JSON.stringify(failed),/private connection/);
});
test('unconfigured, invalid or insecure settings and unrelated origins make no network call',async()=>{
 const never=()=>assert.fail('Must not fetch');
 for(const config of [{},{SMS_RELAY_URL:'bad',SMS_RELAY_SECRET:'s'},{SMS_RELAY_URL:'http://relay.example/',SMS_RELAY_SECRET:'s'}])assert.equal((await inspectSmsRelay(config,origin,never)).ready,false);
 assert.equal((await inspectSmsRelay(settings,'https://unrelated.example',never)).ready,false);
});
test('test action must finish browser relay delivery before reporting provider acceptance',async()=>{
 let delivered=0;
 assert.equal(await completeSmsTest({relayRequest:{signed:true}},async request=>{assert.equal(request.signed,true);delivered++;return true;}),true);assert.equal(delivered,1);
 await assert.rejects(completeSmsTest({relayRequest:{}},async()=>{throw Error('CORS failure');}),/CORS failure/);
 await assert.rejects(completeSmsTest({relayRequest:{}},async()=>false));
 assert.equal(await completeSmsTest({sent:true},()=>assert.fail('Already accepted')),true);
});
test('direct provider configuration needs no relay and never claims delivery without sending',async()=>{
 const result=await inspectSmsRelay({IP_PANEL_API_TOKEN:'synthetic-private-key',IP_PANEL_SENDER:'synthetic-sender'},origin,()=>assert.fail('No network for configuration check'));
 assert.equal(result.configured,true);assert.equal(result.mode,'direct');assert.equal(result.ready,false);assert.doesNotMatch(JSON.stringify(result),/synthetic-private/);
});
