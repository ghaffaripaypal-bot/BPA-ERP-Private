import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { erpAssistantFixture, assistantDemoActors } from './fixtures/erp-assistant-data.mjs';

const origin = 'http://synthetic.invalid';
const url = origin + '/api/erp-assistant';
const planCall = { name: 'monthly_production_shortages', args: { planCode: 'AP-DEMO-09' } };
const weeklyCall = { name: 'injection_weekly_holds', args: { weekDate: '۱۴۰۵/۰۹/۱۴' } };

function setup(t, environment) {
  const fixture = erpAssistantFixture(environment);
  t.after(() => fixture.close());
  const { createErpAssistantRoutes: actualRoutes, AssistantIssue } = fixture.load(new URL('../app/server/erp-assistant-response.ts', import.meta.url));
  const createErpAssistantRoutes = provider => actualRoutes(provider, { reserve: async () => {} });
  return { fixture, createErpAssistantRoutes, actualRoutes, AssistantIssue };
}

function request({ method = 'POST', actor = 'planner', body = { question: 'کسری برنامهٔ آزمایشی چیست؟' },
  requestOrigin = origin, signal } = {}) {
  const headers = new Headers({ 'Content-Type': 'application/json', Origin: requestOrigin });
  if (actor) headers.set('Cookie', 'bpa_session=' + assistantDemoActors[actor]);
  return new Request(url, { method, headers, body: method === 'POST' ? JSON.stringify(body) : undefined, signal });
}

async function frames(response) {
  assert.match(response.headers.get('content-type'), /^application\/x-ndjson/);
  return (await response.text()).split('\n').filter(Boolean).map(line => JSON.parse(line));
}

test('the default route stays unavailable even with a valid synthetic planner', async t => {
  const { fixture } = setup(t);
  const { GET, POST } = fixture.load(new URL('../app/api/erp-assistant/route.ts', import.meta.url));
  assert.deepEqual(await (await GET(request({ method: 'GET' }))).json(), { available: false });
  assert.equal((await POST(request())).status, 503);
});

test('real auth, same-origin and closed input prevent provider start before a valid request', async t => {
  const { createErpAssistantRoutes } = setup(t);
  let starts = 0;
  const handlers = createErpAssistantRoutes({ respond() { starts++; throw Error('UNEXPECTED_PROVIDER_START'); } });
  for (const [options, status] of [
    [{ actor: null }, 401],
    [{ actor: 'expired' }, 401],
    [{ requestOrigin: 'http://external.invalid' }, 403],
    [{ body: { question: 'برنامه؟', userId: 'planner' } }, 400],
    [{ body: { question: ' ' } }, 400],
    [{ body: { question: 'ک' + 'ا'.repeat(4500) } }, 413],
  ]) {
    const candidate = request(options);
    const rejected = await handlers.POST(candidate);
    if (status === 401) assert.equal(candidate.bodyUsed, false, 'Authenticate before reading the request body');
    assert.equal(rejected.status, status, JSON.stringify(options).slice(0,90));
    assert.ok((await rejected.json()).error.code);
  }
  assert.deepEqual(await (await handlers.GET(request({ method: 'GET', actor:'limited' }))).json(), { available:true });
  assert.deepEqual(await (await handlers.GET(request({ method: 'GET' }))).json(), { available:true });
  assert.equal(starts, 0);
  const restricted = createErpAssistantRoutes({async *respond({tools}) {
    assert.ok(!tools.some(tool=>tool.name===planCall.name));
    yield {type:'tool',...planCall};
  }});
  assert.equal((await frames(await restricted.POST(request({actor:'limited'})))).at(-1).error.code,'ACCESS_DENIED');
});

