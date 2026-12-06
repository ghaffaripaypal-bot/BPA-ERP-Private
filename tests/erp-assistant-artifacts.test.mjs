import assert from 'node:assert/strict';
import test from 'node:test';
import XLSX from 'xlsx-js-style';
import { erpAssistantFixture, finishedGoodsAssistantRole as role, seedAssistantFinishedGoods, seedAssistantGlobalRead, seedAssistantStageStock } from './fixtures/erp-assistant-data.mjs';

const origin = 'http://synthetic.invalid';
const prompt = 'Mojoodie 10 e doghuloro excell va pdf kon bede ba tarikh tolidash';

function fixture(t, provider, seed = seedAssistantFinishedGoods) {
  const f = erpAssistantFixture({});
  t.after(() => f.close());
  seed(f);
  const load = name => f.load(new URL('../'+name,import.meta.url));
  const turns = load('app/server/erp-assistant-history.ts');
  const { createErpAssistantRoutes } = load('app/server/erp-assistant-response.ts');
  let calls=0;
  const handlers = createErpAssistantRoutes({
    async *respond(input) {
      const {tools,allowGeneral,beforeModelRequest}=input;
      calls++;
      await beforeModelRequest();
      if (provider) {
        yield* provider(input);
        return;
      }
      assert.equal(allowGeneral,false);
      assert.ok(tools.some(tool=>tool.name==='finished_goods_stock_snapshot'));
      const actual = yield {type:'tool',name:'finished_goods_stock_snapshot',args:{product:'۱۰ دوقلو'}};
      assert.equal(actual.data.productCode,'BPD-10');
      assert.equal(actual.data.total,9);
      assert.equal(actual.data.dateCounts.missing,1);
      assert.doesNotMatch(JSON.stringify(actual),/LOT-SYNTHETIC-FILE|FIN-ITEM|fingerprint|accountId|attachments/);
      yield {type:'delta',text:'موجودی ثبت‌شدهٔ تروکار ۱۰ دوقلو ۹ عدد است.'};
    },
  }, {reserve:async()=>{}}, undefined, {
    begin:turns.beginAssistantTurn, complete:turns.completeAssistantTurn,
    fail:turns.failAssistantTurn, readImage:async()=>null, previousReport:turns.readAssistantPreviousReport,
  });
  const request=(path,session='SYN-other',init={})=>new Request(origin+path,{
    ...init,headers:{Origin:origin,...(session?{Cookie:'bpa_session='+session}:{}),...init.headers},
  });
  const post = (requestId=crypto.randomUUID(), question=prompt, {session='SYN-other',conversationId}={}) =>
    handlers.POST(request('/api/erp-assistant',session,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId,question,mode:'auto',conversationId}),
    }));
  return {...f,request,post,load,providerCalls:()=>calls};
}

async function frames(response) {
  assert.match(response.headers.get('content-type'), /^application\/x-ndjson/);
  return (await response.text()).trim().split('\n').map(JSON.parse);
}

test('Finglish report delivers server-linked XLSX/PDF and restores only opaque private metadata on replay',async t=>{
  const f=fixture(t),requestId=crypto.randomUUID();
  const result=await frames(await f.post(requestId));
  const files=result.filter(frame=>frame.type==='artifact').map(frame=>frame.artifact);
  assert.deepEqual(files.map(file=>file.format),['xlsx','pdf']);
  for(const file of files){
    assert.match(file.filename,new RegExp('BPD-10\\.'+file.format+'$'));
    assert.equal(new URL(file.href,origin).searchParams.get('turn'),requestId);
  }
  assert.deepEqual(result.at(-1),{type:'done',mode:'erp'});
  const stored=f.sql.prepare('SELECT sources FROM erp_assistant_turns WHERE request_id=?').get(requestId).sources;
  assert.doesNotMatch(stored,/LOT-SYNTHETIC-FILE|FIN-ITEM|"rows"/);
  assert.doesNotMatch(JSON.stringify(result),/fingerprint|accountId|warehouseIds/);
  const [{artifact:repeat}]= (await frames(await f.post(requestId))).filter(frame=>frame.type==='artifact');
  assert.equal(repeat.href,files[0].href);
  assert.equal(f.providerCalls(),1);

  const {GET,HEAD}=f.load('app/api/erp-assistant/export/route.ts');
  const preflight=await HEAD(f.request(files[1].href,'SYN-other',{method:'HEAD'}));
  assert.equal(preflight.status,204);
  assert.equal(await preflight.text(),'');
  const ok=await GET(f.request(files[0].href));
  assert.equal(ok.status,200);
  assert.equal(ok.headers.get('content-type'),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.match(ok.headers.get('content-disposition'),/^attachment;/);
  const workbook=XLSX.read(await ok.arrayBuffer(),{type:'array'});
  const rows=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{header:1});
  assert.ok(rows[0].includes('تاریخ تولید'));
  assert.equal(rows[1][rows[0].indexOf('موجودی فیزیکی')],9);
  const pdf=await GET(f.request(files[1].href));
  assert.equal(pdf.status,200);
  assert.equal(pdf.headers.get('content-type'),'application/pdf');
  assert.match(pdf.headers.get('content-disposition'),/^attachment;/);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  assert.equal((await GET(f.request(files[0].href,'SYN-owner'))).status,404);
  assert.equal((await GET(f.request(files[0].href,null))).status,401);
  assert.equal((await GET(f.request(files[0].href+'&path=https://external.invalid/'))).status,400);
});

