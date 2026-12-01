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

test('DeepSeek required-tool contract isolates non-ERP questions between a real stock report and its file',async t=>{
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
    const question=body.input.filter(item=>item.role==='user').at(-1).content[0].text;
    const result=body.input.find(item=>item.type==='function_call_output');
    calls.push({question,round:result?2:1});
    if (result) {
      assert.equal(JSON.parse(result.output).data.productCode,'BPD-10');
      return events([{type:'message',role:'assistant',content:[{type:'output_text',text:'UNSUPPORTED-SUM-787'}]}],'UNSUPPORTED-SUM-787');
    }
    assert.equal(body.tool_choice,'required');
    const weather=question.includes('هوا');
    if (weather) {
      assert.equal(body.input.filter(item=>item.role==='user').length,1);
      assert.ok(!body.input.some(item=>item.role==='assistant'||item.type==='function_call_output'));
    }
    const name=weather?'no_erp_evidence':'finished_goods_stock_snapshot';
    assert.ok(body.tools.some(tool=>tool.name===name));
    return events([{type:'function_call',name,call_id:'test-'+calls.length,arguments:weather?{}:{product:'BPD-10'}}]);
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
  assert.match(weather[0].text,/اطلاعاتی برای این پرسش پیدا نشد/);
  assert.doesNotMatch(JSON.stringify(weather),/BPD-10|تروکار|UNSUPPORTED/);
  const invalidFile=await ask('excelle bede ino');
  assert.ok(!invalidFile.some(frame=>frame.type==='artifact'));
  const second=await ask(stock);
  assert.match(JSON.stringify(second),/BPD-10/);
  const file=(await ask('excelle bede ino')).find(frame=>frame.type==='artifact')?.artifact;
  assert.equal(file?.format,'xlsx');
  const download=await load('api/erp-assistant/export/route').GET(new Request(origin+file.href,{
    headers:{origin,cookie:'bpa_session=SYN-other'},
  }));
  assert.equal(download.status,200);
  const book=XLSX.read(await download.arrayBuffer(),{type:'array'});
  assert.match(JSON.stringify(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1})),/BPD-10/);
  assert.deepEqual(calls.map(call=>call.round),[1,2,1,1,2]);
});