test('stream reads both current ERP tools and keeps provider text and authentic sources separate', async t => {
  const { fixture, createErpAssistantRoutes } = setup(t);
  const snapshot = fixture.sql.prepare('SELECT id,current_qty FROM inventory_items ORDER BY id').all();
  const handled = createErpAssistantRoutes({
    async *respond({ question, tools }) {
      assert.equal(question, 'کسری برنامهٔ آزمایشی چیست؟');
      assert.ok([weeklyCall.name,planCall.name].every(name=>tools.some(tool=>tool.name===name)));
      assert.ok(!tools.find(tool=>tool.name==='sensitive_report')?.parameters.properties.dataset.enum.includes('finance_ledger'));
      const weekly = yield { type: 'tool', ...weeklyCall };
      assert.equal(weekly.data.totalHeld, 1);
      assert.equal(weekly.data.held[0].partName, 'قطعهٔ نمونه');
      const monthly = yield { type: 'tool', ...planCall };
      assert.equal(monthly.data.plans[0].complete, false);
      assert.ok(monthly.data.plans[0].reasons.some(reason => reason.code === 'current-bom-estimate'));
      assert.equal(monthly.data.plans[0].batchCode, 'AP-DEMO-09');
      assert.deepEqual(Object.keys(monthly).sort(), ['data','tool']);
      yield { type: 'delta', text: 'یک ردیف برنامه' };
      yield { type: 'delta', text: ' به بررسی BOM نیاز دارد.' };
    },
  });
  const response = await handled.POST(request());
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const result = await frames(response);
  assert.deepEqual(result.map(frame => frame.type), ['source','source','delta','done']);
  assert.deepEqual(result.filter(frame => frame.type === 'source').map(frame => frame.source.href),
    ['/?view=material-needs&planning=suggestion','/?view=plan']);
  for (const { source } of result.filter(frame => frame.type === 'source')) {
    assert.equal(new Date(source.readAt).toISOString(), source.readAt);
  }
  assert.deepEqual(fixture.sql.prepare('SELECT id,current_qty FROM inventory_items ORDER BY id').all(),snapshot);
  assert.ok(fixture.queries.every(query => /^\s*(SELECT|PRAGMA)\b/i.test(query)));
});

test('a bounded report completes even when the provider splits it into many text fragments', async t => {
  const {createErpAssistantRoutes}=setup(t);
  const fragment='گزارش؛ ';
  const count=1000;
  const handlers=createErpAssistantRoutes({async *respond() {
    const report=yield {type:'tool',...planCall};
    assert.equal(report.data.totalPlans,1);
    for(let index=0;index<count;index++)yield {type:'delta',text:fragment};
  }});
  const response=await handlers.POST(request({body:{mode:'auto',question:'گزارش کسری برنامه AP-DEMO-09 را بگو'}}));
  const body=await response.text();
  const result=body.trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(result.at(-1),{type:'done',mode:'erp'});
  assert.equal(result[0].type,'source');
  assert.match(result.find(frame=>frame.type==='delta').text,/کسری قطعی/);
  assert.doesNotMatch(body,/گزارش؛/);
  assert.ok(Buffer.byteLength(body)<64*1024);
});

test('one composer routes general chat and grounded ERP without trusting a user-selected scope', async t => {
  const { createErpAssistantRoutes } = setup(t);
  const seen = [];
  const handlers = createErpAssistantRoutes({
    async *respond({ question, tools, allowGeneral }) {
      seen.push({ question, tools: tools.map(tool => tool.name), allowGeneral });
      if (question.includes('کسری')) {
        const report = yield { type: 'tool', ...planCall };
        assert.equal(report.data.plans[0].batchCode, 'AP-DEMO-09');
      }
      yield { type: 'delta', text: 'پاسخ نمونه' };
    },
  });
  for (const actor of ['limited','planner']) {
    const general = await frames(await handlers.POST(request({ actor, body: { mode: 'auto', question: 'سلام، خوبی؟' } })));
    assert.match(general[0].text,/کدام موضوع/);
    assert.doesNotMatch(general[0].text,/پیدا نشد/);
    assert.deepEqual(general.at(-1),{type:'done',mode:'erp'});
    assert.doesNotMatch(JSON.stringify(general),/پاسخ نمونه/);
    assert.equal(seen.at(-1).question, 'سلام، خوبی؟');
    assert.equal(seen.at(-1).allowGeneral, false);
    assert.equal(seen.at(-1).tools.includes(planCall.name), actor === 'planner');
  }
  const report = await frames(await handlers.POST(request({ body: { mode: 'auto', question: 'کسری برنامه AP-DEMO-09 را بگو' } })));
  assert.deepEqual(report.map(frame => frame.type), ['source', 'delta', 'done']);
  assert.deepEqual(report.at(-1), { type: 'done', mode: 'erp' });
  assert.equal(seen.at(-1).allowGeneral, false);
});

test('an auto Finglish inventory export never returns unsupported figures or a made-up artifact', async t => {
  const { createErpAssistantRoutes } = setup(t);
  const handlers = createErpAssistantRoutes({
    async *respond({ allowGeneral }) {
      assert.equal(allowGeneral, false);
      yield { type: 'delta', text: 'UNTRUSTED_STOCK_9999 /made-up.xlsx' };
    },
  });
  const response = await handlers.POST(request({ body: { mode: 'auto', question: 'Mojoodie 10 e doghuloro excell kon bede ba tarikh tolidash' } }));
  const result = await frames(response);
  assert.deepEqual(result.map(frame => frame.type), ['delta', 'done']);
  assert.match(result[0].text, /موجودی|گزارش/);
  assert.doesNotMatch(JSON.stringify(result), /UNTRUSTED_STOCK|made-up/);
});