test('changed stock or revoked delivery scope blocks old links and redacts the scoped answer when view is lost',async t=>{
  const f=fixture(t),requestId=crypto.randomUUID();
  const artifacts=(await frames(await f.post(requestId))).filter(frame=>frame.type==='artifact').map(frame=>frame.artifact);
  const [sheet,print]=artifacts;
  const {GET:download}=f.load('app/api/erp-assistant/export/route.ts');
  const {GET:history}=f.load('app/api/erp-assistant/history/route.ts');
  const readHistory=async()=> (await (await history(f.request('/api/erp-assistant/history'))).json()).turns[0];
  f.sql.prepare("DELETE FROM access_operation_grants WHERE subject_id=? AND scope='lot-traceability' AND action='export'").run(role);
  assert.equal((await download(f.request(sheet.href))).status,403);
  const retained=await readHistory();
  assert.equal(retained.redacted,undefined);
  assert.deepEqual(retained.artifacts.map(file=>file.format),['pdf']);
  f.sql.exec("UPDATE inventory_items SET current_qty=10 WHERE id='FIN-ITEM'");
  const drift=await download(f.request(print.href));
  assert.equal(drift.status,409);
  assert.equal((await drift.json()).error.code,'SNAPSHOT_CHANGED');
  f.sql.prepare("UPDATE role_permissions SET can_view=0 WHERE role_title=? AND view_id='lot-traceability'").run(role);
  assert.equal((await download(f.request(print.href))).status,403);
  const revoked=await readHistory();
  assert.equal(revoked.redacted,true);
  assert.equal(revoked.answer,null);
  assert.deepEqual(revoked.sources,[]);
  assert.equal(revoked.artifacts?.length??0,0);
  assert.equal((await f.post(requestId)).status,403);
  assert.equal(f.providerCalls(),1);
});


test('same-thread export uses only the latest saved read spec without another model call',async t=>{
  const f=fixture(t),conversationId=crypto.randomUUID();
  const opts={conversationId};
  const first=await frames(await f.post(crypto.randomUUID(),'موجودی تروکار ۱۰ دوقلو با تاریخ تولید',opts));
  assert.equal(first.filter(frame=>frame.type==='artifact').length,0);
  assert.deepEqual(first.at(-1),{type:'done',mode:'erp'});
  const nextId=crypto.randomUUID();
  const pdf=await frames(await f.post(nextId,'همین گزارش رو PDF بده',opts));
  const uploads=pdf.filter(frame=>frame.type==='artifact').map(frame=>frame.artifact);
  assert.deepEqual(uploads.map(file=>file.format),['pdf']);
  assert.equal(new URL(uploads[0].href,origin).searchParams.get('turn'),nextId);
  assert.deepEqual(pdf.at(-1),{type:'done',mode:'erp'});
  assert.deepEqual(await frames(await f.post(nextId,'همین گزارش رو PDF بده',opts)),pdf);
  const foreign=await frames(await f.post(crypto.randomUUID(),'اکسلش کن',{conversationId,session:'SYN-owner'}));
  const separate=await frames(await f.post(crypto.randomUUID(),'اکسلش کن',{conversationId:crypto.randomUUID()}));
  for (const denied of [foreign,separate]) {
    assert.deepEqual(denied.map(frame=>frame.type),['delta','done']);
    assert.match(denied[0].text,/نام گزارش/);
  }
  assert.equal(f.providerCalls(),1);

  f.sql.exec("UPDATE inventory_items SET current_qty=10 WHERE id='FIN-ITEM'");
  const outdated=await frames(await f.post(crypto.randomUUID(),'اکسلش کن',opts));
  assert.deepEqual(outdated.map(frame=>frame.type),['delta','done']);
  assert.match(outdated[0].text,/گزارش تازه/);
  const {HEAD}=f.load('app/api/erp-assistant/export/route.ts');
  const stale=await HEAD(f.request(uploads[0].href,'SYN-other',{method:'HEAD'}));
  assert.equal(stale.status,409);
  assert.equal(stale.headers.get('x-bpa-assistant-error'),'SNAPSHOT_CHANGED');
  assert.equal(f.providerCalls(),1);
});

