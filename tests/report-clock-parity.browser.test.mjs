import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import XLSX from 'xlsx-js-style';
import ts from 'typescript';
import {startDisplayClockFixture} from './fixtures/display-clock-server.mjs';
import {rpt07Fixture} from './fixtures/rpt07-audit-api.mjs';
import {performanceFixture} from './fixtures/report-performance-api.mjs';
import {flowFixture} from './fixtures/flow-report-data.mjs';
import {buildFlowReport} from '../app/lib/flow-report.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
const instant='2026-10-29T09:00:07.000Z',stored='2026-10-29 09:00:07',date='Thu, 29 Oct 2026 09:00:07 GMT';
const expected='۱۴۰۵/۰۸/۰۷ ۱۲:۳۰:۰۷',epoch=Date.parse(instant);
const latin=value=>value.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
function seconds(text){const m=latin(text).match(/(\d{2}):(\d{2})(?::(\d{2}))?/);assert.ok(m,'visible time: '+text);return Number(m[1])*3600+Number(m[2])*60+Number(m[3]||0);}
function sheetTime(book,sheet,label){const rows=XLSX.utils.sheet_to_json(book.Sheets[sheet],{header:1});return rows.find(r=>r[0]===label)?.[1];}

async function prepareFixtureDocument(document, entry) {
 const fetchLocal=async(url,Accept)=>{
  const response=await fetch(url,{headers:{Accept},redirect:'error',signal:AbortSignal.timeout(30000)});
  assert.equal(response.status,200, 'fixture dependency '+url.pathname);
  return response.text();
 };
 const origin=entry.origin;
 const seen=new Set(),pending=[];
 function queue(url) {
  if (url.origin!==origin || seen.has(url.href)) return;
  seen.add(url.href);
  pending.push(url);
 }
 await fetchLocal(document,'text/html');
 queue(entry);
 queue(new URL('/@vite/client',entry));
 while(pending.length) {
  const batch=pending.splice(0,12);
  const references=await Promise.all(batch.map(async url=>{
   const source=await fetchLocal(url,'text/javascript');
   const tree=ts.createSourceFile(url.pathname,source,ts.ScriptTarget.Latest,false,ts.ScriptKind.JS);
   return tree.statements.flatMap(statement=>{
    const specifier=(ts.isImportDeclaration(statement)||ts.isExportDeclaration(statement))&&statement.moduleSpecifier;
    if(!specifier||!ts.isStringLiteral(specifier)||!/^[/.]/.test(specifier.text))return [];
    return [new URL(specifier.text,url)];
   });
  }));
  for(const url of references.flat())queue(url);
 }
}