test('a revoked grant during response stops output, and bogus model results never become link or text', async t => {
  const { fixture, createErpAssistantRoutes } = setup(t);
  const handler = createErpAssistantRoutes({
    async *respond() {
      yield { type: 'tool', ...planCall };
      fixture.sql.prepare("UPDATE role_permissions SET can_view=0 WHERE view_id='material-needs' AND role_title=?").run('مسئول برنامه‌ریزی');
      await wait(1100);
      yield { type: 'delta', text: 'LATE_PRIVATE_RESULT' };
    },
  });
  const result = await frames(await handler.POST(request()));
  assert.deepEqual(result.map(frame => frame.type), ['source','error']);
  assert.equal(result.at(-1).error.code,'ACCESS_DENIED');
  assert.ok(!JSON.stringify(result).includes('LATE_PRIVATE_RESULT'));
  const subsequent=await handler.POST(request());
  if (subsequent.status===200) assert.equal((await frames(subsequent)).at(-1).error.code,'ACCESS_DENIED');
  else assert.equal(subsequent.status,403);
});

test('unlisted tool, unsupported answer and provider failure close safely without raw errors', async t => {
  const { createErpAssistantRoutes } = setup(t);
  const modes = [
    { code:'TOOL_NOT_ALLOWED', async *respond(){ yield { type:'tool',name:'unknown_report',args:{} }; } },
    { code:'DATA_REQUIRED', async *respond(){ yield { type:'delta',text:'NO_SOURCE_FACT' }; } },
    { code:'ASSISTANT_UNAVAILABLE', respond(){ throw Error('PRIVATE_PROVIDER_DETAIL'); } },
  ];
  for(const {code,respond} of modes){
    const result=await frames(await createErpAssistantRoutes({respond}).POST(request()));
    assert.deepEqual(result.map(frame=>frame.type),['error']);
    assert.equal(result[0].error.code,code);
    assert.ok(!/PRIVATE_PROVIDER_DETAIL|NO_SOURCE_FACT/.test(JSON.stringify(result)));
  }
});

test('the generator performs at most five real reads with discovery enabled', async t => {
  const { createErpAssistantRoutes } = setup(t);
  let received = 0;
  const handler = createErpAssistantRoutes({
    async *respond({toolBudget}) {
      assert.equal(toolBudget,5);
      for (let i=0;i<6;i++) {
        yield { type:'tool',...planCall };
        received++;
      }
    },
  });
  const result=await frames(await handler.POST(request()));
  assert.equal(received,5);
  assert.equal(result.at(-1).error.code,'TOOL_LIMIT');
});

test('cancelling the stream aborts provider work', async t => {
  const { createErpAssistantRoutes } = setup(t);
  let observed;
  const handler = createErpAssistantRoutes({
    async *respond({signal}) {
      observed = signal;
      yield { type:'tool',...planCall };
      yield { type:'delta',text:'یک بخش از پاسخ' };
    },
  });
  const stream = (await handler.POST(request())).body.getReader();
  const first = await stream.read();
  assert.equal(JSON.parse(new TextDecoder().decode(first.value)).type,'source');
  await stream.cancel();
  assert.equal(observed?.aborted,true);
});


test('a disconnect aborts model startup but waits for the in-flight local usage reservation before completion', async t => {
  const { actualRoutes } = setup(t);
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  let settled = false;
  let cancelled = false;
  let modelStarted = false;
  let modelSignal;
  const routes = actualRoutes({
    async *respond({ beforeModelRequest, signal }) {
      modelSignal = signal;
      await beforeModelRequest();
      modelStarted = true;
      yield { type: 'delta', text: 'UNEXPECTED_MODEL_START' };
    },
  }, {
    async reserve() {
      started.resolve();
      await release.promise;
      settled = true;
    },
  });
  const reader = (await routes.POST(request())).body.getReader();
  const first = reader.read();
  await started.promise;
  const cancelledRead = reader.cancel().then(() => { cancelled = true; });
  try {
    await wait(25);
    assert.equal(modelSignal.aborted, true);
    assert.equal(cancelled, false);
    assert.equal(modelStarted, false);
  } finally {
    release.resolve();
    await cancelledRead;
  }
  assert.equal(settled, true);
  assert.equal((await first).done, true);
  assert.equal(modelStarted, false);
});

