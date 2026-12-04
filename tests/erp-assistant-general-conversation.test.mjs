import assert from 'node:assert/strict';
import test from 'node:test';
import {erpAssistantFixture, assistantDemoActors} from './fixtures/erp-assistant-data.mjs';

const origin='https://synthetic.invalid';

function modelResponse(id, body, text, action) {
  const output=action ? [{
    type:'function_call',name:'no_erp_evidence',call_id:'test-'+crypto.randomUUID(),
    arguments:id==='openai' ? JSON.stringify(action) : action,
  }] : [];
  const response={model:body.model,reasoning:body.reasoning,store:false,
    ...(id==='openai' && {service_tier:'fast'}),status:'completed',output};
  const events=[{type:'response.created',response:{...response,status:'in_progress'}},
    ...(text?[{type:'response.output_text.delta',delta:text}]:[]),
    {type:'response.completed',response}];
  return new Response(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),
    {headers:{'content-type':'text/event-stream'}});
}

for(const id of ['deepseek','openai']) {
  test(id+' keeps the tool-selected everyday reply path isolated from operational reports',async t=>{
    const f=erpAssistantFixture({});
    t.after(()=>f.close());
    const load=name=>f.load(new URL('../app/server/'+name+'.ts',import.meta.url));
    const history=load('erp-assistant-history');
    const thread=crypto.randomUUID();
    let isolatedCalls=0;
    const fetcher=async (_url, init)=>{
      const body=JSON.parse(init.body);
      const question=body.input.at(-1).content[0].text;
      if(body.tools.length){
        assert.ok(body.tools.find(tool=>tool.name==='no_erp_evidence').parameters.properties.general);
        assert.doesNotMatch(JSON.stringify(body.input),/TEST-GENERAL-SECRET|TEST-UNREADABLE/);
        if(question.includes('کوتاه') || question.includes('یه مثال')){
          assert.equal(body.tools.some(tool=>tool.name==='previous_report_subject'),false);
          const preceding=body.input.filter(item=>item.role==='assistant').map(item=>item.content);
          assert.deepEqual(preceding,question.includes('کوتاه') ? ['پاسخ آزمایشی عمومی'] : ['پاسخ آزمایشی عمومی','پاسخ کوتاه آزمایشی']);
          // A planner can decline ERP reads without selecting a general sub-option.
          return question.includes('کوتاه') ? modelResponse(id,body,'',{}) : modelResponse(id,body,'');
        }
        return modelResponse(id,body,'',{general:question.includes('ساده‌تر')?'continue':'new'});
      }
      assert.equal(body.tool_choice,'none');
      assert.doesNotMatch(JSON.stringify(body.input),/TEST-UNREADABLE|function_call_output|report_selector/);
      isolatedCalls++;
      if(question.includes('کوتاه')){
        assert.equal(body.input.length,4);
        assert.match(body.input[2].content,/پاسخ آزمایشی عمومی/);
        return modelResponse(id,body,'پاسخ کوتاه آزمایشی');
      }
      if(question.includes('یه مثال')){
        assert.deepEqual(body.input.filter(item=>item.role==='assistant').map(item=>item.content),
          ['پاسخ آزمایشی عمومی','پاسخ کوتاه آزمایشی']);
        return modelResponse(id,body,'مثال آزمایشی');
      }
      assert.equal(body.input.length,2);
      return modelResponse(id,body,'پاسخ آزمایشی عمومی');
    };
    const provider=id==='deepseek'
      ? load('erp-assistant-deepseek').createDeepSeekResponsesProvider('sk-'+'c'.repeat(32),{fetcher})
      : load('erp-assistant-openai').createOpenAIResponsesProvider({apiKey:'sk-proj-TEST-GENERAL-SYNTHETIC'},{fetcher});
    const route=load('erp-assistant-response').createErpAssistantRoutes(provider,{reserve:async()=>{}},undefined,{
      begin:history.beginAssistantTurn,complete:history.completeAssistantTurn,fail:history.failAssistantTurn,
      previousDialogue:history.readAssistantPreviousDialogue,previousSubject:history.readAssistantPreviousSubject,previousReport:history.readAssistantPreviousReport,
    });
    async function ask(question, conversationId=thread, session='SYN-owner'){
      const res=await route.POST(new Request(origin+'/api/erp-assistant',{method:'POST',
        headers:{origin,cookie:'bpa_session='+session,'content-type':'application/json'},
        body:JSON.stringify({question,conversationId,requestId:crypto.randomUUID(),mode:'auto'})}));
      const frames=(await res.text()).trim().split('\n').map(JSON.parse);
      assert.equal(frames.at(-1).type,'done',JSON.stringify(frames));
      return frames.filter(frame=>frame.type==='delta').map(frame=>frame.text).join('');
    }
    assert.equal(await ask('این جمله رو صمیمی‌تر بنویس: فردا تماس می‌گیرم.'),'پاسخ آزمایشی عمومی');
    assert.equal(await ask('کوتاه‌ترش کن'),'پاسخ کوتاه آزمایشی');
    assert.equal(await ask('یه مثال ازش بزن'),'مثال آزمایشی');
    assert.match(await ask('ساده‌تر بگو',crypto.randomUUID()),/کدام متن/);
    assert.match(await ask('ساده‌تر بگو',thread,assistantDemoActors.planner),/کدام متن/);
    const callsBefore=isolatedCalls;
    assert.doesNotMatch(await ask('موجودی انبار شرکت چقدره؟'),/پاسخ آزمایشی عمومی/);
    const last=f.sql.prepare("SELECT request_id FROM erp_assistant_turns WHERE conversation_id=? ORDER BY turn_no DESC LIMIT 1").get(thread);
    // A report or a legacy unmarked answer cannot supply ordinary dialogue context.
    f.sql.prepare("UPDATE erp_assistant_turns SET answer='TEST-UNREADABLE' WHERE request_id=?").run(last.request_id);
    assert.match(await ask('ساده‌تر بگو'),/کدام متن/);
    assert.equal(isolatedCalls,callsBefore);
  });
}