test('this-to-Excel downloads the same inventory and identifies an unsupported preceding shortage report',async t=>{
  const f=fixture(t,async function* ({question}){
    assert.match(question,/کسری/);
    yield {type:'tool',name:'monthly_production_shortages',args:{planCode:'AP-DEMO-09'}};
  },seedAssistantGlobalRead);
  const plannerRole='مسئول برنامه‌ریزی';
  for (const view of ['warehouse','warehouse:stock']) {
    f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view)
      VALUES(?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`).run('FOLLOWUP-'+view,plannerRole,view);
    f.sql.prepare(`INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed)
      VALUES('role',?,?,'export',1)`).run(plannerRole,view);
  }
  f.sql.exec(`INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view)
    VALUES('FIN-PLANNER','FIN','usr-abdoli',1)`);
  const session='SYN-planner',conversationId=crypto.randomUUID();
  const ask=(question,options={})=>f.post(crypto.randomUUID(),question,{session,conversationId,...options}).then(frames);
  const excel='این را اکسل کن';
  const inventory=await ask('موجودی انبار محصول نهایی');
  const stockSource=inventory.find(frame=>frame.type==='source')?.source;
  assert.ok(stockSource, JSON.stringify(inventory));
  const exported=await ask(excel);
  assert.deepEqual(exported.find(frame=>frame.type==='source')?.source,stockSource,JSON.stringify(exported));
  const file=exported.find(frame=>frame.type==='artifact')?.artifact;
  assert.equal(file?.format,'xlsx',JSON.stringify(exported));
  const download=await f.load('app/api/erp-assistant/export/route.ts').GET(f.request(file.href,session));
  assert.equal(download.status,200);
  const book=XLSX.read(await download.arrayBuffer(),{type:'array'});
  const [header,...rows]=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1});
  assert.deepEqual([...new Set(rows.map(row=>row[header.indexOf('انبار')]))],['WH-FP']);
  assert.ok(rows.some(row=>row.includes('LOT-FIN-DEMO')&&row.includes(10)));
  assert.equal(f.providerCalls(),0);

  const shortage=await ask('کسری برنامه AP-DEMO-09 را نشان بده');
  assert.equal(shortage.find(frame=>frame.type==='source')?.source.href,'/?view=plan');
  assert.match(shortage.find(frame=>frame.type==='delta')?.text,/AP-DEMO-09.*کسری/s);
  const followup=await ask(excel);
  assert.deepEqual(followup.map(frame=>frame.type),['delta','done']);
  assert.equal(followup[0].text,'خروجی فایل برای این گزارش هنوز در دستیار در دسترس نیست.');
  assert.deepEqual(await ask(excel),followup);
  assert.deepEqual(await ask('دوباره این را اکسل کن'),followup);

  for (const options of [{conversationId:crypto.randomUUID()},{session:'SYN-owner'}]) {
    const unrelated=await ask(excel,options);
    assert.deepEqual(unrelated.map(frame=>frame.type),['delta','done']);
    assert.match(unrelated[0].text,/نام گزارش/);
  }
  const noStock=await ask('موجودی کالای ناموجود در انبار WH-FP چقدر است؟');
  assert.match(noStock[0].text,/پیدا نشد/);
  const afterUnrelated=await ask(excel);
  assert.deepEqual(afterUnrelated.map(frame=>frame.type),['delta','done']);
  assert.match(afterUnrelated[0].text,/نام گزارش/);

  const restricted={conversationId:crypto.randomUUID()};
  assert.ok((await ask('کسری برنامه AP-DEMO-09 را نشان بده',restricted)).some(frame=>frame.type==='source'));
  assert.deepEqual(await ask(excel,restricted),followup);
  f.sql.prepare(`UPDATE role_permissions SET can_view=0 WHERE role_title=? AND view_id='material-needs'`).run(plannerRole);
  const denied=await ask(excel,restricted);
  assert.deepEqual(denied.map(frame=>frame.type),['delta','done']);
  assert.match(denied[0].text,/مجوز دسترسی/);
  assert.equal(f.providerCalls(),2);
});

test('multi-warehouse report exports to XLSX and PDF after two discovery reads and on a Finglish follow-up',async t=>{
  const f=fixture(t,async function* () {
    yield {type:'tool',name:'erp_search',args:{query:'فورسپس',kinds:['products']}};
    yield {type:'tool',name:'erp_search',args:{query:'فورسپس ۲۳',kinds:['products']}};
    const stock=yield {type:'tool',name:'warehouse_stock_summary',args:{kind:'products',code:'PA-BF-23'}};
    assert.deepEqual(stock.data.totals.map(({quantity})=>quantity),[10,16]);
    yield {type:'delta',text:'۱۰ عدد محصول نهایی و ۱۶ عدد فله.'};
  },seedAssistantGlobalRead);
  const reportFrames=await frames(await f.post(crypto.randomUUID(),'موجودی فورسپس ۲۳ همه انبارها رو excell va pdf بده'));
  const files=reportFrames.filter(frame=>frame.type==='artifact').map(frame=>frame.artifact);
  assert.deepEqual(reportFrames.filter(frame=>frame.type==='source').map(frame=>frame.source.href),['/?view=warehouse&section=stock']);
  assert.deepEqual(files.map(file=>file.format),['xlsx','pdf']);
  assert.ok(files.every(file=>new URL(file.href,origin).searchParams.get('report')==='0'));
  const {GET}=f.load('app/api/erp-assistant/export/route.ts');
  const sheet=await GET(f.request(files[0].href));
  assert.equal(sheet.status,200);
  const workbook=XLSX.read(await sheet.arrayBuffer(),{type:'array'});
  const rows=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{header:1});
  assert.deepEqual(rows.slice(1).map(row=>[row[0],row[3],row[5]]),[
    ['انبار محصول نهایی نمونه','محصول نهایی',10],['انبار بسته‌بندی نمونه','فله',16],['جمع','محصول نهایی',10],['جمع','فله',16],
  ]);
  const pdf=await GET(f.request(files[1].href));
  assert.equal(pdf.status,200);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  assert.equal((await GET(f.request(files[0].href.replace('report=0','report=5')))).status,400);
  const followup=await frames(await f.post(crypto.randomUUID(),'hamin gozaresho excell kon bede'));
  assert.deepEqual(followup.filter(frame=>frame.type==='artifact').map(frame=>frame.artifact.format),['xlsx']);
  assert.equal(f.providerCalls(),1);
  f.sql.prepare("DELETE FROM access_operation_grants WHERE subject_id=? AND scope='warehouse:stock' AND action='export'").run(role);
  assert.equal((await GET(f.request(files[0].href))).status,403);
  f.sql.exec("UPDATE inventory_items SET current_qty=11 WHERE id='FORCEPS-FIN-DEMO'");
  const drift=await GET(f.request(files[1].href));
  assert.equal(drift.status,409);
  assert.equal((await drift.json()).error.code,'SNAPSHOT_CHANGED');
});

test('operational history rechecks identical selections against each turn digest',async t=>{
  const f=fixture(t,async function* ({tools}) {
    const permitted=tools.find(tool=>tool.name==='operational_report');
    assert.ok(permitted.parameters.properties.resource.enum.includes('products'));
    assert.ok(!permitted.parameters.properties.resource.enum.includes('purchase-requests'));
    const report=yield {type:'tool',name:'operational_report',args:{resource:'products',filters:{productCode:'ERP-TEST-10'}}};
    assert.equal(report.data.count,1);
    const [{name}]=report.data.rows;
    assert.doesNotMatch(JSON.stringify(report),/secretId|accountId|accessSpec|fingerprint/);
    yield {type:'delta',text:name};
  });
  f.sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES(?,?,?,1)').run('OP-ROLE',role,'bom');
  f.sql.prepare("INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES('role',?,'bom','export',1)").run(role);
  f.sql.exec("INSERT INTO products(id,code,name) VALUES('secretId','ERP-TEST-10','محصول گزارش اول')");
  const question='مشخصات ثبت‌شدهٔ محصول ERP-TEST-10 را اکسل بده';
  const workbooks=[];
  for (const title of ['محصول گزارش اول','محصول گزارش دوم']) {
    f.sql.prepare("UPDATE products SET name=? WHERE code='ERP-TEST-10'").run(title);
    const result=await frames(await f.post(crypto.randomUUID(),question));
    assert.ok(result.find(frame=>frame.type==='delta')?.text.includes(title));
    assert.equal(result.find(frame=>frame.type==='source')?.source.href,'/?view=bom');
    workbooks.push(result.find(frame=>frame.type==='artifact')?.artifact);
  }
  const {GET:history}=f.load('app/api/erp-assistant/history/route.ts');
  const {GET:download}=f.load('app/api/erp-assistant/export/route.ts');
  const result=await (await history(f.request('/api/erp-assistant/history'))).json();
  assert.equal(result.turns[0].redacted,true);
  assert.equal(result.turns[0].answer,null);
  assert.match(result.turns[1].answer,/محصول گزارش دوم/);
  assert.deepEqual(result.turns[1].artifacts,[workbooks[1]]);
  assert.equal((await download(f.request(workbooks[0].href))).status,409);
  const current=await download(f.request(workbooks[1].href));
  assert.equal(current.status,200);
  const book=XLSX.read(await current.arrayBuffer(),{type:'array'});
  const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1});
  assert.equal(rows[1][rows[0].indexOf('نام')],'محصول گزارش دوم');
});

test('preproduction stock and its short Finglish export use the same scoped stage, not its raw input',async t=>{
  const f=fixture(t,undefined,value=>{seedAssistantFinishedGoods(value);seedAssistantStageStock(value);});
  const first=await frames(await f.post(crypto.randomUUID(),'mojoodie pishtolide dare canula 10 cheghade'));
  assert.equal(first.at(-1).type,'done');
  const answer=first.find(frame=>frame.type==='delta')?.text;
  assert.match(answer,/پیش تولید در کانولا/);
  assert.match(answer,/مشترک.*10، 12/);
  assert.match(answer,/۱۷ عدد/);
  assert.doesNotMatch(answer,/ET029|۹۹۹|۱۰۱/);
  const download=f.load('app/api/erp-assistant/export/route.ts').GET;
  for(const [question,format] of [['excelle bede ino','xlsx'],['همین گزارش رو PDF بده','pdf']]){
    const followup=await frames(await f.post(crypto.randomUUID(),question));
    const file=followup.find(frame=>frame.type==='artifact')?.artifact;
    assert.equal(file?.format,format,JSON.stringify(followup));
    const response=await download(f.request(file.href));
    assert.equal(response.status,200);
    const bytes=Buffer.from(await response.arrayBuffer());
    if(format==='pdf')assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
    else{
      const book=XLSX.read(bytes,{type:'buffer'});
      const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]);
      assert.equal(rows[0]['کد کالا'],'ITM-TEST-STAGE');
      assert.equal(rows[0]['موجودی'],17);
      assert.equal(rows[0]['سایزهای مستند مرحله'],'10، 12');
      assert.equal(rows[0]['مرحله'],'پیش‌تولید');
      assert.equal(rows[0]['انبار'],'انبار مونتاژ نمونه');
      assert.doesNotMatch(JSON.stringify(rows),/ET029|999|101/);
    }
  }
  const unknown=await frames(await f.post(crypto.randomUUID(),'موجودی پیش تولید در کانولا سایز ۵ چنده'));
  assert.match(unknown.find(frame=>frame.type==='delta').text,/پیدا نشد/);
  const noFile=await frames(await f.post(crypto.randomUUID(),'excelle bede ino'));
  assert.ok(!noFile.some(frame=>frame.type==='artifact'));
  f.sql.exec("DELETE FROM role_permissions WHERE id='STAGE-MODULE-ACCESS'");
  const restricted=await frames(await f.post(crypto.randomUUID(),'موجودی پیش تولید در کانولا سایز ۱۰ چنده'));
  assert.match(restricted.find(frame=>frame.type==='delta').text,/پیدا نشد/);
  assert.doesNotMatch(JSON.stringify(restricted),/۱۷|ITM-TEST-STAGE/);
  assert.equal(f.providerCalls(),0);
});

test('a failed intervening question cannot turn a previous successful report into its own export',async t=>{
  const f=fixture(t,async function*({question}) {
    if(question.includes('توقف')) throw Error('SYNTHETIC_FAILED_LOOKUP');
    yield {type:'tool',name:'finished_goods_stock_snapshot',args:{product:'BPD-10'}};
  });
  const first=await frames(await f.post(crypto.randomUUID(),'موجودی ۱۰ دوقلو چقدر است؟'));
  assert.ok(first.some(frame=>frame.type==='source'));
  const failed=await frames(await f.post(crypto.randomUUID(),'توقف خواندن گزارش دیگر'));
  assert.equal(failed.at(-1).type,'error');
  const next=await frames(await f.post(crypto.randomUUID(),'excelle bede ino'));
  assert.ok(!next.some(frame=>frame.type==='artifact'));
  assert.doesNotMatch(JSON.stringify(next),/BPD-10|تروکار/);
});

test('a brief per-conversation overlap waits for the previous report and immediately downloads its XLSX', async t => {
  let markStarted, releaseReport;
  const started = new Promise(resolve => { markStarted = resolve; });
  const release = new Promise(resolve => { releaseReport = resolve; });
  t.after(() => releaseReport());
  const f = fixture(t, async function* () {
    markStarted();
    await release;
    yield {type:'tool',name:'finished_goods_stock_snapshot',args:{product:'BPD-10'}};
  });
  const options = {conversationId:crypto.randomUUID()};
  const first = frames(await f.post(crypto.randomUUID(),'موجودی ۱۰ دوقلو چقدر است؟',options));
  await started;
  const followup = f.post(crypto.randomUUID(),'این را اکسل کن',options);
  const releaseTimer = setTimeout(releaseReport, 150);
  t.after(() => clearTimeout(releaseTimer));
  const response = await followup;
  assert.equal(response.status,200);
  const reader = response.body.getReader();
  t.after(() => reader.cancel());
  let file;
  while (!file) {
    const chunk = await reader.read();
    assert.equal(chunk.done,false);
    const line = new TextDecoder().decode(chunk.value).trim();
    if (!line) continue;
    const frame = JSON.parse(line);
    assert.notEqual(frame.type,'error');
    if (frame.type === 'artifact') file = frame.artifact;
  }
  const {GET} = f.load('app/api/erp-assistant/export/route.ts');
  const result = await GET(f.request(file.href));
  assert.equal(result.status,200);
  const workbook = XLSX.read(await result.arrayBuffer(),{type:'array'});
  const [inventory] = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
  assert.equal(inventory['موجودی فیزیکی'],9);
  assert.ok((await first).some(frame => frame.type === 'source'));
  assert.equal(f.providerCalls(),1);
});

test('a transient failed format-only turn can be retried with the immediately preceding scoped report', async t => {
  const f = fixture(t);
  const options = {conversationId:crypto.randomUUID()};
  assert.ok((await frames(await f.post(crypto.randomUUID(),prompt,options))).some(frame => frame.type === 'source'));
  const failedId = crypto.randomUUID();
  await frames(await f.post(failedId,'این را اکسل کن',options));
  f.sql.prepare(`UPDATE erp_assistant_turns SET status='failed',answer=NULL,
    sources='[{"kind":"failed-turn","code":"HISTORY_UNAVAILABLE","repeat":false}]', required_task_ids='[]'
    WHERE request_id=?`).run(failedId);
  const retry = await frames(await f.post(crypto.randomUUID(),'دوباره اکسلش رو بده',options));
  assert.deepEqual(retry.filter(frame => frame.type === 'artifact').map(frame => frame.artifact.format),['xlsx']);
  assert.equal(f.providerCalls(),1);
});

test('a follow-up that changes a named selector cannot export the previous report', async t => {
  const f = fixture(t, async function* () {
    yield {type:'tool',name:'export_previous_report',args:{outputFormats:['xlsx']}};
  },seedAssistantGlobalRead);
  const prior='موجودی PA-BF-23 در انبار WH-FP چقدر است؟';
  const ask=(question,options)=>f.post(crypto.randomUUID(),question,options).then(frames);
  for (const question of [
    'برای انبار WH-PACK همین گزارش را اکسل کن',
    'Hamino excell baraye anbare mosaale bede',
    'همین گزارش را برای پرسنل نمونه اکسل کن',
    'همین گزارش را برای کالای مته بزرگ اکسل کن',
    'برای آذر ۱۴۰۵ همین گزارش را اکسل کن',
  ]) {
    const options={conversationId:crypto.randomUUID()};
    assert.ok((await ask(prior,options)).some(frame=>frame.type==='source'));
    const answer=await ask(question,options);
    assert.deepEqual(answer.map(frame=>frame.type),['delta','done'],question);
    assert.match(answer[0].text,/دوباره خوانده شود/,question);
  }
  const options={conversationId:crypto.randomUUID()};
  await ask(prior,options);
  for (const question of ['این را اکسل کن','میشه همین انبار رو به شکل صفحه‌گسترده برام بذاری؟']) {
    const answer=await ask(question,options);
    const file=answer.find(frame=>frame.type==='artifact')?.artifact;
    assert.equal(file?.format,'xlsx',question);
    const output=await f.load('app/api/erp-assistant/export/route.ts').GET(f.request(file.href));
    assert.equal(output.status,200);
    const book=XLSX.read(await output.arrayBuffer(),{type:'array'});
    assert.equal(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]])[0]['انبار'],'انبار محصول نهایی نمونه');
  }
});

test('whole-warehouse request, bilingual follow-up and typed direct export download the entire authorized inventory',async t=>{
  const f=fixture(t,async function*(){yield {type:'tool',name:'no_erp_evidence',args:{}};},seedAssistantGlobalRead);
  const add=f.sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,lot_number,current_qty) VALUES(?,'FIN',?,'عدد',?,?)");
  for(let n=1;n<=103;n++)add.run('FIN-EXAMPLE-'+n,'قطعهٔ نمونه '+n,'EXAMPLE-LOT-'+n,n);
  const get=f.load('app/api/erp-assistant/export/route.ts').GET;
  const ask=async(question)=>frames(await f.post(crypto.randomUUID(),question));
  const first=await ask('Mojoodie anbare mahsool nahai');
  assert.ok(first.some(fr=>fr.type==='source'),JSON.stringify(first));
  assert.doesNotMatch(JSON.stringify(first),/LOT-PACK-DEMO/);
  const files=(await ask('Hamino pdf o excell bede')).filter(fr=>fr.type==='artifact').map(fr=>fr.artifact);
  assert.deepEqual(files.map(a=>a.format),['xlsx','pdf']);
  async function checkSheet(file){
    const res=await get(f.request(file.href));
    assert.equal(res.status,200);
    const book=XLSX.read(await res.arrayBuffer(),{type:'array'});
    const [header,...rows]=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1});
    assert.equal(rows.length,105);
    assert.deepEqual([...new Set(rows.map(r=>r[header.indexOf('انبار')]))],['WH-FP']);
    assert.ok(rows.some(row=>row.includes('EXAMPLE-LOT-103')&&row.includes(103)));
    assert.ok(!rows.some(row=>row.includes('LOT-PACK-DEMO')));
  }
  await checkSheet(files[0]);
  const pdf=await get(f.request(files[1].href));
  assert.equal(pdf.status,200);
  assert.equal(pdf.headers.get('content-type'),'application/pdf');
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  const unrelated=await ask('هوای تهران چطور است؟');
  assert.ok(!unrelated.some(fr=>fr.type==='source'));
  assert.ok(!(await ask('Hamino pdf o excell bede')).some(fr=>fr.type==='artifact'));
  const direct=await ask('Excell az mojoodie mahaool nahai bede');
  assert.deepEqual(direct.filter(fr=>fr.type==='artifact').map(fr=>fr.artifact.format),['xlsx']);
  await checkSheet(direct.find(fr=>fr.type==='artifact').artifact);
  const persian=await ask('از موجودی انبار محصول نهایی اکسل و پی دی اف بده');
  assert.deepEqual(persian.filter(fr=>fr.type==='artifact').map(fr=>fr.artifact.format),['xlsx','pdf']);
  f.sql.prepare("DELETE FROM access_operation_grants WHERE subject_id=? AND scope='warehouse:stock' AND action='export'").run(role);
  const noExcel=await ask('همینو اکسل بده');
  assert.ok(!noExcel.some(fr=>fr.type==='artifact'));
  assert.match(noExcel.find(fr=>fr.type==='delta').text,/مجوز/);
  const restricted=await ask('همینو PDF و اکسل بده');
  assert.deepEqual(restricted.filter(fr=>fr.type==='artifact').map(fr=>fr.artifact.format),['pdf']);
  assert.equal((await get(f.request(files[0].href))).status,403);
  f.sql.prepare("DELETE FROM warehouse_user_access WHERE warehouse_id='FIN' AND user_id='other'").run();
  assert.ok(!(await ask('Mojoodie anbare mahsool nahai')).some(fr=>fr.type==='source'||fr.type==='artifact'));
  assert.ok(!(await ask('Hamino pdf o excell bede')).some(fr=>fr.type==='artifact'));
});

test('legacy discovery plus stock summary and lot rows of one warehouse round-trip to two sections in both files',async t=>{
  const f=fixture(t,async function*(){
    yield {type:'tool',name:'erp_search',args:{query:'WH-FP',kinds:['warehouses']}};
    for (const resource of ['reports/inventory','inventory-items']){
      yield {type:'tool',name:'operational_report',args:{resource,filters:{warehouseCode:'WH-FP'}}};
    }
  },seedAssistantGlobalRead);
  for(const scope of ['plan','plan:monthly','reports'])f.sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES(?,?,?,1)').run('COMP-'+scope,role,scope);
  for(const action of ['export','print'])f.sql.prepare("INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES('role',?,'reports',?,1)").run(role,action);
  const first=await frames(await f.post(crypto.randomUUID(),'ریز و جمع موجودی محصول نهایی را نشان بده'));
  assert.ok(first.some(fr=>fr.source?.label==='ردیف‌های موجودی انبار'),JSON.stringify(first));
  assert.ok(first.some(fr=>fr.source?.label==='گزارش موجودی انبار'),JSON.stringify(first));
  const result=await frames(await f.post(crypto.randomUUID(),'Hamino pdf o excell bede'));
  const files=result.filter(fr=>fr.type==='artifact').map(fr=>fr.artifact);
  assert.deepEqual(files.map(a=>a.format),['xlsx','pdf'],JSON.stringify(result));
  assert.equal(f.providerCalls(),1);
  const {GET,HEAD}=f.load('app/api/erp-assistant/export/route.ts');
  for(const file of files)assert.equal((await HEAD(f.request(file.href,'SYN-other',{method:'HEAD'}))).status,204);
  const res=await GET(f.request(files[0].href));
  const book=XLSX.read(await res.arrayBuffer(),{type:'array'});
  assert.deepEqual(book.SheetNames,['گزارش موجودی انبار','ردیف‌های موجودی انبار','منبع']);
  const summary=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1});
  const detail=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[1]],{header:1});
  assert.equal(summary.length,3);
  assert.ok(summary.flat().includes('WH-FP'));
  assert.ok(detail.flat().includes('LOT-FIN-DEMO'));
  assert.ok(!JSON.stringify([summary,detail]).includes('LOT-PACK-DEMO'));
  const pdf=await GET(f.request(files[1].href));
  assert.equal(pdf.status,200);
  const bytes=Buffer.from(await pdf.arrayBuffer()).toString('latin1');
  assert.match(bytes,/\/Type \/Pages\s+\/Count 2\b/);
  f.sql.prepare("DELETE FROM access_operation_grants WHERE subject_id=? AND scope='reports' AND action='export'").run(role);
  assert.equal((await GET(f.request(files[0].href))).status,403);
  assert.equal((await HEAD(f.request(files[1].href,'SYN-other',{method:'HEAD'}))).status,204);
  assert.equal((await GET(f.request(files[1].href,'SYN-planner'))).status,404);
});

test('spoken Excel and PDF follow-ups download the preceding production selection', async t => {
  const role = 'ممیز جامع سامانه';
  const day = '1405/09/04';
  const selection = {resource:'reports/production', filters:{from:day, to:day}};
  const f = fixture(t, async function* ({question, tools}) {
    if (question.includes('چاپی')) {
      assert.ok(tools.some(tool => tool.name === 'export_previous_report'));
      yield {type:'tool', name:'export_previous_report', args:{}};
      return;
    }
    const report = yield {type:'tool', name:'operational_report', args:selection};
    assert.equal(report.data.rows.length, 1);
    assert.equal(report.data.rows[0].acceptedCount, 17);
  });
  const session = 'SYN-owner';
  const conversationId = crypto.randomUUID();
  const post = (q, conversation = conversationId) => f.post(crypto.randomUUID(), q, {session, conversationId:conversation}).then(frames);
  for (const view of ['reports','forms']) {
    f.sql.prepare('INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view) VALUES(?,?,?,1)').run('EXPORT-'+view,role,view);
    for (const action of ['export','print']) {
      f.sql.prepare("INSERT OR REPLACE INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES('role',?,?,?,1)").run(role,view,action);
    }
  }
  const insert = f.sql.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,
    work_date,total_count,accepted_count,created_by_user_id,created_by_name) VALUES(?,'production','PLAN','AP-TEST','TEST','محصول آزمایشی',?, ?,?,'other','آزمایشی')`);
  insert.run('SAME-SELECTION',day,19,17);
  insert.run('OUTSIDE-SELECTION','1405/09/05',999,999);
  const initial = await post('آمار تولید چهارم آذر را بده');
  assert.ok(initial.some(frame => frame.type === 'source'), JSON.stringify(initial));
  const links = response => response.filter(frame => frame.type === 'artifact').map(frame => frame.artifact);
  const unspecified = await post('فایلشو بده');
  assert.deepEqual(links(unspecified), []);
  assert.match(unspecified.find(frame => frame.type === 'delta').text, /اکسل، PDF یا هر دو/);
  assert.deepEqual(links(await post('هر دو')).map(file => file.format), ['xlsx','pdf']);
  const requested = 'Excello pdfesho bede';
  const files = links(await post(requested));
  assert.deepEqual(files.map(file => file.format), ['xlsx','pdf']);
  assert.equal(f.providerCalls(), 1);
  const download = f.load('app/api/erp-assistant/export/route.ts').GET;
  const [xlsx,pdf] = await Promise.all(files.map(file => download(f.request(file.href,session))));
  assert.equal(xlsx.status,200);
  assert.equal(pdf.status,200);
  const book = XLSX.read(await xlsx.arrayBuffer(),{type:'array'});
  const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]);
  assert.equal(rows.length,1);
  assert.equal(rows[0]['تعداد پذیرفته'],17);
  const pdfData = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
  assert.match(pdfData,/^%PDF-/);
  assert.match(pdfData,/\/Type\s*\/Page\b/);
  assert.match(pdfData,/%%EOF\s*$/);
  const semantic = await post('میشه یه نسخهٔ چاپی از چیزی که نشون دادی به شکل PDF برام بذاری؟');
  assert.deepEqual(links(semantic).map(file => file.format),['pdf']);
  assert.equal(f.providerCalls(),2);
  assert.match((await post(requested,crypto.randomUUID()))[0].text,/نام گزارش/);
  f.sql.prepare("DELETE FROM access_operation_grants WHERE subject_id=? AND scope='forms' AND action='print'").run(role);
  assert.deepEqual(links(await post(requested)).map(file => file.format),['xlsx']);
  assert.equal((await download(f.request(files[1].href,session))).status,403);
  assert.deepEqual(links(await post('فایلشو بده')).map(file => file.format),['xlsx']);
});