test('native report and private-area terms ground auto requests without equipping plain explanations', t => {
  const { fixture } = setup(t);
  const intent = fixture.load(new URL('../app/server/erp-assistant-intent.ts', import.meta.url));
  for (const question of [
    'وضعیت آخرین بازرسی کنترل کیفیت فورسپس ۲۳', 'نتیجه‌های کنترل کیفیت امروز',
    'فهرست عدم انطباق‌ها', 'ارسال‌های استریل این هفته', 'نقش‌های عملیاتی',
    'بچ‌های بسته‌بندی امروز', 'رهگیری لات', 'دفتر گردش حساب را نشان بده',
    'تعاریف پایهٔ محصولات', 'مرخصی این ماه', 'گفت‌وگوی سازمانی من',
  ]) assert.equal(intent.assistantNeedsExactReport(question), true, question);
  for (const question of ['کنترل کیفیت چیست؟', 'گردش حساب یعنی چه؟', 'سلام، احوالت چطوره؟']) {
    assert.equal(intent.assistantNeedsExactReport(question), false, question);
  }
  for (const question of ['همین گزارش رو PDF بده', 'اکسلش کن', 'همین گزارش رو PDF و اکسل بده', 'export the same report as PDF', 'Hamino pdf o excell bede']) {
    assert.equal(intent.assistantRequestsPreviousReport(question), true, question);
  }
  for (const question of ['اکسل موجودی انبار', 'همین گزارش رو برای انبار دیگر PDF بده', 'یه راهنما دربارهٔ این گزارش PDF بنویس', 'Hamino pdf o excell baraye anbare PACK bede']) {
    assert.equal(intent.assistantRequestsPreviousReport(question), false, question);
  }
  for (const question of ['موجودی انبار محصول نهایی سایز ۱۰', 'موجودی WH-FP لات L-1', 'Excell az mojoodie mahsool nahai Forceps 23 bede']) {
    assert.equal(intent.assistantWarehouseInventory(question), null, question);
  }
});

function stockOnlyScope(fixture) {
  for(const view of ['warehouse','warehouse:stock']){
    fixture.sql.prepare(
      'INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES(?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1',
    ).run('CHAT-'+view,'نقش بدون مجوز برنامه',view);
  }
  fixture.sql.exec(`
    INSERT INTO warehouses(id,code,name) VALUES ('chat-store','WH-CHAT-STORE','انبار نمونه'),('chat-other','WH-CHAT-OTHER','انبار دیگر نمونه');
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view)
      VALUES ('chat-grant','chat-store','other',1),('chat-other-grant','chat-other','other',1);
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number)
      VALUES ('chat-stock','chat-store','C','قطعهٔ نمونه','عدد',9,'PRIVATE-SYNTHETIC-LOT');
  `);
}

const stockCall={name:'warehouse_stock_overview',args:{warehouseCode:'WH-CHAT-STORE',itemCode:'ET014'}};

test('warehouse-only users run a real read without exposing private lot data', async t=>{
  const {fixture,createErpAssistantRoutes}=setup(t);
  stockOnlyScope(fixture);
  const gateway=createErpAssistantRoutes({
    async *respond({tools}) {
      assert.ok([stockCall.name,'erp_search','warehouse_stock_summary'].every(name=>tools.some(tool=>tool.name===name)));
      const search=tools.find(tool=>tool.name==='erp_search');
      const kinds=search.parameters.properties.kinds.items.enum;
      assert.ok(['stock-items','warehouses'].every(kind=>kinds.includes(kind)));
      assert.ok(!kinds.includes('products') && !kinds.includes('finance-accounts'));
      const result=yield {type:'tool',...stockCall};
      assert.equal(result.data.onHand,9);
      assert.doesNotMatch(JSON.stringify(result),/PRIVATE-SYNTHETIC-LOT/);
      yield {type:'delta',text:'موجودی ثبت‌شده ۹ عدد است.'};
    },
  });
  const output=await frames(await gateway.POST(request({actor:'limited'})));
  assert.deepEqual(output.map(frame=>frame.type),['source','delta','done']);
  assert.match(output[0].source.href,/view=warehouse&section=stock/);
});

test('removing one warehouse ACL after source read prevents transfer before provider resume', async t=>{
  const {fixture,createErpAssistantRoutes}=setup(t);
  stockOnlyScope(fixture);
  let transferred=false;
  const gateway=createErpAssistantRoutes({
    async *respond() {
      yield {type:'tool',...stockCall};
      transferred=true;
      yield {type:'delta',text:'AFTER_REVOKE'};
    },
  });
  const stream=(await gateway.POST(request({actor:'limited'}))).body.getReader();
  const decoder=new TextDecoder();
  const source=JSON.parse(decoder.decode((await stream.read()).value));
  assert.equal(source.type,'source');
  fixture.sql.exec("DELETE FROM warehouse_user_access WHERE id='chat-grant'");
  const denied=JSON.parse(decoder.decode((await stream.read()).value));
  assert.equal(denied.error.code,'ACCESS_DENIED');
  assert.equal(transferred,false);
  await stream.cancel();
  assert.deepEqual(await (await gateway.GET(request({actor:'limited',method:'GET'}))).json(),{available:true});
});

