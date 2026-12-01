import assert from 'node:assert/strict';
import test from 'node:test';
import { erpAssistantFixture } from './fixtures/erp-assistant-data.mjs';
import { verifyOpenAIAssistantContract } from './fixtures/erp-assistant-openai-smoke.mjs';

const endpoint = 'https://api.openai.com/v1/responses';
const projectId = 'proj_synthetic_ERP_only';
const apiKey = 'sk-proj-SYNTHETIC-ERP-FIXTURE-KEY-ONLY';
const model = 'gpt-6.2-sol';
const tool = {
  name: 'monthly_production_shortages', description: 'Synthetic contract exercise',
  parameters: { type: 'object', properties: { planCode: { type: 'string' } }, required: ['planCode'], additionalProperties: false },
};
const call = {
  type: 'function_call', id: 'fc-synthetic', call_id: 'call-synthetic',
  name: tool.name, arguments: '{"planCode":"AP-DEMO-09"}', status: 'completed',
};
const baseResponse = { model, service_tier: 'fast', reasoning: { effort: 'medium' }, status: 'completed' };
const encoded = new TextEncoder();

function adapter(t) {
  const fixture = erpAssistantFixture();
  t.after(() => fixture.close());
  return fixture.load(new URL('../app/server/erp-assistant-openai.ts', import.meta.url));
}

function sse(events) {
  const buffer = encoded.encode(events.map(event => 'event: ' + event.type + '\r\ndata: ' + JSON.stringify(event) + '\r\n\r\n').join(''));
  return new Response(new ReadableStream({
    start(controller) {
      for(let offset=0;offset<buffer.length;offset+=17) controller.enqueue(buffer.slice(offset,offset+17));
      controller.close();
    },
  }),{ headers:{ 'Content-Type':'text/event-stream; charset=utf-8' } });
}

function providerResult(output, overrides = {}, deltas = []) {
  return sse([
    { type:'response.created', response: { ...baseResponse, ...overrides, status:'in_progress' } },
    ...deltas.map(delta=>({type:'response.output_text.delta',delta})),
    { type:'response.completed', response: { ...baseResponse,...overrides,output } },
  ]);
}

test('direct OpenAI requires explicit enable plus the private ERP project configuration', t=>{
  const { configuredOpenAIAssistant } = adapter(t);
  assert.equal(configuredOpenAIAssistant({}),undefined);
  assert.equal(typeof configuredOpenAIAssistant({
    BPA_ERP_ASSISTANT_ENABLED:'1', BPA_ERP_ASSISTANT_OPENAI_API_KEY:apiKey,
  }).respond,'function');
  assert.equal(configuredOpenAIAssistant({
    BPA_ERP_ASSISTANT_ENABLED:'1', BPA_ERP_ASSISTANT_OPENAI_API_KEY:'non-project-fixture',
  }),undefined);
  assert.equal(configuredOpenAIAssistant({
    BPA_ERP_ASSISTANT_OPENAI_PROJECT_ID:projectId, BPA_ERP_ASSISTANT_OPENAI_API_KEY:apiKey,
  }),undefined);
  assert.equal(typeof configuredOpenAIAssistant({
    BPA_ERP_ASSISTANT_ENABLED:'1', BPA_ERP_ASSISTANT_OPENAI_PROJECT_ID:projectId,
    BPA_ERP_ASSISTANT_OPENAI_API_KEY:apiKey,
  }).respond,'function');
});