test('retry recovers the single adjacent historical format-only no-data reply, but not a changed topic', async t => {
  const f=fixture(t);
  const options={conversationId:crypto.randomUUID()};
  await frames(await f.post(crypto.randomUUID(),'موجودی تروکار ۱۰ دوقلو با تاریخ تولید',options));
  const failedId=crypto.randomUUID();
  await frames(await f.post(failedId,'همینو اکسل بده',options));
  const update=f.sql.prepare("UPDATE erp_assistant_turns SET question=?,answer='در گزارش‌های قابل مشاهدهٔ شما اطلاعاتی برای این پرسش پیدا نشد.', sources='[]',required_task_ids='[]' WHERE request_id=?");
  update.run('Excello pdfesho bede',failedId);
  const retry=await frames(await f.post(crypto.randomUUID(),'PDFشو بده',options));
  assert.deepEqual(retry.filter(frame=>frame.type==='artifact').map(frame=>frame.artifact.format),['pdf']);
  const unrelated=crypto.randomUUID();
  await frames(await f.post(unrelated,'همینو اکسل بده',options));
  update.run('از خریدهای دیروز یک PDF بده',unrelated);
  const after=await frames(await f.post(crypto.randomUUID(),'PDFشو بده',options));
  assert.ok(!after.some(frame=>frame.type==='artifact'));
});

