import { readFile } from 'node:fs/promises';
import XLSX from 'xlsx';
import { latinDigits } from '../app/lib/production-period.mjs';
import { startErpAssistantPreview } from '../tests/fixtures/erp-assistant-preview-server.mjs';
import { acceptanceAccounts, acceptanceProvider, seedAssistantAcceptance } from '../tests/fixtures/erp-assistant-acceptance-data.mjs';

const roles=Object.keys(acceptanceAccounts);
const chatPath='/api/erp-assistant';
const exportPath=chatPath+'/export';
const maxStreamBytes=1024*1024;
const xlsxMime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const productionHosts=new Set(['erp.evotecmed.com','bpa-erp-copy-20261015.liara.run']);

const normal=value=>latinDigits(value).replace(/[\u066c,]/g,'').replace(/[\u064B-\u065F]/g,'').replace(/\u200c/g,' ');
const quantity=value=>new RegExp('(?:^|\\D)'+value+'\\s+عدد');
const absent=/پیدا نشد|مجوز|دسترسی|مشخص کنید/;
const unclear=/کد دقیق|نام کامل/;
const leaveBalance=/9 ساعت \(1 روز\)/;
const leaveHistory=/1405\/09\/15.*60/s;
const noLeave=[leaveBalance,leaveHistory];
const noStock=[quantity(1120),quantity(219),quantity(321)];
const missing={text:absent};
const hiddenLeave={...missing,forbid:noLeave};
const hiddenStock={...missing,forbid:noStock};
const missingLeave={text:/پیدا نشد/,forbid:noLeave};
const missingStock={text:/پیدا نشد/,forbid:noStock};
const uncertainLeave={text:unclear,forbid:noLeave};
const uncertainStock={text:unclear,forbid:noStock};
const source=(view,stockWarehouse)=>({view,stockWarehouse});
const balance={source:source('leave'),text:leaveBalance};
const history={source:source('leave'),text:leaveHistory};
const empty={source:source('leave'),text:/ردیف.+پیدا نشد|ردیفی.+پیدا نکردم/,forbid:noLeave};
const finalStock={source:source('warehouse','ACC-FIN'),text:quantity(1120),forbid:[quantity(219),quantity(321)]};
const openStock={source:source('warehouse','ACC-OPEN'),text:quantity(321),forbid:[quantity(1120),quantity(219)]};
const closedStock={source:source('warehouse','ACC-CLOSED'),text:quantity(219),forbid:[quantity(1120),quantity(321)]};
const shortage={source:source('plan'),text:/AP-DEMO-09.*کسری/s};
const mainInventory='موجودی استپلر60P در انبار محصول نهایی چقدر است؟';
const selfBalance='مانده مرخصی من چقدر است؟';
const excelFollowup='این را اکسل کن';
const unsupportedFile={text:/خروجی فایل برای این گزارش .*در دسترس نیست/,forbid:[/نام گزارش|کدام گزارش/]};
const unlinkedBalance={id:'leave-balance-unlinked-owner',question:selfBalance,expect:{
  text:/حساب شما به پرونده پرسنلی وصل نیست، پس مانده شخصی قابل محاسبه نیست/,
  forbid:[...noLeave,/مجوز دسترسی/],
}};