// Breaks if any production consumer returns to device time, local TZ, raw SQLite
// parsing, or a workbook stamp unrelated to its captured report instant.
test('RPT01 full submitted timestamps align list/detail with the same header/report/export instant while business dates stay separate',{timeout:180000},async()=>{
 const audit=rpt07Fixture(),daily=await performanceFixture();
 audit.db.exec('DELETE FROM audit_events');
 audit.db.prepare('INSERT INTO audit_events VALUES (?,?,?,?,?,?,?,?,?,?)').run('CLOCK-EVENT','production','review','workflow','CLOCK-SOURCE','همان رخداد ساختگی','ممیز ساختگی',stored,'PRIVATE-BEFORE','PRIVATE-AFTER');
 daily.db.exec("DELETE FROM daily_work_reports WHERE id NOT IN ('perf-0','perf-3')");
 daily.db.prepare('UPDATE daily_work_reports SET title=?,report_date=?,created_at=?,updated_at=?,submitted_at=?,seen_at=? WHERE id=?').run('رخداد زمان‌دار ساختگی','2026-10-23',stored,stored,stored,stored,'perf-0');
 daily.db.prepare('UPDATE daily_work_reports SET title=?,report_date=?,created_at=?,updated_at=?,submitted_at=?,seen_at=? WHERE id=?').run('رخداد مبهم ساختگی','2026-10-24',stored,stored,'2026-10-29T09:00:07',stored,'perf-3');
 daily.db.prepare('INSERT INTO daily_report_approvals VALUES (?,?,?)').run('perf-0','usr-milad-zamani',stored);
 for(const [id,createdAt] of [['CLOCK-MESSAGE-KNOWN',stored],['CLOCK-MESSAGE-AMBIGUOUS','2026-10-29T09:00:07']])daily.db.prepare('INSERT INTO daily_report_messages VALUES (?,?,?,?,?,?,?)').run(id,'perf-0','usr-milad-zamani','مدیر ساختگی','پیام ساختگی','fixture-only',createdAt);
 const beforeAudit=JSON.stringify(audit.db.prepare('SELECT * FROM audit_events').all());
 const beforeDaily=JSON.stringify(daily.db.prepare('SELECT * FROM daily_work_reports ORDER BY id').all());
 const discussionRows=()=>JSON.stringify(['daily_report_messages','daily_report_approvals','daily_report_message_reads'].map(table=>({table,rows:daily.db.prepare('SELECT * FROM '+table+' ORDER BY 1').all()})));
 const beforeDiscussion=discussionRows();
 const flow=buildFlowReport(flowFixture(),{from:'',to:'',product:''});flow.observedAt=instant;
 const writes=[],api=[];
 const server=await startDisplayClockFixture({apiHandler:async(req,res)=>{
  if(req.method!=='GET'){writes.push({method:req.method,path:new URL(req.url,'http://local').pathname});res.writeHead(405);res.end('No fixture writes');return;}
  const url=new URL(req.url,'http://local');let response;
  if(url.pathname==='/api/audit-log')response=await audit.GET(new Request(url));
  else if(url.pathname==='/api/daily-reports')response=await daily.api.GET(new Request(url));
  else if(url.pathname==='/api/flow-report')response=Response.json({report:flow});
  else if(url.pathname==='/api/module-records')response=Response.json({records:[{id:'CLOCK-MODULE',operatorName:'نمونه ساختگی',productName:'محصول ساختگی',workDate:'1405/08/07',actualMinutes:60,healthyCount:1,createdAt:instant}],nextCursor:null});
  else throw Error('Unexpected local fixture API '+url.pathname);
  const body=await response.text();api.push({path:url.pathname,status:response.status,body});
  res.writeHead(response.status,{'content-type':'application/json',Date:date,'Cache-Control':'private, no-store'});res.end(body);
 }});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const out=process.env.BPA_CLOCK_PARITY_OUTPUT||'output/reports-local-followup-20261030/clock-parity/run-'+Date.now();
 const parityPage=server.url+'/tests/fixtures/report-clock-parity.html?report=performance&skew=';
 const samples=[];
 try{
  // Compile the dev modules before opening the measured viewports.
  await prepareFixtureDocument(new URL(parityPage+'0'),new URL('/tests/fixtures/report-clock-parity-harness.tsx',server.url));
  await mkdir(out,{recursive:true});
  for(const timezoneId of ['UTC','Europe/Berlin','Asia/Tehran'])for(const width of [1440,390]){
   const skew=width===1440?-8*3600000:9*3600000;
   const page=await browser.newPage({viewport:{width,height:1000},timezoneId,acceptDownloads:true});const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   try{
    const navigation=await page.goto(parityPage+skew,{waitUntil:'commit'});
    assert.equal(navigation?.status(),200);
    await page.waitForFunction(()=>Boolean(window.clockParity&&document.querySelector('.top-date')));
    const management=page.locator('[data-clock-pane="management"]'),flowPane=page.locator('[data-clock-pane="flow"]'),auditPane=page.locator('[data-clock-pane="audit"]');
    await management.locator('.report-updated [data-clock-status="fresh"]').waitFor();
    await auditPane.locator('.report-updated [data-clock-status="fresh"]').waitFor();
    await page.locator('.top-date [data-clock-status="fresh"]').waitFor({state:'attached'});
    await flowPane.getByText(/موجودی کنونی، رزرو و آزاد \(/).click();
    const dailyPane=page.locator('[data-clock-pane="daily"]');
    const knownRow=dailyPane.locator('.dr-report-list button').filter({hasText:'رخداد زمان‌دار ساختگی'}),unknownRow=dailyPane.locator('.dr-report-list button').filter({hasText:'رخداد مبهم ساختگی'});
    await knownRow.waitFor();
    const header=await page.locator('.top-date time').innerText();
    const managementStamp=await management.locator('.report-updated bdi').innerText();
    const flowStamp=await flowPane.locator('details p bdi').filter({hasText:expected}).innerText();
    const auditStamp=await auditPane.locator('.report-updated [data-clock-status]').innerText();
    const eventStamp=await auditPane.locator('tbody tr').first().locator('td').nth(1).innerText();
    const historyStamp=await knownRow.locator('small').last().innerText();
    assert.equal(flowStamp,expected);assert.equal(eventStamp,expected+' تهران');assert.equal(historyStamp,expected);
    assert.match(await knownRow.innerText(),/۱۴۰۵\/۰۸\/۰۱/,'reportDate remains the original business day, not the submission day');
    assert.equal(await unknownRow.locator('small').last().innerText(),'','ambiguous stored time remains blank');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'list full timestamp fits at the tested viewport');
    await dailyPane.screenshot({path:join(out,'list-'+timezoneId.replace('/','-')+'-'+width+'.png')});
    await knownRow.click();
    const detailStamp=await dailyPane.locator('.dr-viewer [data-report-submitted-at]').innerText();
    assert.equal(detailStamp,expected);assert.match(await dailyPane.locator('.dr-viewer').innerText(),/۱۴۰۵\/۰۸\/۰۱/);
    assert.equal(await dailyPane.locator('.dr-viewer [data-report-submitted-at]').getAttribute('dir'),'ltr');
    assert.equal(await dailyPane.locator('.dr-viewer [data-report-submitted-at]').evaluate(el=>getComputedStyle(el).unicodeBidi),'isolate');
    assert.match(await dailyPane.evaluate(el=>getComputedStyle(el).fontFamily),/Vazir/);
    const knownMessage=dailyPane.locator('[data-message-id="CLOCK-MESSAGE-KNOWN"] time'),unknownMessage=dailyPane.locator('[data-message-id="CLOCK-MESSAGE-AMBIGUOUS"] time');
    await knownMessage.waitFor();const discussionStamp=await knownMessage.innerText();assert.equal(discussionStamp,expected);
    assert.equal(await knownMessage.getAttribute('datetime'),instant,'display markup identifies the original known instant explicitly');
    assert.equal(await knownMessage.locator('bdi').getAttribute('dir'),'ltr');
    assert.equal(await knownMessage.locator('bdi').evaluate(el=>getComputedStyle(el).unicodeBidi),'isolate');
    assert.equal(await unknownMessage.innerText(),'','ambiguous discussion timestamp remains blank');
    assert.equal(await unknownMessage.getAttribute('datetime'),null,'unknown discussion time has no invented datetime attribute');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'known full timestamp fits at the tested viewport');
    await dailyPane.screenshot({path:join(out,'detail-'+timezoneId.replace('/','-')+'-'+width+'.png')});
    if(width===390)await dailyPane.getByRole('button',{name:'بازگشت به فهرست گزارش‌ها',exact:true}).click();
    await unknownRow.click();await dailyPane.locator('.dr-viewer h2').filter({hasText:'رخداد مبهم ساختگی'}).waitFor();
    assert.equal(await dailyPane.locator('.dr-viewer [data-report-submitted-at]').count(),0,'detail must not manufacture an instant for naive ISO');
    assert.match(await dailyPane.locator('.dr-viewer').innerText(),/۱۴۰۵\/۰۸\/۰۲/);
    const times=[header,managementStamp,flowStamp,auditStamp,eventStamp,historyStamp,discussionStamp].map(seconds);
    assert.ok(Math.max(...times)-Math.min(...times)<60,JSON.stringify({header,managementStamp,flowStamp,auditStamp,eventStamp,historyStamp}));
    assert.match(managementStamp,/^۱۴۰۵\/۰۸\/۰۷ ۱۲:۳۰:/);assert.match(header,/^۱۲:۳۰:/);
    assert.match(await page.locator('.top-date b').innerText(),/پنجشنبه ۷ آبان ۱۴۰۵/);
    const books={};
    for(const [kind,pane,name] of [['management',management,'اکسل کل بازه'],['flow',flowPane,'اکسل تمام شواهد'],['audit',auditPane,'اکسل همه نتایج ممیزی']]){
     const pending=page.waitForEvent('download');await pane.getByRole('button',{name,exact:true}).click();const download=await pending;books[kind]=XLSX.readFile(await download.path());
    }
    // The shared ERP workbook writer normalizes Persian digit strings to Latin.
    assert.equal(latin(sheetTime(books.management,'دامنه گزارش','زمان دریافت')),latin(managementStamp));
    assert.equal(latin(sheetTime(books.flow,'دامنه گزارش','زمان موجودی کنونی')),latin(expected));
    const auditRows=XLSX.utils.sheet_to_json(books.audit.Sheets['ممیزی'],{header:1});assert.equal(latin(auditRows[1][1]),latin(expected));
    assert.ok(Math.abs(seconds(sheetTime(books.audit,'دامنه گزارش','زمان دریافت خروجی'))-seconds(expected))<60);
    assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    samples.push({timezoneId,width,skew,serverInstant:instant,header,managementStamp,flowStamp,auditStamp,eventStamp,historyStamp,detailStamp,discussionStamp,businessDateSeparate:true,ambiguousListAndDetailBlank:true,ambiguousDiscussionBlank:true,spreadSeconds:Math.max(...times)-Math.min(...times),binaryExports:3});
   }finally{await page.close();}
  }
  const performanceResponse=await daily.api.GET(new Request('http://local/api/daily-reports?performance=1&period=all&date=2026-10-29&mode=inbox&reportId=perf-0'));
  assert.equal(performanceResponse.status,200);const payload=await performanceResponse.json();assert.equal(payload.focused?.id,'perf-0');
  for(const key of ['createdAt','updatedAt','submittedAt','seenAt'])assert.equal(payload.focused[key],instant,key);
  assert.equal(JSON.stringify(audit.db.prepare('SELECT * FROM audit_events').all()),beforeAudit);
  assert.equal(JSON.stringify(daily.db.prepare('SELECT * FROM daily_work_reports ORDER BY id').all()),beforeDaily);
  assert.equal(discussionRows(),beforeDiscussion,'message, approval and read receipts remain untouched');
  const messagePayloads=api.filter(r=>r.path==='/api/daily-reports'&&JSON.parse(r.body).messages).map(r=>JSON.parse(r.body));
  assert.ok(messagePayloads.length>=6);for(const payload of messagePayloads){assert.equal(payload.messages.find(m=>m.id==='CLOCK-MESSAGE-KNOWN').createdAt,stored);assert.equal(payload.messages.find(m=>m.id==='CLOCK-MESSAGE-AMBIGUOUS').createdAt,'2026-10-29T09:00:07');}
  assert.deepEqual(writes,[]);assert.ok(api.every(r=>r.status===200));
  await writeFile(join(out,'summary.json'),JSON.stringify({scope:'synthetic localhost only; same event instant, not historical-event versus current receive time',samples,serverEpochMs:epoch,forwardedWrites:0,storedRowsUnchanged:true,performanceWireIso:true},null,2));
 }finally{await browser.close();await server.close();audit.db.close();daily.db.close();}
});