test('format names retain colloquial endings without mistaking a new selection for a follow-up', t => {
  const f=fixture(t);
  const {assistantRequestedFormats, assistantRequestsPreviousReport}=f.load('app/server/erp-assistant-intent.ts');
  for(const [text,formats] of [
    ['Excello pdfesho bede',['xlsx','pdf']], ['اکسل و پی‌دی‌افش رو بده',['xlsx','pdf']],
    ['لطفاً اکسلش رو بفرست',['xlsx']], ['اکسلو پی دی افشو بده',['xlsx','pdf']], ['pdfesho bede',['pdf']], ['xlsx',['xlsx']], ['نسخهٔ قابل چاپش رو بده',['pdf']], ['صفحه‌گسترده‌اش رو بده',['xlsx']],
    ['PDF و Excel',['xlsx','pdf']], ['hamino pdf o excell bede',['xlsx','pdf']], ['دوباره اکسلش رو بده',['xlsx']],
    ['این خروجی را به فایل اکسل تبدیل کن',['xlsx']], ['این را اکسل کن',['xlsx']], ['خروجی اکسلش رو بده',['xlsx']],
  ]){
    assert.deepEqual(assistantRequestedFormats(text),formats,text);
    assert.equal(assistantRequestsPreviousReport(text),true,text);
  }
  for(const q of ['اکسل حقوق دیروز رو بده','Hamino PDF baraye anbare PACK bede','excelled yesterday','pdfeditor export',
    'فرق اکسل و PDF چیه؟','دوباره اکسل گزارش انبار قبلی با تاریخ دیروز رو بده']){
    assert.equal(assistantRequestsPreviousReport(q),false,q);
  }
});
