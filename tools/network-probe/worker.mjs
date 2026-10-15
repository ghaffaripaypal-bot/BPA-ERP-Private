// Public diagnostics only. The former authenticated preview is retired.
import {ASSETS} from './assets.mjs';
export {ASSETS};

const script = `
(()=>{'use strict';
const paths=${JSON.stringify(ASSETS)};
const buttons=[...document.querySelectorAll('button[data-mode]')];
const rows=document.getElementById('rows'),status=document.getElementById('status'),report=document.getElementById('report');
let running=false,results=[];
async function check(path){
 const tr=document.createElement('tr');
 for(const text of [path.split('/').pop(),'در حال دریافت…','—']){const td=document.createElement('td');td.textContent=text;tr.append(td);}rows.append(tr);
 const start=performance.now(),controller=new AbortController();let timer;
 try{
  const result=await Promise.race([(async()=>{const response=await fetch(path,{cache:'no-store',credentials:'omit',signal:controller.signal});const bytes=(await response.arrayBuffer()).byteLength;return{response,bytes};})(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('پایان مهلت ۱۲ ثانیه'));},12000);})]);
  const ms=Math.round(performance.now()-start),ok=result.response.ok;
  tr.cells[1].textContent=ok?'دریافت کامل ('+result.bytes.toLocaleString('fa-IR')+' بایت)':'خطای '+result.response.status;
  tr.cells[1].className=ok?'ok':'fail';
  tr.cells[2].textContent=(ms/1000).toLocaleString('fa-IR')+' ثانیه';
  results.push({path,ok,status:result.response.status,bytes:result.bytes,ms,encoding:result.response.headers.get('content-encoding'),edge:result.response.headers.get('cf-ray')});
 }catch(error){const ms=Math.round(performance.now()-start);tr.cells[1].textContent=error.name==='AbortError'?'پایان مهلت ۱۲ ثانیه':error.message==='Failed to fetch'?'قطع ارتباط':error.message;tr.cells[1].className='fail';tr.cells[2].textContent=(ms/1000).toLocaleString('fa-IR')+' ثانیه';results.push({path,ok:false,ms,error:tr.cells[1].textContent});}
 finally{clearTimeout(timer);}
}
for(const button of buttons)button.addEventListener('click',async()=>{
 if(running)return;running=true;buttons.forEach(b=>b.disabled=true);rows.replaceChildren();results=[];report.textContent='';
 const mode=button.dataset.mode,start=performance.now();status.textContent=mode==='sequential'?'دریافت یکی‌یکی؛ حداکثر حدود دو دقیقه…':'دریافت هم‌زمان؛ حدود ۱۲ ثانیه…';
 try{if(mode==='sequential'){for(const path of paths)await check(path);}else await Promise.all(paths.map(check));
 const failed=results.filter(r=>!r.ok).length;status.textContent=failed?'از ۸ فایل، '+failed.toLocaleString('fa-IR')+' فایل دریافت نشد.':'هر ۸ فایل کامل دریافت شدند.';
 report.textContent=JSON.stringify({probe:'20261015.1',mode,time:new Date().toISOString(),ms:Math.round(performance.now()-start),results},null,2);
 }finally{running=false;buttons.forEach(b=>b.disabled=false);}
});
})();`;

const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>مقایسهٔ روش دریافت فایل‌های BPA</title><style>
@font-face{font-family:Vazir;src:url('/fonts/Vazir.ttf')}*{box-sizing:border-box}body{margin:0;padding:20px;background:#f3f7f8;color:#173c55;font:15px/1.9 Vazir,Tahoma,sans-serif}main{max-width:1000px;margin:auto;padding:24px;background:white;border:1px solid #d8e2e7;border-radius:16px}h1{font-size:23px}button{font:inherit;background:#14758a;color:white;border:0;border-radius:10px;min-height:44px;padding:10px 16px;margin:5px;cursor:pointer}button:disabled{opacity:.55;cursor:wait}#status{padding:12px;background:#edf6f8;border-radius:10px}table{width:100%;border-collapse:collapse}td,th{text-align:right;padding:10px;border-bottom:1px solid #d8e2e7;overflow-wrap:anywhere}td:first-child{direction:ltr;text-align:left;font:12px monospace}.ok{color:#176d45}.fail{color:#a52e2e}pre{white-space:pre-wrap;overflow-wrap:anywhere;direction:ltr;text-align:left;font:12px monospace}@media(max-width:500px){body{padding:8px}main{padding:12px}td,th{font-size:12px;padding:7px}}
</style></head><body><main><h1>مقایسهٔ روش دریافت فایل‌ها</h1><p>این آزمایش فقط هشت فایل عمومیِ نسخهٔ ۰٫۲۲٫۱۳ را می‌خواند؛ اطلاعات حساب ارسال نمی‌شود و هیچ فرم کاری ثبت نمی‌شود. فایل‌ها اجرا نمی‌شوند. نتیجه فقط در همین صفحه می‌ماند.</p><p>هر دو روش را با فیلترشکن خاموش بررسی کنید. موفقیت این آزمون به‌تنهایی تضمین بازشدن همهٔ فرم‌ها نیست.</p><button type="button" data-mode="sequential">دریافت یکی‌یکی</button><button type="button" data-mode="parallel">دریافت هم‌زمان</button><p id="status" role="status" aria-live="polite">روش دریافت را انتخاب کنید.</p><table aria-label="نتیجهٔ مقایسه"><thead><tr><th>فایل</th><th>نتیجه</th><th>زمان</th></tr></thead><tbody id="rows"></tbody></table><details><summary>جزئیات نتیجه</summary><pre id="report"></pre></details><noscript>جاوااسکریپت غیرفعال است.</noscript></main><script>${script}</script></body></html>`;

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if(url.pathname==='/connection-probe/erp'){
      if(!['GET','HEAD'].includes(request.method))return new Response('Preview retired',{status:410});
      const target=new URL('/',url.origin);target.search=url.search;
      return new Response(null,{status:302,headers:{Location:target.href,'Cache-Control':'no-store'}});
    }
    if(url.pathname.startsWith('/connection-probe/erp-api/'))return Response.json({error:'آزمون پایان یافته است؛ صفحه را بازخوانی کنید تا سایت اصلی باز شود.'},{status:410,headers:{'Cache-Control':'no-store'}});
    if (!['/connection-probe', '/connection-probe/'].includes(url.pathname)) {
      return new Response('Not found', { status: 404 });
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script));
    const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
    return new Response(request.method === 'HEAD' ? null : html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'Content-Security-Policy': `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  },
};
