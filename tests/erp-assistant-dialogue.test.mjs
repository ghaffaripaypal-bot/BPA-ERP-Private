import assert from 'node:assert/strict';
import test from 'node:test';
import { erpAssistantFixture } from './fixtures/erp-assistant-data.mjs';

const origin='http://synthetic.invalid';
function eventStream(output,delta=''){
  const config={model:'deepseek-flash',reasoning:{effort:'high'},store:false,status:'completed',output};
  const frames=[
    {type:'response.created',response:{...config,status:'in_progress'}},
    ...(delta?[{type:'response.output_text.delta',delta}]:[]),
    {type:'response.completed',response:config},
  ];
  return new Response(frames.map(f=>'data: '+JSON.stringify(f)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}});
}
const call=(name,args)=>eventStream([{type:'function_call',name,call_id:'test-'+crypto.randomUUID(),arguments:args}]);
function setup(t,respond) {
  const f=erpAssistantFixture({});
  t.after(()=>f.close());
  const load=(name)=>f.load(new URL('../app/server/'+name+'.ts',import.meta.url));
  const history=load('erp-assistant-history');
  const provider=load('erp-assistant-deepseek').createDeepSeekResponsesProvider('sk-'+'c'.repeat(32),{
    fetcher:async(_url,init)=>respond(JSON.parse(init.body)),
  });
  const gateway=load('erp-assistant-response').createErpAssistantRoutes(provider,{reserve:async()=>{}},undefined,{
    begin:history.beginAssistantTurn,complete:history.completeAssistantTurn,fail:history.failAssistantTurn,
    previousSubject:history.readAssistantPreviousSubject,previousReport:history.readAssistantPreviousReport,
  });
  const askFrames=async(question,session='SYN-owner',conversationId='default')=>{
    const response=await gateway.POST(new Request(origin+'/api/erp-assistant',{method:'POST',
      headers:{origin,cookie:'bpa_session='+session,'content-type':'application/json'},
      body:JSON.stringify({question,mode:'auto',requestId:crypto.randomUUID(),conversationId})}));
    assert.equal(response.status,200);
    const frames=(await response.text()).trim().split('\n').map(JSON.parse);
    assert.equal(frames.at(-1)?.type,'done',JSON.stringify(frames));
    return frames;
  };
  const ask=async(...args)=>(await askFrames(...args)).filter(f=>f.type==='delta').map(f=>f.text).join('');
  return {f,load,ask,askFrames};
}

