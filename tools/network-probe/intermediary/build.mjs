import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {ASSETS} from '../assets.mjs';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const target = process.argv[2] || 'intermediary';
if (!['intermediary', 'netafraz'].includes(target)) throw Error('Unknown diagnostic target');
const out = path.join(root, 'output/network-20261015', target);
fs.mkdirSync(out, {recursive:true});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const assets = ASSETS.map((name, index) => {const bytes=fs.readFileSync(path.join(root,'dist/client',name));return {index,name:name.split('/').pop(),bytes:bytes.length,hash:hash(bytes)};});
const control = Buffer.from('BPA public network control 20261015\\n'.repeat(32768));
const script = `
const assets=${JSON.stringify(assets)},control=${JSON.stringify({name:'فایل کنترل هاست',bytes:control.length,hash:hash(control)})};
const rows=document.querySelector('#rows'),status=document.querySelector('#status'),report=document.querySelector('#report'),buttons=[...document.querySelectorAll('button')];
async function check(asset,isControl=false,isMirror=false){
 const row=document.createElement('tr');row.innerHTML='<td></td><td>در حال دریافت…</td><td>—</td><td>—</td>';row.cells[0].textContent=asset.name;rows.append(row);
 const start=performance.now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
 try{
  const url=isMirror?'files/'+encodeURIComponent(asset.name):'proxy.php?'+(isControl?'control=1':'asset='+asset.index);
  const r=await fetch(url,{cache:'no-store',credentials:'omit',signal:controller.signal}),body=await r.arrayBuffer();
  if(!r.ok){let detail='';try{const j=JSON.parse(new TextDecoder().decode(body));detail=typeof j.error==='string'?j.error:'';}catch{}throw Error('خطای '+r.status+(detail?' — '+detail:''));}
  const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',body))].map(x=>x.toString(16).padStart(2,'0')).join('');
  if(body.byteLength!==asset.bytes||digest!==asset.hash)throw Error('محتوای فایل مطابقت ندارد');
  const ms=Math.round(performance.now()-start);row.cells[1].textContent='کامل و مطابق اصل';row.cells[1].className='ok';row.cells[2].textContent=ms+' ms';row.cells[3].textContent=isMirror?'مستقیم از نت‌افراز':r.headers.get('x-bpa-upstream-ms')||'—';
  return {name:asset.name,ok:true,bytes:body.byteLength,ms,upstreamMs:r.headers.get('x-bpa-upstream-ms'),mirror:isMirror};
 }catch(e){row.cells[1].textContent=e.name==='AbortError'?'پایان مهلت ۲۵ ثانیه':e.message;row.cells[1].className='fail';return {name:asset.name,ok:false,error:row.cells[1].textContent,ms:Math.round(performance.now()-start),mirror:isMirror};}
 finally{clearTimeout(timer);}
}
for(const button of buttons)button.onclick=async()=>{buttons.forEach(b=>b.disabled=true);rows.replaceChildren();report.textContent='';status.textContent='آزمون در حال انجام است…';try{const results=button.id==='control'? [await check(control,true)]:await Promise.all(assets.map(a=>check(a,false,button.id==='mirror')));const failed=results.filter(r=>!r.ok).length;status.textContent=failed?'تعداد ناموفق: '+failed:'همهٔ فایل‌های انتخاب‌شده کامل دریافت شدند.';report.textContent=JSON.stringify({time:new Date().toISOString(),mode:button.id,results},null,2);}finally{buttons.forEach(b=>b.disabled=false);}};
`;
const cspHash=createHash('sha256').update(script).digest('base64');
const html=`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${cspHash}'; style-src 'unsafe-inline'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'"><title>آزمون واسط اتصال BPA</title><style>@font-face{font-family:Vazir;src:url(Vazir.ttf);font-display:swap}*{box-sizing:border-box}body{background:#f3f7f8;color:#173c55;font:15px/1.9 Vazir,Tahoma;margin:0;padding:20px}main{max-width:1000px;margin:auto;background:white;padding:24px;border-radius:16px}h1{font-size:24px}button,a{font:inherit;display:inline-block;padding:10px 16px;border-radius:8px;margin:5px}button{background:#14758a;color:white;border:0;cursor:pointer}button:disabled{opacity:.5}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:right}table{width:100%;border-collapse:collapse}td:first-child{direction:ltr;text-align:left;font-size:12px;overflow-wrap:anywhere}.ok{color:#176d45}.fail{color:#a52e2e}pre{direction:ltr;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;font:12px monospace}#status{background:#edf6f8;padding:12px;border-radius:8px}@media(max-width:600px){body{padding:6px}main{padding:12px}td,th{padding:4px;font-size:11px}}</style><main><h1>آزمون واسط اتصال BPA</h1><p>این مسیر آزمایشی روی هاست شرکت است و فقط هشت فایل عمومی نسخهٔ ۰٫۲۲٫۱۳ را از Cloudflare می‌گیرد. هیچ فرم، نشست، اطلاعات شخصی یا API منتقل نمی‌شود؛ فایل‌های دریافتی اجرا نمی‌شوند.</p><p>فایل کنترل فقط از خود هاست می‌آید. سپس دریافت هم‌زمان فایل‌های برنامه را از مسیر واسط مقایسه کنید. این آزمایش، انتقال ERP یا تأیید کارکرد فرم‌ها نیست.</p><button id="control">تست فایل کنترل هاست</button><button id="assets">دریافت ۸ فایل از واسط</button><a href="https://erp.evotecmed.com/connection-check" target="_blank" rel="noreferrer">آزمون مستقیم Cloudflare</a><p id="status" role="status">آمادهٔ آزمون</p><table><thead><tr><th>فایل</th><th>نتیجه</th><th>کل مسیر</th><th>هاست تا Cloudflare (ms)</th></tr></thead><tbody id="rows"></tbody></table><details><summary>جزئیات</summary><pre id="report"></pre></details><p>این مسیر موقت در ۱۸ اکتبر ۲۰۲۶ غیرفعال می‌شود.</p></main><script>${script}</script></html>`;
fs.writeFileSync(path.join(out,'index.html'),html);
if (target === 'netafraz') {
 const labeled=html.replaceAll('هاست شرکت','هاست نت‌افراز').replace('<button id="assets">دریافت ۸ فایل از واسط</button>','<button id="assets">دریافت ۸ فایل از واسط زنده</button><button id="mirror">دریافت ۸ فایل ثابت از نت‌افراز</button>').replace('فایل کنترل فقط از خود هاست می‌آید.','فایل کنترل فقط از خود هاست می‌آید. گزینهٔ فایل ثابت، نسخهٔ دقیق فایل‌های عمومی را از خود نت‌افراز می‌گیرد و هنگام آزمون به Cloudflare وصل نمی‌شود.');
 fs.writeFileSync(path.join(out,'index.html'),labeled.replace('این مسیر موقت در ۱۸ اکتبر ۲۰۲۶ غیرفعال می‌شود.','واسط زنده در ۱۸ اکتبر ۲۰۲۶ غیرفعال می‌شود؛ نسخهٔ ثابت پس از پایان آزمون برداشته خواهد شد.'));
 fs.mkdirSync(path.join(out,'files'),{recursive:true});
 for(const asset of assets) fs.copyFileSync(path.join(root,'dist/client',ASSETS[asset.index]),path.join(out,'files',asset.name));
}
fs.copyFileSync(fileURLToPath(new URL('./proxy.php',import.meta.url)),path.join(out,'proxy.php'));
fs.copyFileSync(path.join(root,'dist/client/fonts/Vazir.ttf'),path.join(out,'Vazir.ttf'));
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({assets,control:{bytes:control.length,hash:hash(control)}},null,2));
console.log(JSON.stringify({out,assets:assets.length,files:['index.html','proxy.php','Vazir.ttf'],controlBytes:control.length}));