test('unavailable or rejected usage reservation prevents paid model dispatch', async t=>{
  const {actualRoutes,AssistantIssue}=setup(t);
  let started=0;
  const provider={
    async *respond({beforeModelRequest}) {
      await beforeModelRequest();
      started++;
      yield {type:'tool',...weeklyCall};
    },
  };
  const disabled=actualRoutes(provider);
  assert.deepEqual(await (await disabled.GET(request({method:'GET'}))).json(),{available:false});
  assert.equal((await disabled.POST(request())).status,503);
  const gateway=actualRoutes(provider,{async reserve(){throw new AssistantIssue('ASSISTANT_SHARED_LIMIT');}});
  const output=await frames(await gateway.POST(request()));
  assert.equal(output[0].error.code,'ASSISTANT_SHARED_LIMIT');
  assert.equal(started,0);
});

test('a stalled model response times out and delivers no private output', async t=>{
  const {actualRoutes}=setup(t);
  const gateway=actualRoutes({
    async *respond({signal}) {
      await wait(30000,undefined,{signal});
      yield {type:'delta',text:'LATE_PROVIDER_BODY'};
    },
  },{reserve:async()=>{}},250);
  const output=await frames(await gateway.POST(request()));
  assert.deepEqual(output.map(frame=>frame.type),['error']);
  assert.equal(output[0].error.code,'TIMEOUT');
  assert.doesNotMatch(JSON.stringify(output),/LATE_PROVIDER_BODY/);
});

test('provider progress renews the idle budget while blank heartbeats keep a quiet answer open', async t=>{
  const {actualRoutes}=setup(t);
  const gateway=actualRoutes({
    async *respond({signal,onProgress}) {
      for (let step=0; step<5; step++) {
        await wait(60,undefined,{signal});
        onProgress();
      }
      yield {type:'delta',text:'پاسخ کامل پس از ادامهٔ پردازش'};
    },
  },{reserve:async()=>{}},1500,undefined,{providerIdle:180,heartbeat:40});
  const response=await gateway.POST(request({body:{mode:'chat',question:'سلام'}}));
  const reader=response.body.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value),'\n');
  const body=await new Response(new ReadableStream({
    async pull(controller) {
      const {value,done}=await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
  })).text();
  assert.deepEqual(body.split('\n').filter(Boolean).map(JSON.parse),[
    {type:'delta',text:'می‌خوای کدام موضوع را بررسی کنم یا کدام بخش جواب قبلی را بیشتر توضیح بدهم؟'},{type:'done',mode:'erp'},
  ]);
});

test('heartbeats never save a stalled provider or extend the entire response deadline', async t=>{
  const {actualRoutes}=setup(t);
  for (const continues of [false,true]) {
    let stopped=false;
    const gateway=actualRoutes({
      // eslint-disable-next-line require-yield -- This provider reports progress without emitting answer frames.
      async *respond({signal,onProgress}) {
        try {
          while (true) {
            await wait(60,undefined,{signal});
            if (continues) onProgress();
          }
        } finally { stopped=signal.aborted; }
      },
    },{reserve:async()=>{}},continues?420:1500,undefined,{providerIdle:continues?300:180,heartbeat:35});
    const response=await gateway.POST(request({body:{mode:'chat',question:'سلام'}}));
    const result=await frames(response);
    assert.deepEqual(result.map(frame=>frame.type),['error']);
    assert.equal(result[0].error.code,'TIMEOUT');
    assert.equal(stopped,true);
  }
});

function memoryHistory() {
  const turns=new Map();
  const started=[];
  const seenImages=[];
  const previous=[
    {question:'پرسش گزارش قبلی',answer:'PRIVATE-OLD-ERP-REPORT',hadImage:false,hasSources:true,mode:'erp'},
    {question:'پرسش تصویر قبلی',answer:'PRIVATE-OLD-IMAGE',hadImage:true,hasSources:false,mode:'chat'},
    {question:'پرسش عمومی قبلی',answer:'پاسخ عمومی قبلی',hadImage:false,hasSources:false,mode:'chat'},
  ];
  const store={
    async begin(owner,input){
      started.push({owner,input});
      const key=owner+':'+input.requestId;
      const found=turns.get(key);
      if(found?.status==='complete')return {status:'replay',turn:found};
      if(found?.status==='failed')return {status:'failed'};
      turns.set(key,{...input,conversationId:input.conversationId||'default',createdAt:new Date().toISOString(),status:'pending',sources:[],image:null});
      return {status:'claimed',history:previous};
    },
    async complete(owner,id,output){
      const found=turns.get(owner+':'+id);
      if(found?.status!=='pending')return false;
      Object.assign(found,output,{status:'complete'});
      return true;
    },
    async fail(owner,id){
      const found=turns.get(owner+':'+id);
      if(found?.status==='pending')found.status='failed';
    },
    async readImage(owner,id){
      seenImages.push({owner,id});
      return owner==='usr-abdoli'?{contentType:'image/png',bytes:new Uint8Array([137,80,78,71])}:null;
    },
  };
  return {store,turns,started,seenImages};
}