function cases(role) {
  const {code,person}=acceptanceAccounts[role];
  const final=role==='employee'?hiddenStock:finalStock;
  const namedOwner=role==='owner'?balance:hiddenLeave;
  const historyOwner=role==='owner'?history:hiddenLeave;
  const plan=role==='employee'?{...missing,forbid:[/AP-DEMO-09/]}:shortage;
  return [
    {id:'leave-balance-self',question:selfBalance,expect:balance},
    {id:'leave-balance-code',question:'مانده مرخصی کد پرسنلی '+code+' چقدر است؟',expect:balance},
    {id:'leave-balance-name-owner',question:'ماندهٔ مرخصی مالک نمونه چقدر است؟',expect:namedOwner},
    {id:'leave-balance-name-employee',question:'ماندهٔ مرخصی کارمند نمونه چقدر است؟',expect:balance},
    {id:'leave-balance-homonym',question:'مانده مرخصی هم نام نمونه چقدر است؟',expect:role==='owner'?uncertainLeave:hiddenLeave},
    {id:'leave-balance-missing',question:'مانده مرخصی ACE-99 چقدر است؟',expect:missingLeave},
    {id:'leave-history-month',question:'مرخصی‌های من در آذر ۱۴۰۵ را نشان بده',expect:history,thread:'leave'},
    {id:'leave-history-range',question:'مرخصی‌هام از ۱۴۰۵/۰۹/۰۱ تا ۱۴۰۵/۰۹/۱۵ رو نشون بده',expect:history},
    {id:'leave-history-day',question:'مرخصی من در ۱۴۰۵/۰۹/۱۵ را نشان بده',expect:history},
    {id:'leave-history-explicit-id',question:'سوابق مرخصی '+person+' در ۱۴۰۵/۰۹ را نشان بده',expect:history},
    {id:'leave-history-empty-month',question:'مرخصی‌های من در مهر ۱۴۰۵ را نشان بده',expect:empty},
    {id:'leave-history-name-owner',question:'مرخصی‌های مالک نمونه در آذر ۱۴۰۵ را نشان بده',expect:historyOwner},
    {id:'leave-history-name-employee',question:'مرخصی‌های کارمند نمونه در آذر ۱۴۰۵ را نشان بده',expect:history},
    {id:'leave-history-missing',question:'مرخصی‌های ACE-99 در آذر ۱۴۰۵ را نشان بده',expect:missingLeave},
    {id:'leave-history-empty-day',question:'سوابق مرخصی من در ۱۴۰۵/۰۹/۱۶ را نشان بده',expect:empty},
    {id:'leave-history-homonym',question:'مرخصی‌های هم نام نمونه در آذر ۱۴۰۵ را نشان بده',expect:role==='owner'?uncertainLeave:hiddenLeave},
    {id:'stock-exact-name',question:mainInventory,expect:final,thread:'stock-repeat'},
    {id:'stock-exact-codes',question:'موجودی ACC-SP60 در انبار WH-ACC-FIN را بگو',expect:final},
    {id:'stock-persian-digits',question:'مانده استپلر۶۰P توی انبار محصول نهایی چقدره؟',expect:final},
    {id:'stock-repeat-same',question:mainInventory,expect:final,thread:'stock-repeat'},
    {id:'stock-repeat-fresh',question:mainInventory,expect:final},
    {id:'stock-private-warehouse',question:'موجودی استپلر60P در انبار پشتیبان آزمون را بگو',expect:role==='owner'?closedStock:hiddenStock},
    {id:'stock-employee-warehouse',question:'موجودی استپلر60P در انبار قطعات آزمون چقدر است؟',expect:role==='manager'?hiddenStock:openStock},
    {id:'stock-missing-warehouse',question:'موجودی استپلر60P در انبار WH-ACC-UNKNOWN را بگو',expect:missingStock},
    {id:'stock-missing-item',question:'موجودی ACC-UNKNOWN در انبار WH-ACC-FIN را بگو',expect:missingStock},
    {id:'stock-ambiguous-item',question:'موجودی کالای هم‌نام در انبار WH-ACC-FIN را بگو',expect:role==='employee'?hiddenStock:uncertainStock},
    {id:'stock-ambiguous-warehouse',question:'موجودی استپلر60P در انبار هم‌نام را بگو',expect:role==='employee'?hiddenStock:uncertainStock},
    {id:'export-source',question:role==='employee'?'موجودی استپلر60P در انبار قطعات آزمون چقدر است؟':mainInventory,
      expect:role==='employee'?openStock:finalStock,thread:'report-export'},
    {id:'export-followup',question:excelFollowup,expect:role==='employee'?{text:/مجوز|دسترسی/}
      :{source:finalStock.source,text:/خروجی اکسل/,download:1120},thread:'report-export'},
    {id:'shortage-first',question:'کسری برنامه AP-DEMO-09 را نشان بده',expect:plan,thread:'report-export'},
    {id:'shortage-repeat',question:'کسری برنامه AP-DEMO-09 را بگو',expect:plan,thread:'report-export'},
    {id:'export-after-shortage',question:excelFollowup,expect:role==='employee'?{text:/مجوز|دسترسی/,forbid:[/AP-DEMO-09/]}
      :unsupportedFile,thread:'report-export'},
    {id:'export-without-prior',question:excelFollowup,expect:{text:/کدام|نام گزارش|ابتدا|گزارش قبلی|بفرست/}},
    {id:'leave-repeat-same',question:'مرخصی‌های من در آذر ۱۴۰۵ را نشان بده',expect:history,thread:'leave'},
  ];
}