test('exact Sol medium fast Responses carries tool output once and streams UTF-8 chunks', async t=>{
  const { createOpenAIResponsesProvider } = adapter(t);
  const observations=[];
  const sent=[];
  let reserved=0;
  const reasoning={type:'reasoning',id:'rs-synthetic',summary:[],encrypted_content:'SYNTHETIC-CONTINUATION'};
  const vendor=(url,options)=>{
    assert.equal(url,endpoint);
    assert.equal(options.method,'POST');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,'Bearer '+apiKey);
    assert.equal(options.headers['OpenAI-Project'],projectId);
    const body=JSON.parse(options.body);
    sent.push(body);
    assert.equal(reserved,sent.length);
    assert.equal(body.model,model);
    assert.equal(body.reasoning.effort,'medium');
    assert.equal(body.service_tier,'fast');
    assert.equal(body.store,false);
    assert.equal(body.stream,true);
    assert.equal(body.previous_response_id,undefined);
    assert.deepEqual(body.include,['reasoning.encrypted_content']);
    assert.deepEqual(body.tools.map(definition=>definition.name),[tool.name]);
    if(sent.length===1)return Promise.resolve(providerResult([reasoning,call]));
    assert.ok(body.input.some(item=>item.type==='reasoning'&&item.encrypted_content==='SYNTHETIC-CONTINUATION'));
    const data=body.input.find(item=>item.type==='function_call_output');
    assert.equal(data.call_id,'call-synthetic');
    assert.deepEqual(JSON.parse(data.output),{tool:tool.name,data:{totalPlans:1}});
    return Promise.resolve(providerResult([],{},['نمونهٔ ','آزمایشی']));
  };
  const provider=createOpenAIResponsesProvider({projectId,apiKey},{fetcher:vendor,onVerified:proof=>observations.push(proof)});
  const events=provider.respond({question:'کسری برنامهٔ ساختگی را بررسی کن.',tools:[tool],signal:new AbortController().signal,
    beforeModelRequest:async()=>{ reserved++; }});
  const selected=await events.next();
  assert.deepEqual(selected.value,{type:'tool',name:tool.name,args:{planCode:'AP-DEMO-09'}});
  const first=await events.next({tool:tool.name,data:{totalPlans:1}});
  assert.deepEqual(first.value,{type:'delta',text:'نمونهٔ '});
  assert.equal(observations.length,1);
  assert.deepEqual((await events.next()).value,{type:'delta',text:'آزمایشی'});
  assert.equal((await events.next()).done,true);
  assert.equal(observations.length,2);
  assert.equal(observations[1].streamedBeforeCompletion,true);
  assert.equal(sent.length,2);
});

test('auto mode buffers text until the model decides whether it needs a tool', async t=>{
  const { createOpenAIResponsesProvider } = adapter(t);
  let round=0;
  const provider=createOpenAIResponsesProvider({apiKey},{fetcher:async(_url,options)=>{
    assert.equal(JSON.parse(options.body).tool_choice,'auto');
    round++;
    return round===1
      ? providerResult([call],{},['UNVERIFIED_TEXT_BEFORE_SOURCE'])
      : providerResult([],{},['پاسخ مستند']);
  }});
  const events=provider.respond({question:'نتیجهٔ آخر را بگو',tools:[tool],allowGeneral:true,
    signal:new AbortController().signal,beforeModelRequest:async()=>{}});
  assert.equal((await events.next()).value.type,'tool');
  assert.deepEqual((await events.next({tool:tool.name,data:{totalPlans:1}})).value,{type:'delta',text:'پاسخ مستند'});
  assert.equal((await events.next()).done,true);
  assert.equal(round,2);
});

test('missing Responses, wrong model, tier, effort and incomplete stream each fail closed', async t=>{
  const { createOpenAIResponsesProvider } = adapter(t);
  const rejects=[
    [()=>new Response('SYNTHETIC_PRIVATE_RESPONSE',{status:404}),'PROVIDER_RESPONSES_UNAVAILABLE'],
    [()=>providerResult([call],{model:'other-model'}),'PROVIDER_MODEL_UNVERIFIED'],
    [()=>providerResult([call],{service_tier:'default'}),'PROVIDER_TIER_UNVERIFIED'],
    [()=>providerResult([call],{service_tier:undefined}),'PROVIDER_TIER_UNVERIFIED'],
    [()=>providerResult([call],{reasoning:{effort:'low'}}),'PROVIDER_REASONING_UNVERIFIED'],
    [()=>sse([{type:'response.created',response:baseResponse}]),'PROVIDER_STREAM_INVALID'],
    [()=>sse([{type:'response.incomplete',response:{incomplete_details:{reason:'max_output_tokens'}}}]),'PROVIDER_OUTPUT_LIMIT'],
    [async()=>{throw new TypeError('SYNTHETIC_PRIVATE_RESPONSE');},'PROVIDER_CONNECTION_LOST'],
  ];
  for(const [factory,code] of rejects){
    const provider=createOpenAIResponsesProvider({projectId,apiKey},{fetcher:async()=>factory()});
    await assert.rejects(provider.respond({question:'متن نمونه',tools:[tool],signal:new AbortController().signal,beforeModelRequest:async()=>{}}).next(),
      error=>error.code===code&&!String(error).includes('SYNTHETIC_PRIVATE_RESPONSE'));
  }
});

