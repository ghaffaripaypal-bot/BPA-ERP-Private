import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {purchaseSmsBrowserPendingComment,purchaseSmsCode,purchaseSmsHandoffComments,purchaseSmsHandoffOutcome,purchaseSmsNotice,workflowSmsOutcome} from '../app/lib/purchase-sms-result.mjs';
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
 assert.match(await purchaseSmsNotice({relayRequest:{}},async()=>({ok:true})),/در سابقه ثبت نشد/);
 assert.match(await purchaseSmsNotice({relayRequest:{}},async()=>true),/درخواست ثبت شده است/);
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
 const smsExports={};let calls=0,mode='acknowledged';
 const fakeFetch=async(url,init)=>{
  calls++;assert.equal(url,settings.SMS_RELAY_URL);assert.equal(init.method,'POST');assert.ok(init.signal instanceof AbortSignal);
  assert.equal(init.headers['X-BPA-Signature'],createHmac('sha256',settings.SMS_RELAY_SECRET).update(`${init.headers['X-BPA-Timestamp']}.${init.body}`).digest('hex'));
  assert.deepEqual(JSON.parse(init.body),{mobile:'LOCAL-TEST-RECIPIENT',code:'123456',event:'purchase_created',patternCode:'k51vi7wwib03if6',params:{code:'123456',requester:'local'}});
  if(mode==='unreachable')throw Error('test unknown delivery');
  if(mode==='gateway')return new Response('<html>Gateway response</html>',{status:200,headers:{'Content-Type':'text/html'}});
  return Response.json({ok:true});
 };
 new Function('require','exports','fetch',outputText)(name=>{assert.equal(name,'cloudflare:workers');return {env:settings};},smsExports,fakeFetch);
 const send=smsExports.sendWorkflowSms;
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
 const smsExports={};const recipients=[],logs=[];
 const fakeFetch=async(url,init)=>{
  assert.equal(url,'https://edge.ippanel.com/v1/api/send');assert.equal(init.method,'POST');assert.ok(init.signal instanceof AbortSignal);
  const payload=JSON.parse(init.body);
  assert.equal(payload.sending_type,'pattern');assert.equal(payload.code,'local-manager-pattern');assert.equal(payload.params.code,'123456');
  assert.equal(payload.recipients.length,1);recipients.push(payload.recipients[0]);
  return payload.recipients[0].endsWith('1')?Response.json({data:{message_outbox_ids:['test-message']}}):new Response('provider payload containing '+payload.recipients[0],{status:503});
 };
 new Function('require','exports','fetch','console',outputText)(name=>{assert.equal(name,'cloudflare:workers');return {env:settings};},smsExports,fakeFetch,{error:(...args)=>logs.push(args)});
 const send=smsExports.sendWorkflowSms;
 const results=await Promise.all(['09000000001','09000000002'].map(mobile=>send(mobile,'test','purchase_created','123456',{},'server')));
 assert.deepEqual(recipients,['+989000000001','+989000000002']);
 assert.deepEqual(results.map(result=>result.sent),[true,false]);
 assert.equal(results[0].messageId,'test-message');assert.equal(results[1].reason,'pattern_http_503');
 assert.ok(results.every(result=>!result.relayRequest));assert.doesNotMatch(JSON.stringify(logs),/989000000002/);
});