test('Finglish report metrics use the whole authorized table and the previous selector can be requested on demand',async t=>{
  let step=0;
  const {f,ask}=setup(t,body=>{
    assert.equal(body.tools.find(x=>x.name==='operational_report').parameters.properties.presentation.type,'object');
    if(++step===2){
      assert.equal(body.input.length,2);
      return call('previous_report_subject',{});
    }
    const result=body.input.find(r=>r.type==='function_call_output');
    if(step===3){
      const stored=JSON.parse(JSON.parse(result.output).data.selector);
      assert.equal(stored.resource,'reports/production');
      assert.deepEqual(stored.filters,{from:'1405/08/01',to:'1405/08/10'});
      assert.doesNotMatch(result.output,/محصول نمونه|تعداد پذیرفته/);
    }
    return call('operational_report',{resource:'reports/production',filters:{from:'1405/08/01',to:'1405/08/10'},
      presentation:{operation:step===1?'sum':'maximum',column:'acceptedCount'},finishesQuestion:true});
  });
  const role=f.sql.prepare("SELECT role_title FROM factory_users WHERE id='usr-milad-zamani'").get().role_title;
  const grant=f.sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES (?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1');
  for(const scope of ['forms','reports'])grant.run('dialogue-'+scope,role,scope);
  const insert=f.sql.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,
    total_count,accepted_count,created_by_user_id,created_by_name) VALUES (?,'production','PLAN','AP-TEST','DT1',?,?,30,?,'outside','خصوصی')`);
  for(let i=1;i<=10;i++)insert.run('test-'+i,'محصول نمونه '+i,'1405/08/'+String(i).padStart(2,'0'),i);
  const total=await ask('tolid in baze chandta ghabool shod?');
  assert.match(total,/تعداد پذیرفته.*۵۵/);
  assert.doesNotMatch(total,/تعمیری|ردیف‌های گزارش نمایش|محصول نمونه|خصوصی/);
  const highest=await ask('kodoom bishtare?');
  assert.match(highest,/بیشترین تعداد پذیرفته.*۱۰/);
  assert.match(highest,/محصول نمونه 10/);
  assert.equal(step,3);
});

test('novel conceptual ERP questions receive a separate history-free explanation and vague requests get one clarification',async t=>{
  let step=0;
  const {ask}=setup(t,body=>{
    const question=body.input.filter(x=>x.role==='user').at(-1).content[0].text;
    ++step;
    if(!body.tools.length){
      assert.equal(body.tool_choice,'none');
      assert.equal(body.input.length,2);
      assert.equal(body.input[0].role,'developer');
      assert.doesNotMatch(JSON.stringify(body.input),/reader|function_call|BPD/);
      const text='زمان تکت، آهنگ لازم تولید برای پاسخ به تقاضاست.';
      return eventStream([{type:'message',role:'assistant',content:[{type:'output_text',text}]}],text);
    }
    return question.includes('تکت') ?call('no_erp_evidence',{explain:true}):call('no_erp_evidence',{clarify:'period'});
  });
  assert.match(await ask('زمان تکت رو به زبون ساده توضیح بده'),/آهنگ لازم تولید/);
  assert.equal(step,2);
  assert.match(await ask('یه گزارش می‌خوام'),/چه بازه‌ای/);
  assert.equal(step,3);
});

test('empty counts, partial reads, ambiguous columns, mixed units and missing values stay distinct', t=>{
  const {load}=setup(t,()=>{throw Error('unexpected network')});
  const evidence=load('erp-assistant-evidence').assistantEvidenceText;
  const tool='operational_report';
  const columns=[{key:'quantity',label:'مقدار',type:'number'},{key:'unit',label:'واحد'}];
  const render=(rows,presentation,other={})=>evidence([{tool,data:{columns,rows,...other},presentation}]);
  assert.match(render([],{operation:'countRows'}),/۰ ردیف/);
  assert.match(render([{quantity:3,unit:'عدد'}],{operation:'maximum',column:'quantity'},{count:2}),/همهٔ ردیف/);
  assert.match(render([{quantity:3,unit:'عدد'},{quantity:2,unit:'گرم'}],{operation:'sum',column:'quantity'}),/واحد ردیف/);
  assert.match(render([{quantity:null,unit:'عدد'}],{operation:'minimum',column:'quantity'}),/ثبت نشده/);
  assert.match(render([{quantity:3,unit:'عدد'}],{operation:'sum',column:'fabricated-field'}),/کدام ستون/);
});

test('a planner cannot use the educational channel to answer an operational question', async t=>{
  let calls=0;
  const {ask}=setup(t,body=>{
    ++calls;
    assert.ok(body.tools.length);
    return call('no_erp_evidence',{explain:true});
  });
  const result=await ask('مقدار تولید دیروز چیه؟');
  assert.match(result,/بررسی دادهٔ واقعی/);
  assert.equal(calls,1);
});

test('the model can choose a fresh filtered spreadsheet, export either previous format by meaning and show the report again without another file',async t=>{
  const firstDay='1405/08/01', secondDay='1405/08/02';
  const base=(day)=>({resource:'reports/production',filters:{from:day,to:day},finishesQuestion:true});
  const first='چند تا قبول شد؟';
  const noKeywordFile='میشه اون رو جوری بدی که روی کاغذ درست دربیاد؟';
  const both='دوتاشو کنار هم لازم دارم، مرسی';
  const newFiltered='واسه دیروز جوری می‌خوام که روی ستون‌ها فرمول بذارم';
  const show='gozaresh bede';
  let staleAttempt=false;
  const {f,askFrames}=setup(t,body=>{
    const question=body.input.filter(x=>x.role==='user').at(-1).content[0].text;
    const tool=body.tools.find(x=>x.name==='export_previous_report');
    assert.deepEqual(tool.parameters.properties.outputFormats.items.enum,['xlsx','pdf']);
    const previous=body.input.find(r=>r.type==='function_call_output');
    if(question===show){
      if(!previous)return call('previous_report_subject',{});
      const selection=JSON.parse(JSON.parse(previous.output).data.selector);
      return call('operational_report',{...selection,outputFormats:[],finishesQuestion:true});
    }
    if(question===first)return call('operational_report',base(firstDay));
    if(question===noKeywordFile)return call('export_previous_report',{outputFormats:['pdf']});
    if(question===both) {
      assert.match(body.input[0].content,/سؤال قبلی دستیار درخواست انتخاب قالب/);
      return call('export_previous_report',{outputFormats:['pdf','xlsx']});
    }
    if(question===newFiltered){
      if(!previous){staleAttempt=true;return call('export_previous_report',{outputFormats:['xlsx']});}
      assert.equal(JSON.parse(previous.output).data.status,'NEW_SELECTION_REQUIRED');
      return call('operational_report',{...base(secondDay),outputFormats:['xlsx']});
    }
    throw Error('unexpected question');
  });
  const role=f.sql.prepare("SELECT role_title FROM factory_users WHERE id='usr-milad-zamani'").get().role_title;
  for(const scope of ['forms','reports']){
    f.sql.prepare('INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view) VALUES (?,?,?,1)').run('sem-'+scope,role,scope);
    for(const action of ['export','print'])f.sql.prepare("INSERT OR REPLACE INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES ('role',?,?,?,1)").run(role,scope,action);
  }
  const insert=f.sql.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,total_count,accepted_count,created_by_user_id,created_by_name)
    VALUES (?,'production','PLAN','AP-TEST','DT1',?,?,30,15,'outside','نمونه')`);
  insert.run('one','محصول اولیه',firstDay);
  insert.run('two','محصول جدید',secondDay);
  const links=frames=>frames.filter(x=>x.type==='artifact').map(x=>x.artifact.format);
  assert.deepEqual(links(await askFrames(first)),[]);
  assert.deepEqual(links(await askFrames(noKeywordFile)),['pdf']);
  let visible=await askFrames(show);
  assert.deepEqual(links(visible),[]);
  assert.match(JSON.stringify(visible),/محصول اولیه/);
  const choice=await askFrames('فایلشو بده');
  assert.match(JSON.stringify(choice),/اکسل، PDF یا هر دو/);
  assert.deepEqual(links(await askFrames(both)),['xlsx','pdf']);
  const fresh=await askFrames(newFiltered);
  assert.ok(staleAttempt);
  assert.deepEqual(links(fresh),['xlsx']);
  assert.match(JSON.stringify(fresh),/محصول جدید/);
  assert.doesNotMatch(JSON.stringify(fresh),/محصول اولیه/);
  visible=await askFrames(show,'SYN-owner',crypto.randomUUID());
  assert.deepEqual(links(visible),[]);
  assert.match(JSON.stringify(visible),/کدام گزارش/);
});
