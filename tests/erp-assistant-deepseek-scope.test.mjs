import assert from 'node:assert/strict';
import test from 'node:test';
import XLSX from 'xlsx-js-style';
import { erpAssistantFixture,seedAssistantFinishedGoods } from './fixtures/erp-assistant-data.mjs';

function events(output, delta = '') {
  const descriptor = { model:'deepseek-flash',reasoning:{effort:'high'},service_tier:'default',store:false };
  const frames = [
    {type:'response.created',response:{...descriptor,status:'in_progress'}},
    ...(delta ? [{type:'response.output_text.delta',delta}] : []),
    {type:'response.completed',response:{...descriptor,status:'completed',output}},
  ];
  return new Response(frames.map(frame => 'data: '+JSON.stringify(frame)+'\n\n').join(''),{
    headers:{'content-type':'text/event-stream'},
  });
}

// A presentation pass may choose among server-verified facts. It performs no reads.
function presentFacts(body) {
  assert.equal(body.tool_choice,'none');
  const userTurns=body.input.filter(item=>item.role==='user');
  const {facts}=JSON.parse(userTurns[0].content);
  assert.ok(Array.isArray(facts) && facts.length);
  const focus=facts.filter(item=>item.fact).map(item=>item.index);
  return events([],JSON.stringify({style:'direct',focus}));
}

test('DeepSeek isolates non-ERP questions between a real stock report and its file',async t=>{
  const fixture = erpAssistantFixture({});
  t.after(()=>fixture.close());
  seedAssistantFinishedGoods(fixture);
  const load = name => fixture.load(new URL('../app/'+name+'.ts',import.meta.url));
  const history=load('server/erp-assistant-history');
  const {createDeepSeekResponsesProvider}=load('server/erp-assistant-deepseek');
  const calls=[];
  const provider=createDeepSeekResponsesProvider('sk-'+'c'.repeat(32),{fetcher:async(url,init)=>{
    assert.equal(new URL(url).origin,'https://api.deepseek.com');
    const body=JSON.parse(init.body);
    if(!body.tools.length)return presentFacts(body);
    const question=body.input.filter(item=>item.role==='user').at(-1).content[0].text;
    if(question==='چرا؟'){
      const context=body.input.filter(item=>item.role==='user').at(-2);
      assert.deepEqual(JSON.parse(context.content),{tool:'finished_goods_stock_snapshot',args:{product:'BPD-10'}});
      assert.ok(!body.input.some(item=>item.role==='assistant'));
    }
    const result=body.input.find(item=>item.type==='function_call_output');
    calls.push({question,round:result?2:1});
    if (result) {
      assert.equal(JSON.parse(result.output).data.productCode,'BPD-10');
      return events([{type:'message',role:'assistant',content:[{type:'output_text',text:'UNSUPPORTED-SUM-787'}]}],'UNSUPPORTED-SUM-787');
    }
    assert.equal(body.tool_choice,'auto');
    const weather=question.includes('هوا');
    if (weather) {
      assert.ok(!body.tools.some(tool=>tool.name==='previous_report_subject'));
      assert.doesNotMatch(body.input[0].content,/نوبت قبل همین گفتگو یک گزارش ERP بود/);
      assert.equal(body.input.filter(item=>item.role==='user').length,1);
      assert.ok(!body.input.some(item=>item.role==='assistant'||item.type==='function_call_output'));
    }
    const name=weather?'no_erp_evidence':'finished_goods_stock_snapshot';
    assert.ok(body.tools.some(tool=>tool.name===name));
    return events([{type:'function_call',name,call_id:'test-'+calls.length,arguments:weather?{}:{product:'BPD-10',...(question==='چرا؟'?{finishesQuestion:true}:{})}}]);
  }});
  const gateway=load('server/erp-assistant-response').createErpAssistantRoutes(provider,{reserve:async()=>{}},undefined,{
    begin:history.beginAssistantTurn,complete:history.completeAssistantTurn,fail:history.failAssistantTurn,
    previousReport:history.readAssistantPreviousReport,
  });
  const origin='http://synthetic.invalid';
  const ask=async question=>{
    const response=await gateway.POST(new Request(origin+'/api/erp-assistant',{method:'POST',
      headers:{origin,cookie:'bpa_session=SYN-other','content-type':'application/json'},
      body:JSON.stringify({question,mode:'auto',requestId:crypto.randomUUID()}),
    }));
    assert.equal(response.status,200);
    return (await response.text()).trim().split('\n').map(JSON.parse);
  };
  const stock='موجودی محصول نهایی تروکار ۱۰ دوقلو چقدر است؟';
  const first=await ask(stock);
  assert.match(JSON.stringify(first),/BPD-10/);
  assert.doesNotMatch(JSON.stringify(first),/UNSUPPORTED/);
  const weather=await ask('هوا فردا چطور است؟');
  assert.deepEqual(weather.map(frame=>frame.type),['delta','done']);
  assert.match(weather[0].text,/کدام موضوع/);
  assert.doesNotMatch(weather[0].text,/پیدا نشد/);
  assert.doesNotMatch(JSON.stringify(weather),/BPD-10|تروکار|UNSUPPORTED/);
  const invalidFile=await ask('excelle bede ino');
  assert.ok(!invalidFile.some(frame=>frame.type==='artifact'));
  const second=await ask(stock);
  assert.match(JSON.stringify(second),/BPD-10/);
  fixture.sql.prepare("UPDATE inventory_items SET current_qty=17 WHERE id='FIN-ITEM'").run();
  const why=await ask('چرا؟');
  assert.match(JSON.stringify(why),/BPD-10/);
  assert.match(why.find(frame=>frame.type==='delta').text,/۱۷ عدد/);
  assert.match(JSON.stringify(why),/دلیل این وضعیت در داده/);
  const file=(await ask('excelle bede ino')).find(frame=>frame.type==='artifact')?.artifact;
  assert.equal(file?.format,'xlsx');
  const download=await load('api/erp-assistant/export/route').GET(new Request(origin+file.href,{
    headers:{origin,cookie:'bpa_session=SYN-other'},
  }));
  assert.equal(download.status,200);
  const book=XLSX.read(await download.arrayBuffer(),{type:'array'});
  assert.match(JSON.stringify(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1})),/BPD-10/);
  assert.deepEqual(calls.map(call=>call.round),[1,1,1,1]);
});