test('unpatterned server relay confirms JSON acknowledgement and does not report a thrown delivery as sent',async()=>{
 const source=readFileSync(new URL('../db/sms.ts',import.meta.url),'utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 const settings={SMS_RELAY_URL:'https://relay.test/sms',SMS_RELAY_SECRET:'local-test-key',IP_PANEL_API_TOKEN:'local-test-token',IP_PANEL_SENDER:'09000000000'};
 const smsExports={};const calls=[];const logs=[];let mode='ok';
 const fakeFetch=async(url,init)=>{
  calls.push(String(url));
  if(url===settings.SMS_RELAY_URL){
   assert.equal(init.redirect,'error');assert.ok(init.signal instanceof AbortSignal);
   assert.equal(init.headers['X-BPA-Signature'],createHmac('sha256',settings.SMS_RELAY_SECRET).update(`${init.headers['X-BPA-Timestamp']}.${init.body}`).digest('hex'));
   assert.deepEqual(JSON.parse(init.body),{mobile:'LOCAL-TEST-RECIPIENT',message:'test',event:'maintenance_notice'});
   if(mode==='throw'||mode==='redirect')throw Error(mode==='redirect'?'redirect blocked':'test unknown delivery');
   if(mode==='http'||mode==='fallback-fail'||mode==='fallback-throw')return new Response('gateway-down',{status:502});
   if(mode==='html')return new Response('<html>Gateway response</html>',{status:200,headers:{'Content-Type':'text/html'}});
   if(mode==='deny')return Response.json({ok:false});
   return Response.json({ok:true});
  }
  assert.equal(url,'https://edge.ippanel.com/v1/api/send');
  if(mode==='fallback-throw')throw Error('webservice down');
  if(mode==='fallback-fail')return new Response('provider-down',{status:500});
  return Response.json({status:'ok'});
 };
 new Function('require','exports','fetch','console',outputText)(name=>{assert.equal(name,'cloudflare:workers');return {env:settings};},smsExports,fakeFetch,{error:(...args)=>logs.push(args)});
 const send=smsExports.sendWorkflowSms;
 const acknowledged=await send('LOCAL-TEST-RECIPIENT','test','maintenance_notice');
 assert.equal(acknowledged.sent,true);assert.equal(acknowledged.provider,'relay');assert.equal(calls.length,1);
 mode='html';
 const html=await send('LOCAL-TEST-RECIPIENT','test','maintenance_notice');
 assert.equal(html.sent,false);assert.equal(html.reason,'relay_unconfirmed');assert.equal(calls.length,2);
 mode='deny';
 const denied=await send('LOCAL-TEST-RECIPIENT','test','maintenance_notice');
 assert.equal(denied.sent,false);assert.equal(denied.reason,'relay_rejected');assert.equal(calls.length,3);
 mode='http';
 const recovered=await send('LOCAL-TEST-RECIPIENT','test','maintenance_notice');
 assert.equal(recovered.sent,true);assert.equal(recovered.provider,'ippanel_webservice');assert.deepEqual(calls.slice(3),['https://relay.test/sms','https://edge.ippanel.com/v1/api/send']);
 mode='fallback-fail';
 const unconfirmedFallback=await send('LOCAL-TEST-RECIPIENT','test','maintenance_notice');
 assert.equal(unconfirmedFallback.sent,false);assert.match(unconfirmedFallback.reason,/webservice_http_500/);assert.match(unconfirmedFallback.reason,/relay_http_502/);
 mode='throw';
 await assert.rejects(send('LOCAL-TEST-RECIPIENT','test','maintenance_notice'),/test unknown delivery/);
 assert.equal(calls.filter(url=>url.includes('edge.ippanel.com')).length,2);
 mode='redirect';
 await assert.rejects(send('LOCAL-TEST-RECIPIENT','test','maintenance_notice'),/redirect blocked/);
 mode='fallback-throw';
 await assert.rejects(send('LOCAL-TEST-RECIPIENT','test','maintenance_notice'),/webservice down/);
 assert.doesNotMatch(JSON.stringify(logs),/relay\.test|LOCAL-TEST-RECIPIENT|gateway-down/);
});

test('browser handoff outcome is stored for that purchase and a rejected call is not success',async()=>{
 const relayRequest={url:'https://relay.invalid/secret-path',body:JSON.stringify({mobile:'MOBILE-SECRET'})};
 const data={documentId:'PR-1',purchaseRequest:{id:'PR-1'},relayRequest};
 const stored=[];
 const record=async(id,outcome)=>{stored.push({id,outcome});};
 assert.equal(await purchaseSmsNotice(data,async()=>({ok:true,pattern:'purchase_approved'}),record),'');
 assert.deepEqual(stored,[{id:'PR-1',outcome:'accepted'}]);
 stored.length=0;
 const failed=await purchaseSmsNotice(data,async()=>{throw Error('Failed to fetch');},record);
 assert.match(failed,/درخواست ثبت شده است/);assert.deepEqual(stored,[{id:'PR-1',outcome:'unknown'}]);
 for(const result of [true,{ok:false},null,'',{ok:true,delivered:true,handset:true}]){
  stored.length=0;
  const notice=await purchaseSmsNotice(data,async()=>result,record);
  assert.equal(stored[0].id,'PR-1');
  if(result&&result.ok===true){assert.equal(stored[0].outcome,'accepted');assert.equal(notice,'');}
  else {assert.equal(stored[0].outcome,result?.ok===false?'failed':'unknown');assert.match(notice,/درخواست ثبت شده است/);}
 }
 assert.equal(purchaseSmsHandoffOutcome({ok:true,delivered:true,handset:true}),'accepted');
 assert.equal(purchaseSmsHandoffComments.handset,undefined);
 assert.match(purchaseSmsHandoffComments.accepted,/تأیید نشده/);
 assert.doesNotMatch(purchaseSmsHandoffComments.accepted,/اطلاع ارسال شد/);
 assert.match(purchaseSmsHandoffComments.failed,/ناموفق/);
 let calls=0;
 assert.match(await purchaseSmsNotice({documentId:'PR-A',purchaseRequest:{id:'PR-B'},relayRequest},async()=>({ok:true}),()=>{calls++;}),/در سابقه ثبت نشد/);
 assert.equal(calls,0);
 assert.match(await purchaseSmsNotice(data,async()=>({ok:true}),async()=>{throw Error('dropped');}),/در سابقه ثبت نشد/);
 const bodies=[];
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async(_url,init)=>{bodies.push(JSON.parse(init.body));return new Response('{}',{status:500});};
 try{assert.match(await purchaseSmsNotice(data,async()=>({ok:true})),/در سابقه ثبت نشد/);}
 finally{globalThis.fetch=originalFetch;}
 assert.deepEqual(bodies,[{action:'record-sms-handoff',id:'PR-1',outcome:'accepted'}]);
 assert.doesNotMatch(JSON.stringify(bodies),/secret-path|MOBILE-SECRET/);
});

test('record-sms-handoff appends history on the acted purchase and never sends another SMS',async()=>{
 const routeUrl=new URL('../app/api/purchase-requests/route.ts',import.meta.url);
 const source=readFileSync(routeUrl,'utf8');
 const db=new DatabaseSync(':memory:');
 const hooks={actor:()=>({id:'usr-local',displayName:'تصمیم آزمایشی',accessResolved:true,permissions:[{viewId:'purchase:decision',canView:1}]}),allow:()=>true,scope:()=>({sql:'1',args:[]}),sms:()=>{throw Error('sms forbidden');},prepares:0};
 try{
  db.exec(`CREATE TABLE purchase_requests(id TEXT PRIMARY KEY, request_no TEXT NOT NULL);
   CREATE TABLE purchase_request_history(id TEXT PRIMARY KEY, purchase_request_id TEXT NOT NULL, request_no TEXT NOT NULL, action TEXT NOT NULL, comment TEXT NOT NULL, before_data TEXT NOT NULL, after_data TEXT NOT NULL, created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
   INSERT INTO purchase_requests(id,request_no) VALUES('PR-1','DRK-2026-123456'),('PR-2','DRK-2026-654321');
   INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,comment,before_data,after_data,created_by_user_id,created_by_name) VALUES('H-1','PR-1','DRK-2026-123456','sms_buyer',${sqlText(purchaseSmsBrowserPendingComment)},'{}','{}','usr-local','تصمیم آزمایشی');`);
  const d1={prepare(sql){hooks.prepares++;let args=[];return {bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)??null;},async run(){return db.prepare(sql).run(...args);},async all(){return {results:db.prepare(sql).all(...args)};}};}};
  const mocks={'cloudflare:workers':{env:{}},'../../../db/runtime-schema':{getRuntimeD1:()=>d1,runtimeSchemaErrorMessage:()=>'RUNTIME_SCHEMA_MISSING:'},'../../../db/purchase-access':{purchaseReadScope:async()=>hooks.scope()},'../../../db/auth':{requireSessionUser:async()=>{const actor=hooks.actor();if(!actor)throw Error('AUTH_REQUIRED');return actor;},requireRolePermission:async()=>{if(!hooks.allow())throw Error('ROLE_PERMISSION_DENIED');},hasRolePermission:async()=>hooks.allow(),permissionsForUser:async()=>[],isProductionManager:()=>false,canCreatePurchaseRequest:()=>false},'../../../db/files':{storePrivateAttachment:async()=>{throw Error('attachment forbidden');}},'../../../db/sms':{sendWorkflowSms:async()=>{hooks.sms();},workflowSmsDateTime:()=>'1405/06/21'}};
  for(const match of source.matchAll(/from\s+["']([^"']+\.mjs)["']/g))mocks[match[1]]=await import(new URL(match[1],routeUrl));
  const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  const api={};new Function('require','exports',outputText)(name=>{if(!(name in mocks))throw Error('Unexpected import '+name);return mocks[name];},api);
  const post=body=>api.POST(new Request('http://localhost/api/purchase-requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
  hooks.actor=()=>null;assert.equal((await post({action:'record-sms-handoff',id:'PR-1',outcome:'accepted'})).status,401);hooks.actor=()=>({id:'usr-local',displayName:'تصمیم آزمایشی',accessResolved:true,permissions:[]});assert.equal((await post({action:'record-sms-handoff',id:'PR-1',outcome:'accepted'})).status,403);
  hooks.actor=()=>({id:'usr-local',displayName:'تصمیم آزمایشی',accessResolved:true,permissions:[{viewId:'purchase:decision',canView:1}]});
  assert.equal((await post({action:'record-sms-handoff',id:'PR-1',outcome:'handset'})).status,400);
  assert.equal((await post({action:'record-sms-handoff',id:'PR-2',outcome:'accepted'})).status,409);
  hooks.actor=()=>({id:'usr-other',displayName:'کاربر دیگر',accessResolved:true,permissions:[{viewId:'purchase:decision',canView:1}]});
  assert.equal((await post({action:'record-sms-handoff',id:'PR-1',outcome:'accepted'})).status,409);
  hooks.actor=()=>({id:'usr-local',displayName:'تصمیم آزمایشی',accessResolved:true,permissions:[{viewId:'purchase:decision',canView:1}]});
  hooks.scope=()=>({sql:'0',args:[]});assert.equal((await post({action:'record-sms-handoff',id:'PR-1',outcome:'accepted'})).status,404);hooks.scope=()=>({sql:'1',args:[]});
  const accepted=await post({action:'record-sms-handoff',id:'PR-1',outcome:'accepted',mobile:'MOBILE-SECRET',url:'https://relay.invalid/secret-path'});
  assert.equal(accepted.status,200);const acceptedBody=await accepted.json();assert.equal(acceptedBody.documentId,'PR-1');assert.equal(acceptedBody.recorded,'accepted');
  const unknown=await post({action:'record-sms-handoff',id:'PR-1',outcome:'unknown'});
  assert.equal(unknown.status,200);assert.equal((await unknown.json()).recorded,'unknown');
  const failed=await post({action:'record-sms-handoff',id:'PR-1',outcome:'failed'});
  assert.equal(failed.status,200);
  const rows=db.prepare("SELECT purchase_request_id,action,comment,after_data FROM purchase_request_history WHERE id!='H-1' ORDER BY comment").all();
  assert.deepEqual(rows.map(row=>row.purchase_request_id),['PR-1','PR-1','PR-1']);
  assert.deepEqual(rows.map(row=>row.action),['sms_buyer','sms_buyer','sms_buyer']);
  assert.deepEqual(rows.map(row=>row.comment).sort(),Object.values(purchaseSmsHandoffComments).sort());
  assert.ok(rows.every(row=>row.after_data==='{"handoff":"accepted"}'||row.after_data==='{"handoff":"failed"}'||row.after_data==='{"handoff":"unknown"}'));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_requests').get().n,2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM purchase_request_history WHERE purchase_request_id='PR-2'").get().n,0);
  assert.doesNotMatch(JSON.stringify(rows)+JSON.stringify(acceptedBody),/MOBILE-SECRET|secret-path|اطلاع ارسال شد/);
 } finally {db.close();}
});

function sqlText(value){return "'"+String(value).replaceAll("'","''")+"'";}

test('gateway and timeout responses leave SMS acceptance unknown; a definite client rejection records failure',()=>{
 for(const reason of ['relay_http_503','pattern_http_504','webservice_http_500;relay_http_502','relay_http_408','relay_unconfirmed'])assert.equal(workflowSmsOutcome({sent:false,reason}),'unknown',reason);
 for(const reason of ['relay_rejected','relay_http_422','mobile_missing'])assert.equal(workflowSmsOutcome({sent:false,reason}),'failed',reason);
});