test('external photo and document chat stop before persistence, provider and usage',async t=>{
  const {actualRoutes}=setup(t);
  const {store,started,seenImages}=memoryHistory();
  let called=0;
  const gateway=actualRoutes({respond(){called++;throw Error('unexpected provider');}}, {reserve:async()=>{called++;}},undefined,store);
  const requestId=crypto.randomUUID();
  for (const mode of ['chat','auto','erp']) {
    const response=await gateway.POST(request({body:{mode,question:'این فایل را بخوان',requestId,imageId:requestId}}));
    assert.equal(response.status,400);
    assert.equal((await response.json()).error.code,'EXTERNAL_FILE_DISABLED');
  }
  assert.equal(called,0);
  assert.deepEqual([started,seenImages],[[],[]]);
});

test('ERP mode uses fresh source and prior question context only; an unrelated image reference is rejected', async t=>{
  const {actualRoutes}=setup(t);
  const {store,started}=memoryHistory();
  const gateway=actualRoutes({
    async *respond({context,tools,allowGeneral}) {
      assert.equal(allowGeneral,false);
      assert.deepEqual(context,[]);
      assert.ok(tools.some(tool=>tool.name===planCall.name));
      const result=yield {type:'tool',...planCall};
      yield {type:'delta',text:'ردیف‌های فعلی '+result.data.totalPlans};
    },
  },{reserve:async()=>{}},undefined,store);
  const requestId=crypto.randomUUID();
  const rejected=await gateway.POST(request({body:{question:'گزارش برنامه',requestId,imageId:crypto.randomUUID()}}));
  assert.equal(rejected.status,400);
  assert.equal(started.length,0);
  const result=await frames(await gateway.POST(request({body:{question:'گزارش برنامه',requestId,mode:'erp'}})));
  assert.deepEqual(result.map(frame=>frame.type),['source','delta','done']);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE-OLD/);
});

test('cancelling a history-backed response before its first read closes the pending turn', async t=>{
  const {actualRoutes}=setup(t);
  const {store,turns}=memoryHistory();
  let called=0;
  const gateway=actualRoutes({
    async *respond() {
      called++;
      yield {type:'delta',text:'نمونه'};
    },
  },{reserve:async()=>{}},undefined,store);
  const requestId=crypto.randomUUID();
  const response=await gateway.POST(request({body:{question:'پرسش معمولی',requestId,mode:'chat'}}));
  assert.equal(response.status,200);
  await response.body.cancel();
  assert.equal(turns.get('usr-abdoli:'+requestId).status,'failed');
  assert.equal(called,0);
});