test('one tool flag cannot finish a compound request before both real sources return',async t=>{
  const fixture=erpAssistantFixture({});
  t.after(()=>fixture.close());
  const load=name=>fixture.load(new URL('../app/server/'+name+'.ts',import.meta.url));
  let calls=0;
  const provider=load('erp-assistant-deepseek').createDeepSeekResponsesProvider('sk-'+'c'.repeat(32),{fetcher:async(url,init)=>{
    const payload=JSON.parse(init.body);
    if(!payload.tools.length)return presentFacts(payload);
    const plan=calls++===0;
    const name=plan?'monthly_production_shortages':'injection_weekly_holds';
    if(calls>2)throw Error('Unexpected generation after both reads');
    assert.ok(payload.tools.find(tool=>tool.name===name).parameters.properties.finishesQuestion);
    return events([{type:'function_call',name,call_id:'call-'+calls,arguments:plan
      ?{planCode:'AP-DEMO-09',finishesQuestion:true}
      :{weekDate:'1405/09/01',finishesQuestion:true}}]);
  }});
  const gateway=load('erp-assistant-response').createErpAssistantRoutes(provider,{reserve:async()=>{}});
  const origin='http://synthetic.invalid';
  const response=await gateway.POST(new Request(origin+'/api/erp-assistant',{method:'POST',
    headers:{origin,cookie:'bpa_session=SYN-planner','content-type':'application/json'},
    body:JSON.stringify({question:'کسری برنامه AP-DEMO-09 و علت توقف تزریق هفته را بگو',mode:'auto'})
  }));
  assert.equal(response.status,200);
  const frames=(await response.text()).trim().split('\n').map(JSON.parse);
  assert.equal(frames.at(-1).type,'done');
  assert.equal(frames.filter(f=>f.type==='source').length,2);
  assert.match(frames.find(f=>f.type==='delta').text,/کسری قطعی/);
  assert.equal(calls,2);
});

test('a purchase result marked finished still waits for the requested production report',async t=>{
  const fixture=erpAssistantFixture({});
  t.after(()=>fixture.close());
  fixture.sql.exec("UPDATE user_permission_overrides SET can_view=1 WHERE user_id='usr-abdoli' AND view_id='purchase'");
  const load=name=>fixture.load(new URL('../app/server/'+name+'.ts',import.meta.url));
  let calls=0;
  const provider=load('erp-assistant-deepseek').createDeepSeekResponsesProvider('sk-'+'c'.repeat(32),{fetcher:async(url,init)=>{
    const body=JSON.parse(init.body);
    if(!body.tools.length)return presentFacts(body);
    const purchase=calls++===0;
    const name=purchase?'open_purchase_requests':'operational_report';
    assert.ok(body.tools.some(tool=>tool.name===name),'registered and authorized reader '+name);
    assert.ok(calls<=2);
    return events([{type:'function_call',name,call_id:'order-'+calls,
      arguments:purchase?{finishesQuestion:true}:{resource:'production-plans',filters:{planCode:'AP-DEMO-09-R1'},finishesQuestion:true}}]);
  }});
  const gateway=load('erp-assistant-response').createErpAssistantRoutes(provider,{reserve:async()=>{}});
  const origin='http://synthetic.invalid';
  const response=await gateway.POST(new Request(origin+'/api/erp-assistant',{method:'POST',
    headers:{origin,cookie:'bpa_session=SYN-planner','content-type':'application/json'},
    body:JSON.stringify({question:'درخواست‌های خرید و برنامه تولید AP-DEMO-09-R1 را بگو',mode:'auto'})
  }));
  const frames=(await response.text()).trim().split('\n').map(JSON.parse);
  assert.equal(frames.at(-1).type,'done',JSON.stringify(frames));
  assert.equal(frames.filter(f=>f.type==='source').length,2);
  assert.match(frames.find(frame=>frame.type==='delta').text,/AP-DEMO-09/);
  assert.equal(calls,2);
});
