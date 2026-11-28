import assert from 'node:assert/strict';
import test from 'node:test';
import XLSX from 'xlsx-js-style';
import { erpAssistantFixture, finishedGoodsAssistantRole as role, seedAssistantFinishedGoods } from './fixtures/erp-assistant-data.mjs';

const origin = 'http://synthetic.invalid';
const prompt = 'Mojoodie 10 e doghuloro excell va pdf kon bede ba tarikh tolidash';

function fixture(t) {
  const f = erpAssistantFixture({});
  t.after(() => f.close());
  seedAssistantFinishedGoods(f);
  const load = name => f.load(new URL('../'+name,import.meta.url));
  const turns = load('app/server/erp-assistant-history.ts');
  const { createErpAssistantRoutes } = load('app/server/erp-assistant-response.ts');
  let calls=0;
  const handlers = createErpAssistantRoutes({
    async *respond({tools,allowGeneral,beforeModelRequest}) {
      calls++;
      await beforeModelRequest();
      assert.equal(allowGeneral,false);
      assert.ok(tools.some(tool=>tool.name==='finished_goods_stock_snapshot'));
      const actual = yield {type:'tool',name:'finished_goods_stock_snapshot',args:{product:'10 e doghulo'}};
      assert.equal(actual.data.productCode,'BPD-10');
      assert.equal(actual.data.total,9);
      assert.equal(actual.data.dateCounts.missing,1);
      assert.doesNotMatch(JSON.stringify(actual),/LOT-SYNTHETIC-FILE|FIN-ITEM|fingerprint|accountId|attachments/);
      yield {type:'delta',text:'موجودی ثبت‌شدهٔ تروکار ۱۰ دوقلو ۹ عدد است.'};
    },
  }, {reserve:async()=>{}}, undefined, {
    begin:turns.beginAssistantTurn, complete:turns.completeAssistantTurn,
    fail:turns.failAssistantTurn, readImage:async()=>null,
  });
  const request=(path,session='SYN-other',init={})=>new Request(origin+path,{
    ...init,headers:{Origin:origin,...(session?{Cookie:'bpa_session='+session}:{}),...init.headers},
  });
  const post = (requestId=crypto.randomUUID()) => handlers.POST(request('/api/erp-assistant','SYN-other',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId,question:prompt,mode:'auto'}),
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

  const {GET}=f.load('app/api/erp-assistant/export/route.ts');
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
