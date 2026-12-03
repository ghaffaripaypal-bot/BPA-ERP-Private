import assert from 'node:assert/strict';
import test from 'node:test';
import {erpAssistantFixture} from './fixtures/erp-assistant-data.mjs';

const origin='https://erp.example';
const settings='/api/erp-assistant/settings';
const chat='/api/erp-assistant';
const environment={
  BPA_ERP_ASSISTANT_ENABLED:'1', BPA_ERP_ASSISTANT_PROVIDER:'deepseek',
  BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY:'sk-'+'a'.repeat(32),
  BPA_ERP_ASSISTANT_OPENAI_API_KEY:'sk-proj-synthetic_fixture_for_openai',
};
function request(path, method='GET', value, session='SYN-owner', source=origin){
  return new Request(origin+path,{method,headers:{Origin:source,'Content-Type':'application/json',Cookie:'bpa_session='+session},
    body:value===undefined?undefined:JSON.stringify(value)});
}
function setup(t, config={...environment}){
  const fixture=erpAssistantFixture(config);
  t.after(()=>fixture.close());
  const load=(path)=>fixture.load(new URL('../app/'+path+'.ts',import.meta.url));
  return {fixture,settingsRoute:load('api/erp-assistant/settings/route'),chatRoute:load('api/erp-assistant/route'),runtime:load('server/erp-assistant-runtime')};
}
test('the owner controls the shared choice and every available model and reasoning reaches only the selected remote transport',async t=>{
  const {settingsRoute,chatRoute,runtime}=setup(t);
  const initial=await settingsRoute.GET(request(settings));
  assert.equal(initial.status,200);
  assert.match(initial.headers.get('Cache-Control'),/no-store/);
  const result=await initial.json();
  assert.deepEqual(result.selected,{provider:'deepseek',model:'deepseek-flash',reasoning:'high'});
  assert.equal(result.providers.length,2);
  assert.ok(result.providers.every(provider=>provider.available&&provider.models.length>=2));
  assert.doesNotMatch(JSON.stringify(result),/api_key|sk-proj|https?:|BPA_ERP/i);
  let count=0,current;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const payload=JSON.parse(options.body),deep=current.provider==='deepseek';
    assert.equal(url,deep?'https://api.deepseek.com/responses':'https://api.openai.com/v1/responses');
    assert.equal(options.headers.Authorization,'Bearer '+environment[deep?'BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY':'BPA_ERP_ASSISTANT_OPENAI_API_KEY']);
    assert.equal(payload.model,current.model);
    assert.deepEqual(payload.reasoning,{effort:current.reasoning});
    const envelope={model:current.model,reasoning:{effort:current.reasoning},store:false,service_tier:deep?'default':'fast'};
    count++;
    return new Response('data: '+JSON.stringify({type:'response.completed',response:{...envelope,output:[],status:'completed'}})+'\n\n',
      {headers:{'Content-Type':'text/event-stream'}});
  });
  for(const provider of result.providers)for(const model of provider.models)for(const reasoning of model.reasoning){
    current={provider:provider.id,model:model.id,reasoning};
    assert.deepEqual((await (await settingsRoute.PUT(request(settings,'PUT',current))).json()).selected,current);
    assert.deepEqual((await (await settingsRoute.GET(request(settings))).json()).selected,current);
    const status=await (await chatRoute.GET(request(chat))).json();
    assert.equal(status.provider,current.provider);
    const selected=await runtime.selectedAssistantProvider();
    const before=count;
    const run=selected.respond({question:'آزمایشی',tools:[{name:'erp_search',description:'ERP',parameters:{type:'object'}}],
      toolBudget:1,signal:new AbortController().signal,beforeModelRequest:async()=>{}});
    assert.equal((await run.next()).done,true);
    assert.equal(count,before+1);
  }

});
test('ordinary accounts and other administrators cannot see or change settings, and chat ignores their legacy choices',async t=>{
  const {fixture,settingsRoute,chatRoute}=setup(t);
  fixture.sql.exec(`UPDATE factory_users SET role_title='ممیز جامع سامانه' WHERE id='other';
    INSERT INTO erp_assistant_preferences(owner_user_id,provider,model,reasoning) VALUES
      ('other','openai','gpt-6.2-sol','high'),('usr-abdoli','openai','gpt-6.2-astra','low')`);
  const chosen={provider:'openai',model:'gpt-6.2-astra',reasoning:'medium'};
  for(const session of ['SYN-planner','SYN-other']){
    assert.equal((await (await chatRoute.GET(request(chat,'GET',undefined,session))).json()).provider,'deepseek');
    for(const response of [
      await settingsRoute.GET(request(settings,'GET',undefined,session)),
      await settingsRoute.PUT(request(settings,'PUT',chosen,session)),
    ]){
      assert.equal(response.status,403);
      const body=await response.json();
      assert.equal(body.error.code,'ACCESS_DENIED');
      assert.deepEqual(Object.keys(body),['error']);
    }
  }
  assert.equal((await settingsRoute.PUT(request(settings,'PUT',chosen))).status,200);
  for(const session of ['SYN-owner','SYN-planner','SYN-other']){
    assert.equal((await (await chatRoute.GET(request(chat,'GET',undefined,session))).json()).provider,'openai');
  }
  assert.equal(fixture.sql.prepare('SELECT model FROM erp_assistant_preferences WHERE owner_user_id=?').get('other').model,'gpt-6.2-sol');
});
test('settings rejects invalid tuples, extra authority, unavailable projects and foreign writes',async t=>{
  const config={...environment};
  const {settingsRoute,chatRoute}=setup(t,config);
  const selected={provider:'openai',model:'gpt-6.2-sol',reasoning:'high'};
  assert.equal((await settingsRoute.PUT(request(settings,'PUT',selected))).status,200);
  for(const bad of [{...selected,model:'deepseek-flash'},{...selected,reasoning:'none'},{...selected,userId:'other'},null,
    {provider:'custom',model:'https://elsewhere.test',reasoning:'low'}]){
    assert.equal((await settingsRoute.PUT(request(settings,'PUT',bad))).status,400);
  }
  assert.equal((await settingsRoute.GET(request(settings,'GET',undefined,'missing'))).status,401);
  assert.equal((await settingsRoute.PUT(request(settings,'PUT',selected,'SYN-owner','https://outside.test'))).status,403);
  assert.equal((await settingsRoute.PUT(request(settings,'PUT','x'.repeat(1100)))).status,413);
  delete config.BPA_ERP_ASSISTANT_OPENAI_API_KEY;
  const disabled=await (await settingsRoute.GET(request(settings))).json();
  assert.deepEqual(disabled.selected,selected);
  assert.equal(disabled.providers.find(p=>p.id==='openai').available,false);
  assert.deepEqual(await (await chatRoute.GET(request(chat))).json(),{available:false});
  assert.equal((await settingsRoute.PUT(request(settings,'PUT',selected))).status,503);
  assert.equal((await settingsRoute.PUT(request(settings,'PUT',{provider:'deepseek',model:'deepseek-flash',reasoning:'low'}))).status,200);
  assert.equal((await (await chatRoute.GET(request(chat))).json()).provider,'deepseek');
});
test('the planner chat POST dispatches with the owner choice and never falls back to another provider on rejection',async t=>{
  const {settingsRoute,chatRoute}=setup(t);
  const selected={provider:'openai',model:'gpt-6.2-astra',reasoning:'low'};
  assert.equal((await settingsRoute.PUT(request(settings,'PUT',selected))).status,200);
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const payload=JSON.parse(options.body);
    calls.push({url,model:payload.model,reasoning:payload.reasoning.effort});
    return new Response(null,{status:429});
  });
  const result=await chatRoute.POST(request(chat,'POST',{
    mode:'auto',requestId:crypto.randomUUID(),question:'برنامه تولید این هفته را بررسی کن',
  },'SYN-planner'));
  const frames=(await result.text()).trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(frames.at(-1).error.code,'PROVIDER_QUOTA');
  assert.deepEqual(calls,[{url:'https://api.openai.com/v1/responses',model:selected.model,reasoning:selected.reasoning}]);
});