test('valid provider progress is signalled before buffered auto-mode answer text', async t=>{
  const {createOpenAIResponsesProvider}=adapter(t);
  const milestones=[];
  const provider=createOpenAIResponsesProvider({projectId,apiKey},{fetcher:async()=>sse([
    {type:'response.created',response:baseResponse},
    {type:'response.in_progress'},
    {type:'response.reasoning_text.delta',delta:'SYNTHETIC_PRIVATE_REASONING'},
    {type:'response.output_text.delta',delta:'سلام'},
    {type:'response.completed',response:{...baseResponse,output:[]}},
  ])});
  const stream=provider.respond({question:'سلام',tools:[tool],allowGeneral:true,
    signal:new AbortController().signal,beforeModelRequest:async()=>{},onProgress:()=>milestones.push('progress')});
  assert.deepEqual((await stream.next()).value,{type:'delta',text:'سلام'});
  assert.equal(milestones.length,4);
  assert.equal((await stream.next()).done,true);
});

test('synthetic service check proves paid tier, one tool result and early streaming without printing input', async ()=>{
  for(const advertiseTierEarly of [true,false]){
    let calls=0;
    const fetcher=async (_url,request)=>{
      const body=JSON.parse(request.body);
      calls++;
      if(calls===1){
        return providerResult([{...call,arguments:'{"planCode":"AP-SYNTHETIC-ERP-CHECK"}'}]);
      }
      const replay=body.input.find(item=>item.type==='function_call_output');
      const marker=JSON.parse(replay.output).data.plans[0].productName;
      return sse([
        {type:'response.created',response:{...baseResponse,service_tier:advertiseTierEarly?'fast':undefined}},
        {type:'response.output_text.delta',delta:marker},
        {type:'response.completed',response:{...baseResponse,output:[]}},
      ]);
    };
    const proof=await verifyOpenAIAssistantContract({projectId,apiKey},{fetcher});
    assert.equal(calls,2);
    assert.deepEqual(proof,advertiseTierEarly
      ?{ok:true,model, tier:'fast',reasoningEffort:'medium',streamed:true,toolRoundTrips:1}
      :{ok:false,code:'PROVIDER_STREAM_UNVERIFIED'});
  }
});


test('image input and bounded text context enter the official Responses body without a remotely fetched URL', async t=>{
  const { createOpenAIResponsesProvider }=adapter(t);
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAIAAAUAAYoz4hkAAAAASUVORK5CYII=','base64');
  const provider=createOpenAIResponsesProvider({apiKey},{
    fetcher:async (url,request)=>{
      assert.equal(url,endpoint);
      assert.equal(request.headers['OpenAI-Project'],undefined);
      const body=JSON.parse(request.body);
      assert.deepEqual(body.input.slice(1,3),[{role:'user',content:'سؤال قبلی'},{role:'assistant',content:'جواب عمومی قبلی'}]);
      const image=body.input[3].content[1];
      assert.equal(image.type,'input_image');
      assert.equal(image.image_url,'data:image/png;base64,'+bytes.toString('base64'));
      assert.equal(body.tool_choice,'none');
      return providerResult([],{},['نتیجهٔ نمونهٔ تصویر']);
    },
  });
  const frames=provider.respond({
    question:'تصویر را توضیح بده.',tools:[],signal:new AbortController().signal,
    beforeModelRequest:async()=>{},allowGeneral:true,
    context:[{question:'سؤال قبلی',answer:'جواب عمومی قبلی'}],image:{bytes,contentType:'image/png'},
  });
  assert.deepEqual((await frames.next()).value,{type:'delta',text:'نتیجهٔ نمونهٔ تصویر'});
  assert.equal((await frames.next()).done,true);
});