function requireCheck(condition,code) {
  if (!condition) throw new Error(code);
}

async function downloadFile(origin,cookie,artifact,signal,amount) {
  requireCheck(artifact?.format==='xlsx' && typeof artifact.href==='string','artifact-format');
  const url=new URL(artifact.href,origin);
  requireCheck(url.origin===origin && url.pathname===exportPath && !url.username && !url.password,'artifact-target');
  const result=await fetch(url,{headers:{cookie,origin},redirect:'error',signal});
  requireCheck(result.ok && result.headers.get('content-type')?.startsWith(xlsxMime),'artifact-http-'+result.status);
  const book=XLSX.read(await result.arrayBuffer(),{type:'array'});
  const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]);
  const [stock,total]=rows;
  requireCheck(rows.length===2 && stock['انبار']==='محصول نهایی' && stock['کد کالا']==='ACC-SP60' &&
    stock['کالا']==='استپلر60P' && stock['موجودی']===amount && stock['واحد']==='عدد' &&
    total['انبار']==='جمع' && total['موجودی']===amount && total['واحد']==='عدد','artifact-content');
}

async function execute(origin,cookie,conversationId,example) {
  const signal=AbortSignal.timeout(45000);
  const response=await fetch(origin+chatPath,{
    method:'POST',headers:{cookie,origin,'content-type':'application/json'},redirect:'error',signal,
    body:JSON.stringify({question:example.question,mode:'auto',requestId:crypto.randomUUID(),conversationId}),
  });
  requireCheck(response.ok && response.body && response.headers.get('content-type')?.includes('ndjson'),'http-'+response.status);
  const reader=response.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const expected=example.expect;
  let buffer='',answer='',bytes=0,sources=0,artifacts=0,done=false;
  async function frameFrom(line) {
    if (!line.trim()) return;
    const frame=JSON.parse(line);
    requireCheck(!done,'frame-after-done');
    requireCheck(frame.type!=='error','assistant-error');
    switch(frame.type) {
      case 'source': {
        requireCheck(typeof frame.source?.href==='string' && typeof frame.source.label==='string' && frame.source.label.trim() && Number.isFinite(Date.parse(frame.source.readAt)),'source-format');
        const url=new URL(frame.source.href,origin);
        requireCheck(url.origin===origin,'source-target');
        if (expected.source) {
          requireCheck(url.searchParams.get('view')===expected.source.view &&
            (!expected.source.stockWarehouse || url.searchParams.get('stockWarehouse')===expected.source.stockWarehouse),'source-domain');
        } else requireCheck(expected.download && url.searchParams.get('view')==='warehouse','unexpected-source');
        sources++;
        break;
      }
      case 'delta':
        requireCheck(typeof frame.text==='string','delta-format');
        if(expected.source && frame.text.trim()) requireCheck(sources>0,'source-after-answer');
        answer+=frame.text;
        break;
      case 'artifact':
        requireCheck(expected.download && !artifacts,'unexpected-artifact');
        await downloadFile(origin,cookie,frame.artifact,signal,expected.download);
        artifacts++;
        break;
      case 'done':
        done=true;
        break;
      default:
        requireCheck(false,'unexpected-frame');
    }
  }
  try {
    for (;;) {
      const {value,done:eof}=await reader.read();
      if (eof) break;
      bytes+=value.byteLength;
      requireCheck(bytes<=maxStreamBytes,'stream-limit');
      buffer+=decoder.decode(value,{stream:true});
      const lines=buffer.split('\n');
      buffer=lines.pop();
      for (const line of lines) await frameFrom(line);
    }
    await frameFrom(buffer+decoder.decode());
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  const text=normal(answer).trim();
  requireCheck(done,'incomplete-turn');
  requireCheck(text,'empty-answer');
  if(expected.source) requireCheck(sources>0,'source-missing');
  if(expected.text) requireCheck(expected.text.test(text),'answer-mismatch');
  if(expected.forbid) requireCheck(expected.forbid.every(value=>!value.test(text)),'unexpected-fact');
  if(expected.download) requireCheck(artifacts===1,'artifact-missing');
}

async function syntheticTarget(seed=seedAssistantAcceptance) {
  const fixture=await startErpAssistantPreview({withHistory:true,provider:acceptanceProvider,seed});
  return {origin:fixture.origin,close:fixture.close,cookies:Object.fromEntries(roles.map(role=>[role,'bpa_session='+acceptanceAccounts[role].session]))};
}

async function target() {
  if (!process.env.BASE_URL) return syntheticTarget();
  const url=new URL(process.env.BASE_URL);
  const hostname=url.hostname.replace(/\.$/,'');
  const loopback=['localhost','127.0.0.1','[::1]'].includes(hostname);
  requireCheck(process.env.ERP_ACCEPTANCE_NONPRODUCTION==='1' && process.env.ERP_ACCEPTANCE_COOKIE_FILE &&
    !url.username && !url.password && url.pathname==='/' && !url.search && !url.hash &&
    !productionHosts.has(hostname) && (url.protocol==='https:' || loopback && url.protocol==='http:'),'staging-config');
  const cookies=JSON.parse(await readFile(process.env.ERP_ACCEPTANCE_COOKIE_FILE,'utf8'));
  requireCheck(roles.every(role=>typeof cookies?.[role]==='string' && /^bpa_session=[\w.~%+:/=-]{1,2048}$/.test(cookies[role])) &&
    new Set(roles.map(role=>cookies[role])).size===roles.length,'staging-cookies');
  return {origin:url.origin,cookies,close:async()=>{}};
}

async function checkCases(origin,cookie,label,examples) {
  const threads=new Map();
  let passed=0;
  for (const example of examples) {
    const conversationId=threads.get(example.thread) ?? crypto.randomUUID();
    if (example.thread) threads.set(example.thread,conversationId);
    try {
      await execute(origin,cookie,conversationId,example);
      passed++;
    } catch(error) {
      const code=/^(?:http-\d{3}|artifact-http-\d{3}|artifact-format|artifact-target|artifact-content|frame-after-done|assistant-error|source-format|source-target|source-domain|unexpected-source|delta-format|source-after-answer|unexpected-artifact|unexpected-frame|stream-limit|incomplete-turn|empty-answer|source-missing|answer-mismatch|unexpected-fact|artifact-missing)$/.test(error?.message)
        ? error.message : 'request-or-parse';
      console.error(label,example.id,code);
    }
  }
  console.log(label,passed+'/'+examples.length);
  return {passed,failed:examples.length-passed};
}

async function main() {
  const {origin,cookies,close}=await target();
  const results=[];
  try {
    for (const role of roles) {
      results.push(await checkCases(origin,cookies[role],role,cases(role)));
    }
  } finally {
    await close();
  }
  // Use a separate fixture for the same owner without a link so the original
  // positive owner cases retain their real permission and data setup.
  if (!process.env.BASE_URL) {
    const unlinked=await syntheticTarget(fixture=>{
      seedAssistantAcceptance(fixture);
      fixture.sql.prepare('DELETE FROM daily_report_penalty_links WHERE user_id=?').run(acceptanceAccounts.owner.user);
    });
    try {
      results.push(await checkCases(unlinked.origin,unlinked.cookies.owner,'owner-unlinked',[unlinkedBalance]));
    } finally {
      await unlinked.close();
    }
  }
  const passed=results.reduce((total,result)=>total+result.passed,0);
  const failed=results.reduce((total,result)=>total+result.failed,0);
  console.log('passed='+passed,'failed='+failed);
  if (failed) process.exitCode=1;
}

await main().catch(error=>{
  console.error(['staging-config','staging-cookies'].includes(error?.message)?error.message:'acceptance-setup');
  process.exitCode=1;
});
