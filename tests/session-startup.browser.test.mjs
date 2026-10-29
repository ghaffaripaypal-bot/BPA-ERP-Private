import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
async function eventually(read,label){const deadline=Date.now()+30000;while(Date.now()<deadline){if(await read())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error(`Timed out waiting for ${label}`);}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}


test('startup recovers from stalled headers/body with an explicit manual retry on desktop and mobile',async t=>{
 let browser,context,client;
 const out=path.join(root,'output/session-startup-02213');await mkdir(out,{recursive:true});
 const vite=await createViteServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),appType:'spa',logLevel:'error',css:{postcss:{plugins:[]}},cacheDir:root+'/output/browser-remediation-cache/session-startup',optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','qrcode','xlsx-js-style','xlsx']},server:{host:'127.0.0.1',port:0}});
 t.after(async()=>{await context?.close();await browser?.close();await vite.close();});
 await vite.listen();await vite.warmupRequest('/tests/fixtures/session-startup-harness.tsx');await vite.waitForRequestsIdle();const port=vite.httpServer.address().port;
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'chrome'});context=await browser.newContext();const page=await context.newPage();client=await context.newCDPSession(page);
 for(const width of [1280,390]){
  await client.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});await client.send('Page.navigate',{url:`http://127.0.0.1:${port}/tests/fixtures/session-startup.html${width<600?'?body=1':''}`});
  await eventually(()=>evaluate(client,"document.body?.dataset.sessionReads==='1'"),'session read');
  assert.equal(await evaluate(client,"!!document.querySelector('.session-loading')"),true);
  await eventually(()=>evaluate(client,"document.querySelector('[role=alert]')?.textContent.includes('۲۰ ثانیه')"),'bounded startup error');
  assert.equal(await evaluate(client,"document.body.dataset.sessionReads"),'1','no automatic request loop');
  assert.equal(await evaluate(client,"document.querySelector('a[href=\"/connection-check.html\"]')!==null"),true);
  assert.equal(await evaluate(client,'document.documentElement.scrollWidth<=innerWidth'),true);
  const shot=await client.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(out,`startup-${width}.png`),Buffer.from(shot.data,'base64'));
  await evaluate(client,"[...document.querySelectorAll('button')].find(b=>b.textContent==='تلاش دوباره برای اتصال').click()");
  await eventually(()=>evaluate(client,"document.querySelector('input[type=password]')!==null"),'login after explicit retry');
  assert.equal(await evaluate(client,"document.body.dataset.sessionReads"),'2');
 }
 await client.send('Page.navigate',{url:`http://127.0.0.1:${port}/connection-check.html`});await eventually(()=>evaluate(client,"!!document.querySelector('#run')"),'diagnostic');
 await evaluate(client,`window.__requests=[];window.__broken=true;window.fetch=async(url,init)=>{window.__requests.push({url,credentials:init.credentials,method:init.method});if(url==='/')return new Response('<script src="/_next/static/test.js"><'+'/script><script src="https://unrelated.example/skip.js"><'+'/script>');if(url==='/api/auth/me')return Response.json({user:null},{status:401});if(window.__broken)throw new TypeError('Failed to fetch');return new Response('test');};document.querySelector('#run').click();`);
 await eventually(()=>evaluate(client,"document.querySelector('#summary').textContent.includes('بعضی دریافت‌ها')"),'failed asset identified');
 assert.equal(await evaluate(client,"document.querySelectorAll('#rows tr').length"),3);
 assert.equal(await evaluate(client,"window.__requests.every(r=>r.method==='GET'&&r.credentials==='omit'&&!String(r.url).startsWith('https:'))"),true,'public same-origin reads without session');
 assert.equal(await evaluate(client,"document.querySelector('#rows').textContent.includes('قطع ارتباط هنگام دریافت')"),true);
 const diag=await client.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(out,'diagnostic-mobile.png'),Buffer.from(diag.data,'base64'));
 await evaluate(client,"window.__broken=false;document.querySelector('#run').click()");await eventually(()=>evaluate(client,"document.querySelector('#summary').textContent.includes('همهٔ دریافت‌ها موفق')"),'diagnostic retry');
 assert.equal(await evaluate(client,"document.querySelectorAll('#rows tr').length"),3,'retry replaces old results');
});