test('saved task replay checks assignment again after the first frame without using the provider', async t=>{
  const {fixture,actualRoutes}=setup(t);
  fixture.sql.exec(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES('DEMO-TASK-ROOT','مسئول برنامه‌ریزی','dashboard',1,0,0,0),
      ('DEMO-TASK-VIEW','مسئول برنامه‌ریزی','dashboard:tasks',1,0,0,0)
    ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1;
    INSERT INTO tasks(id,title,assignee_user_id,created_by_user_id,created_by_name)
      VALUES('SYN-TASK-1','آزمایشی','usr-abdoli','usr-abdoli','آزمایشی');`);
  const {store,turns}=memoryHistory();
  const begin=store.begin;
  store.begin=async (...args)=>{
    const claim=await begin(...args);
    return claim.status==='replay' ? {...claim,requiredTaskIds:claim.turn.requiredTaskIds} : claim;
  };
  let charged=0;
  let started=0;
  const handlers=actualRoutes({
    async *respond({beforeModelRequest}){
      await beforeModelRequest();
      started++;
      const report=yield {type:'tool',name:'my_open_tasks',args:{}};
      assert.deepEqual(report.data.tasks.map(row=>row.taskId),['SYN-TASK-1']);
      yield {type:'delta',text:'پاسخ آزمایشی وظیفه'};
    },
  },{reserve:async()=>{charged++;}},undefined,store);
  const requestId=crypto.randomUUID();
  const body={question:'وظایف باز من',requestId,mode:'erp'};
  assert.deepEqual((await frames(await handlers.POST(request({body})))).map(frame=>frame.type),['source','delta','done']);
  assert.deepEqual(turns.get('usr-abdoli:'+requestId).requiredTaskIds,['SYN-TASK-1']);

  const response=await handlers.POST(request({body}));
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  const first=await reader.read();
  assert.equal(JSON.parse(decoder.decode(first.value)).type,'source');
  fixture.sql.prepare("UPDATE tasks SET assignee_user_id='other' WHERE id=?").run('SYN-TASK-1');
  const revoked=JSON.parse(decoder.decode((await reader.read()).value));
  assert.deepEqual([revoked.type,revoked.error.code],['error','ACCESS_DENIED']);
  assert.equal((await reader.read()).done,true);
  assert.equal(started,1);
  assert.equal(charged,1);
});

test('a provider with obligatory tools can decline an unrelated follow-up without reading or echoing prior data',async t=>{
  const {actualRoutes}=setup(t);
  const {store}=memoryHistory();
  let asked=0;
  const gateway=actualRoutes({async *respond({tools,context}){
    asked++;
    assert.deepEqual(context,[]);
    assert.ok(tools.some(tool=>tool.name==='no_erp_evidence'));
    yield {type:'delta',text:'PRIVATE-OLD-ERP-REPORT'};
    yield {type:'tool',name:'no_erp_evidence',args:{}};
    assert.fail('declined question must not resume model');
  }},{reserve:async()=>{}},undefined,store);
  const output=await frames(await gateway.POST(request({body:{mode:'auto',requestId:crypto.randomUUID(),question:'هوای فردای تهران چطوره؟'}})));
  assert.deepEqual(output.map(frame=>frame.type),['delta','done']);
  assert.match(output[0].text,/کدام موضوع/);
  assert.doesNotMatch(output[0].text,/پیدا نشد/);
  assert.doesNotMatch(JSON.stringify(output),/PRIVATE|موجودی/);
  assert.equal(asked,1);
});

test('evidence distinguishes total rows from a clipped page and reports only recorded causes',t=>{
  const {fixture}=setup(t);
  const {assistantEvidenceText}=fixture.load(new URL('../app/server/erp-assistant-evidence.ts',import.meta.url));
  const table={tool:'sensitive_report',data:{title:'گزارش نمونه',columns:[{key:'sum',label:'مبلغ'}],
    rows:[{sum:0},{sum:null},{sum:20}],more:true}};
  const incomplete=assistantEvidenceText([table],'چرا؟');
  assert.match(incomplete,/حداقل ۳ ردیف/);
  assert.match(incomplete,/مبلغ ۰/);
  assert.match(incomplete,/دلیل این وضعیت در داده/);
  const counted=assistantEvidenceText([{...table,data:{...table.data,count:92,more:false}}],'چند ردیف؟');
  assert.match(counted,/۹۲ ردیف/);
  assert.match(counted,/بخشی از ردیف/);
  const ledger={tool:'sensitive_report',data:{columns:[{key:'credit',label:'پرداخت (ریال)',type:'number'}],rows:[{credit:20},{credit:30}]}};
  assert.match(assistantEvidenceText([ledger],'جمع پرداخت چقدره؟'),/مجموع پرداخت \(ریال\).*۵۰/);
  const clipped=assistantEvidenceText([{...ledger,data:{...ledger.data,more:true}}],'جمع پرداخت چقدره؟');
  assert.match(clipped,/تمام ردیف/);
  assert.doesNotMatch(clipped,/۵۰/);
  const units={tool:'operational_report',data:{columns:[{key:'quantity',label:'مقدار',type:'number'},{key:'unit',label:'واحد'}],
    rows:[{quantity:20,unit:'عدد'},{quantity:30,unit:'کیلوگرم'}]}};
  assert.match(assistantEvidenceText([units],'مجموع مقدار؟'),/جمع کل قابل تأیید نیست/);
  const held=assistantEvidenceText([{tool:weeklyCall.name,data:{held:[{reason:'کسری مواد اولیه'}],totalHeld:1,scheduledRows:0}}],'چرا؟');
  assert.match(held,/کسری مواد اولیه/);
  assert.doesNotMatch(held,/دلیل این وضعیت در داده/);
});

test('a follow-up with no authorized subject asks which report, and incomplete compound answers identify the missing source',async t=>{
  const {createErpAssistantRoutes}=setup(t);
  let dispatches=0;
  const gateway=createErpAssistantRoutes({async *respond(){dispatches++; yield {type:'tool',...planCall};}});
  const empty=await frames(await gateway.POST(request({body:{mode:'auto',question:'چقدر کم داریم؟'}})));
  assert.match(empty[0].text,/کدام گزارش/);
  assert.equal(dispatches,0);
  const partial=await frames(await gateway.POST(request({body:{mode:'auto',question:'کسری برنامه AP-DEMO-09 و درخواست کالا را بگو'}})));
  assert.match(partial.find(f=>f.type==='delta').text,/کسری قطعی/);
  assert.match(partial.find(f=>f.type==='delta').text,/برای بخش «درخواست کالا» دادهٔ تأییدشده/);
  assert.equal(dispatches,1);
});

test('explicit sections use the signed-in capability menu; empty rows, concepts and service failures keep their own meaning',async t=>{
  const {fixture,actualRoutes,AssistantIssue}=setup(t,{});
  const history=fixture.load(new URL('../app/server/erp-assistant-history.ts',import.meta.url));
  let calls=0;
  const gateway=actualRoutes({async *respond({question,tools}){
    calls++;
    if(question.includes('آزمون خطا'))throw new AssistantIssue('PROVIDER_QUOTA');
    if(question.includes('چیست')){yield {type:'tool',name:'no_erp_evidence',args:{}};return;}
    if(question.includes('کسری')){
      assert.ok(tools.some(tool=>tool.name===planCall.name));
      yield {type:'tool',...planCall};
      yield {type:'tool',name:'no_erp_evidence',args:{}};
      return;
    }
    assert.ok(tools.some(tool=>tool.name==='open_purchase_requests'));
    yield {type:'tool',name:'open_purchase_requests',args:{}};
  }},{reserve:async()=>{}},undefined,{begin:history.beginAssistantTurn,complete:history.completeAssistantTurn,fail:history.failAssistantTurn,previousReport:history.readAssistantPreviousReport});
  const ask=(actor,question)=>gateway.POST(request({actor,body:{question,mode:'auto',requestId:crypto.randomUUID()}})).then(frames);
  fixture.sql.exec("UPDATE user_permission_overrides SET can_view=1 WHERE user_id='usr-abdoli' AND view_id='purchase'");
  const denied='شما مجوز دسترسی به این بخش را ندارید.';
  for(const question of ['kharid ro begoo','چرا؟','همینو PDF بده']){
    const result=await ask('limited',question);
    assert.ok(result[0].text.includes(denied),JSON.stringify(result));assert.equal(result.at(-1).type,'done');
  }
  assert.equal(calls,0);
  const allowed=await ask('planner','درخواست‌های خرید را نشان بده');
  assert.equal(allowed.at(-1).type,'done',JSON.stringify(allowed));
  assert.ok(allowed.some(frame=>frame.type==='source'));
  assert.doesNotMatch(JSON.stringify(allowed),/مجوز دسترسی/);
  const mixed=await ask('planner','کسری برنامه AP-DEMO-09 و حقوق را نشان بده');
  const body=mixed.filter(row=>row.type==='delta').map(row=>row.text).join('');
  assert.equal(mixed.at(-1).type,'done',JSON.stringify(mixed)); assert.match(body,/AP-DEMO-09/); assert.match(body,/بخش «حقوق»/); assert.ok(body.includes(denied));
  const unsupported=await ask('planner','گزارش اضافه‌کاری را بده');
  assert.match(unsupported[0].text,/هنوز گزارش «اضافه‌کاری» را نمی‌خواند/);
  assert.doesNotMatch(unsupported[0].text,/مجوز|پیدا نشد/);
  const explanation=await ask('limited','حقوق چیست؟');assert.doesNotMatch(JSON.stringify(explanation),/مجوز دسترسی/);
  const error=await ask('planner','درخواست‌های خرید را برای آزمون خطا بخوان');
  assert.equal(error[0].error.code,'PROVIDER_QUOTA');
  await ask('planner','درخواست‌های خرید را نشان بده');
  const starts=calls;
  fixture.sql.exec("UPDATE user_permission_overrides SET can_view=0 WHERE user_id='usr-abdoli' AND view_id='purchase'");
  const followup=await ask('planner','چرا؟');
  assert.equal(followup[0].text,denied);
  assert.equal(calls,starts);
});

test('coverage treats the finance department as a task qualifier and not a separate finance report', async t=>{
  const {fixture}=setup(t);
  const {reportCoverage}=fixture.load(new URL('../app/server/erp-assistant-coverage.ts',import.meta.url));
  const tools=[{name:'my_open_tasks',parameters:{}}];
  assert.deepEqual(reportCoverage('وظایف واحد مالی را بده',tools).denied,[]);
  assert.deepEqual(reportCoverage('وظایف و گزارش بخش مالی را بده',tools).denied,['دفتر مالی']);
});
