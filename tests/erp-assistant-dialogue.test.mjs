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

test('report feedback reroutes a blank decline, explains refreshed evidence, and never swaps numbers or invents a cause',async t=>{
  const first='Tolide azar';
  const complaint='In alan che jvbie?';
  const shorter='فقط نکته اصلی رو بگو';
  const later='این توضیحش رو عوض کن';
  const why='پس دلیلش به نظرت چه بوده؟';
  const weather='آب‌وهوای فردا چطوره؟';
  const thread=crypto.randomUUID();
  let rewrites=0;
  let originalPresentations=0;
  let correctedMiss=false;
  const {f,ask}=setup(t,body=>{
    const messages=body.input.filter(entry=>entry.role==='user');
    const question=messages.at(-1).content[0].text;
    if(question===weather) {
      assert.equal(messages.length,1);
      assert.doesNotMatch(JSON.stringify(body.input),/محصول آزمایشی|۱۴ عدد سالم|۷ قطعهٔ سالم/);
      if(body.tools.length)return call('no_erp_evidence',{general:'new'});
      const text='برای وضعیت فردا پیش‌بینی زندهٔ هوا لازم است.';
      return eventStream([{type:'message',role:'assistant',content:[{type:'output_text',text}]}],text);
    }
    if(!body.tools.length){
      assert.equal(body.tool_choice,'none');
      assert.equal(messages.length,2);
      const outline=JSON.parse(messages[0].content);
      const facts=outline.facts.map(row=>row.fact).join('\n');
      assert.match(facts,/۱۴ عدد سالم/);
      assert.match(facts,/۷ قطعهٔ سالم/);
      assert.doesNotMatch(facts,/PRIVATE|function_call/);
      if(!outline.previousReportRevision) {
        originalPresentations++;
        const focus=outline.facts.filter(entry=>entry.fact).map(entry=>entry.index);
        return eventStream([],JSON.stringify({style:'direct',focus}));
      }
      rewrites++;
      const text=question===later?'در کلین‌روم ۷ عدد سالم به علت خاموشی خط تولید شد.':
        JSON.stringify({style:question===shorter?'short':'clarify',focus:[0],...(question===why && {explanation:'cause'})});
      return eventStream([{type:'message',role:'assistant',content:[{type:'output_text',text}]}],text);
    }
    const last=body.input.filter(r=>r.type==='function_call_output').at(-1);
    if(question===first)return call('operational_report',{resource:'reports/production',filters:{month:'آذر ۱۴۰۵'},finishesQuestion:true});
    assert.match(body.input[0].content,/نوبت قبل همین گفتگو یک گزارش ERP بود/);
    if(question===complaint&&!last)return call('no_erp_evidence',{});
    if(last && JSON.parse(last.output).data.status==='REPORT_CONTEXT_AVAILABLE')correctedMiss=true;
    if(!last||JSON.parse(last.output).data.status==='REPORT_CONTEXT_AVAILABLE')return call('previous_report_subject',{intent:'revise'});
    const prior=JSON.parse(JSON.parse(last.output).data.selector);
    assert.deepEqual(prior,{resource:'reports/production',filters:{from:'1405/09/01',to:'1405/09/30'}});
    return call('operational_report',{...prior,finishesQuestion:true});
  });
  const role=f.sql.prepare("SELECT role_title FROM factory_users WHERE id='usr-milad-zamani'").get().role_title;
  const grant=f.sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES (?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1');
  for(const scope of ['forms','reports'])grant.run('revise-'+scope,role,scope);
  const row=f.sql.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,
    total_count,accepted_count,repaired_count,created_by_user_id,created_by_name) VALUES (?,?,'SYN-PLAN','SYN-AP','TEST',?,'1405/09/01',?,?,0,'outside','PRIVATE')`);
  row.run('prod','production','محصول آزمایشی',14,14);
  row.run('injected','injection','قطعه آزمایشی',7,7);
  const original=await ask(first,'SYN-owner',thread);
  assert.match(original,/۱۴ عدد سالم/);
  const correction=await ask(complaint,'SYN-owner',thread);
  assert.match(correction,/مقدار تولید کلین‌روم از جمع محصول سالم و تعمیری/);
  assert.match(correction,/۱۴ عدد سالم/);
  assert.doesNotMatch(correction,/پیدا نشد|قطعه آزمایشی/);
  assert.ok(correctedMiss);
  const brief=await ask(shorter,'SYN-owner',thread);
  assert.ok(brief.length<correction.length);
  assert.match(brief,/۱۴ عدد سالم/);
  const malicious=await ask(later,'SYN-owner',thread);
  assert.doesNotMatch(malicious,/در کلین‌روم ۷|خاموشی/);
  assert.match(malicious,/۱۴ عدد سالم/);
  assert.match(malicious,/۷ قطعهٔ سالم/);
  const cause=await ask(why,'SYN-owner',thread);
  assert.match(cause,/مقدارها به‌تنهایی نمی‌شود علت را تعیین کرد/);
  assert.doesNotMatch(cause,/خاموشی/);
  const independent=await ask(weather,'SYN-owner',thread);
  assert.match(independent,/پیش‌بینی زنده/);
  assert.doesNotMatch(independent,/کلین‌روم|تزریق/);
  assert.equal(originalPresentations,1);
  assert.equal(rewrites,4);
});

test('general table summaries label example values and tell the reader when there are more rows', t=>{
  const {load}=setup(t,()=>{throw Error('unexpected network')});
  const result=load('erp-assistant-evidence').assistantEvidenceText([{tool:'workspace_report',presentation:{operation:'summary'},
    data:{title:'فهرست کالا',columns:[{key:'name',label:'نام'},{key:'quantity',label:'مقدار',type:'number'},{key:'unit',label:'واحد'}],
      rows:[{name:'کالای آزمایشی',quantity:0,unit:'عدد'}],count:4}}]);
  assert.match(result,/۴ ردیف/);
  assert.match(result,/مقدار ۰ · واحد عدد/);
  assert.match(result,/چند ردیف نمونه/);
});
