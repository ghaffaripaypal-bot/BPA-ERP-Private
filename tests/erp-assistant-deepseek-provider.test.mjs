import assert from 'node:assert/strict';
import test from 'node:test';
import { erpAssistantFixture } from './fixtures/erp-assistant-data.mjs';

const apiKey='sk-'+'a'.repeat(32);
const openAIKey='sk-proj-synthetic_fixture_for_openai';
const origin='https://api.deepseek.com';
const tool={name:'monthly_production_shortages',description:'Synthetic read',parameters:{type:'object'}};
const call={type:'function_call',call_id:'test-call',name:tool.name,arguments:{planCode:'AP-DEMO-09'}};
const reasoning={type:'reasoning',content:[{type:'reasoning_text',text:'PRIVATE SYNTHETIC REASONING'}]};
const options={question:'پاسخ آزمایشی',tools:[],beforeModelRequest:async()=>{},allowGeneral:true};

function adapter(t,file='erp-assistant-deepseek',env){
  const fixture=erpAssistantFixture(env);
  t.after(()=>fixture.close());
  return fixture.load(new URL('../app/server/'+file+'.ts',import.meta.url));
}

function sse(output=[],{model='deepseek-flash',effort='high',delta=''}={}){
  const envelope={model,reasoning:{effort},store:false,service_tier:'default'};
  return new Response([
    {type:'response.created',response:{...envelope,status:'in_progress'}},
    ...(delta?[{type:'response.output_text.delta',delta}]:[]),
    {type:'response.completed',response:{...envelope,status:'completed',output}},
  ].map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
}

test('host default still requires its own valid credentials when the account has no saved choice',async t=>{
  const runtime=env=>adapter(t,'erp-assistant-runtime',{
    BPA_ERP_ASSISTANT_OPENAI_API_KEY:openAIKey,BPA_ERP_ASSISTANT_ENABLED:'1',...env,
  }).selectedAssistantProvider('other');
  assert.equal((await runtime({BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY:apiKey})).identity,'openai');
  assert.equal(await runtime({BPA_ERP_ASSISTANT_PROVIDER:'deepseek'}),undefined);
  assert.equal(await runtime({BPA_ERP_ASSISTANT_PROVIDER:'deepseek',BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY:openAIKey}),undefined);
  assert.equal(await runtime({BPA_ERP_ASSISTANT_PROVIDER:'deepseek',BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY:apiKey,BPA_ERP_ASSISTANT_OPENAI_API_KEY:apiKey}),undefined);
  assert.equal((await runtime({BPA_ERP_ASSISTANT_PROVIDER:'deepseek',BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY:apiKey})).identity,'deepseek');
  assert.equal(await runtime({BPA_ERP_ASSISTANT_PROVIDER:'unrecognized',BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY:apiKey}),undefined);
});

test('official stateless High Responses retains tool history without exposing private reasoning',async t=>{
  const {createDeepSeekResponsesProvider}=adapter(t);
  const sent=[];
  const provider=createDeepSeekResponsesProvider(apiKey,{fetcher:async(url,request)=>{
    assert.equal(url,origin+'/responses');
    assert.equal(request.redirect,'error');
    assert.equal(request.headers.Authorization,'Bearer '+apiKey);
    assert.equal(request.headers['OpenAI-Project'],undefined);
    const body=JSON.parse(request.body);
    sent.push(body);
    assert.equal(body.model,'deepseek-flash');
    assert.deepEqual(body.reasoning,{effort:'high'});
    assert.equal(body.stream,true);
    for(const unsupported of ['previous_response_id','service_tier','include','store','parallel_tool_calls'])assert.equal(unsupported in body,false);
    if(sent.length===1){
      assert.equal(body.tool_choice,'required');
      return sse([reasoning,call],{delta:'پاسخ زودهنگام'});
    }
    assert.deepEqual(body.input.find(item=>item.type==='reasoning'),reasoning);
    assert.equal(body.input.find(item=>item.type==='function_call').arguments,JSON.stringify(call.arguments));
    assert.deepEqual(body.input.find(item=>item.type==='function_call_output'),{
      type:'function_call_output',call_id:call.call_id,output:JSON.stringify({tool:tool.name,data:{totalPlans:1}}),
    });
    return sse([],{delta:'پاسخ مستند'});
  }});
  const frames=provider.respond({...options,tools:[tool],context:[{question:'پرسش قبلی',answer:'پاسخ قبلی'}],signal:new AbortController().signal});
  assert.deepEqual((await frames.next()).value,{type:'tool',name:tool.name,args:call.arguments});
  assert.deepEqual((await frames.next({tool:tool.name,data:{totalPlans:1}})).value,{type:'delta',text:'پاسخ مستند'});
  assert.equal((await frames.next()).done,true);
  assert.equal(sent.length,2);
  assert.deepEqual(sent[0].input.slice(1,3),[{role:'user',content:'پرسش قبلی'},{role:'assistant',content:'پاسخ قبلی'}]);
});

test('no attachment or conversation without an authorized ERP tool leaves the server',async t=>{
  const {createDeepSeekResponsesProvider}=adapter(t);
  let requests=0;
  const provider=createDeepSeekResponsesProvider(apiKey,{fetcher:async()=>{requests++;return sse();}});
  for(const image of [{contentType:'image/png',bytes:Uint8Array.of(1,2,3)},
    {contentType:'application/pdf',filename:'local-private.pdf',bytes:new TextEncoder().encode('%PDF-1.7')}]){
    const frames=provider.respond({...options,tools:[tool],image,signal:new AbortController().signal});
    await assert.rejects(frames.next(),e=>e.code==='INVALID_IMAGE');
  }
  const frames=provider.respond({...options,signal:new AbortController().signal});
  await assert.rejects(frames.next(),e=>e.code==='ACCESS_DENIED');
  assert.equal(requests,0);
});

test('wrong model, reasoning level and an oversized parallel batch fail before executing tools',async t=>{
  const {createDeepSeekResponsesProvider}=adapter(t);
  for(const [fixture,code] of [
    [()=>sse([call],{model:'wrong-model'}),'PROVIDER_MODEL_UNVERIFIED'],
    [()=>sse([call],{effort:'low'}),'PROVIDER_REASONING_UNVERIFIED'],
    [()=>sse([call,{...call,call_id:'test-call-2'}]),'TOOL_LIMIT'],
    [()=>sse([{...call,name:'unapproved_tool'}]),'TOOL_NOT_ALLOWED'],
  ]){
    const provider=createDeepSeekResponsesProvider(apiKey,{fetcher:async()=>fixture()});
    const frames=provider.respond({...options,tools:[tool],toolBudget:1,signal:new AbortController().signal});
    await assert.rejects(frames.next(),e=>e.code===code);
  }
});

test('the real readiness route shows provider identity only to an authenticated session',async t=>{
  const fixture=erpAssistantFixture({BPA_ERP_ASSISTANT_ENABLED:'1',BPA_ERP_ASSISTANT_PROVIDER:'deepseek',BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY:apiKey});
  t.after(()=>fixture.close());
  const route=fixture.load(new URL('../app/api/erp-assistant/route.ts',import.meta.url));
  const path='/api/erp-assistant';
  assert.deepEqual(await (await route.GET(fixture.request(path,'SYN-planner'))).json(),{available:true,history:true,provider:'deepseek'});
  assert.deepEqual(await (await route.GET(new Request('http://local'+path))).json(),{available:false});
});
