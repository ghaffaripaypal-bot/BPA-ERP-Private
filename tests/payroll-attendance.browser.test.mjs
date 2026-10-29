import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const diagnostics=[];
async function eventually(read,label){const deadline=Date.now()+12000;while(Date.now()<deadline){if(await read())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error(`Timed out waiting for ${label}`);}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}

test('attendance renders small pages and searches all received rows in desktop and phone widths',async t=>{
 let browser,context,client;
 const vite=await createViteServer({root,configFile:false,cacheDir:path.join(root,'output/browser-tests/attendance-vite-'+Date.now()),optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','xlsx-js-style','qrcode']},appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
 t.after(async()=>{const errors=[];for(const close of[()=>context?.close(),()=>browser?.close(),()=>vite.close()])try{await close()}catch(error){errors.push(error)}if(errors.length)throw new AggregateError(errors,'Attendance fixture cleanup failed');});
 await vite.listen();await vite.transformRequest('/tests/fixtures/payroll-attendance-harness.tsx');await vite.transformRequest('/app/page.tsx');const vitePort=vite.httpServer.address().port;
 const{chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');browser=await chromium.launch({headless:true,channel:'chrome'});context=await browser.newContext();const page=await context.newPage();client=await context.newCDPSession(page);
 client.on('Runtime.exceptionThrown',e=>diagnostics.push(e.exceptionDetails.text));client.on('Network.loadingFailed',e=>diagnostics.push(e.errorText));await client.send('Runtime.enable');await client.send('Network.enable');
 await page.goto(`http://127.0.0.1:${vitePort}/tests/fixtures/payroll-attendance.html`,{waitUntil:'networkidle'});
 for(const width of [1280,390]){
  await client.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
  if(width===390)await page.reload({waitUntil:'networkidle'});
  const pageSize=width===390?20:100;
  await eventually(()=>evaluate(client,`document.querySelectorAll('.payroll-page .responsive-table tbody tr').length===${pageSize}`),`initial ${pageSize} rows`).catch(async error=>{console.error('ATTENDANCE_DIAGNOSTICS',diagnostics);console.error('ATTENDANCE_RENDER',await evaluate(client,'({url:location.href,body:document.body.innerText.slice(0,1800)})'));throw error;});
  assert.equal(await evaluate(client,"document.body.innerText.includes('۱٬۵۱۹ رکورد دریافت‌شده')"),true);
  assert.equal(await evaluate(client,"document.documentElement.scrollWidth<=innerWidth"),true);
  assert.equal(await evaluate(client,"document.documentElement.scrollHeight<50000"),true);
  assert.equal(await evaluate(client,"[...document.querySelectorAll('.payroll-page [role=tab]')].every(tab=>tab.getBoundingClientRect().height>=44)"),true);
  assert.equal(await evaluate(client,"document.querySelector('.warehouse-stock-pagination button').getBoundingClientRect().height>=44"),true);
  await evaluate(client,"document.querySelector('.warehouse-stock-pagination button').click()");
  await eventually(()=>evaluate(client,`document.querySelectorAll('.payroll-page .responsive-table tbody tr').length===${pageSize*2}`),'second page');
  await evaluate(client,"(()=>{const input=document.querySelector('input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'کاربر قدیمی قابل جست‌وجو');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await eventually(()=>evaluate(client,"document.querySelectorAll('.payroll-page .responsive-table tbody tr').length===1 && document.querySelector('.payroll-page .responsive-table tbody').textContent.includes('کاربر قدیمی قابل جست‌وجو')"),'searching row 1519');
  await evaluate(client,"(()=>{const input=document.querySelector('input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await eventually(()=>evaluate(client,`document.querySelectorAll('.payroll-page .responsive-table tbody tr').length===${pageSize}`),'search reset');
 }
 await evaluate(client,"location.href='/tests/fixtures/payroll-attendance.html?tab=leaves'");
 await eventually(()=>evaluate(client,"document.querySelector('[role=tab][aria-selected=true]')?.textContent.includes('مرخصی')"),'direct leave tab');
 await evaluate(client,"[...document.querySelectorAll('[role=tab]')].find(tab=>tab.textContent.includes('ثبت غیبت')).click()");
 await eventually(()=>evaluate(client,"location.search==='?tab=absences' && document.querySelector('[role=tab][aria-selected=true]')?.textContent.includes('ثبت غیبت')"),'tab URL update');
 await evaluate(client,'location.reload()');
 await eventually(()=>evaluate(client,"document.querySelector('[role=tab][aria-selected=true]')?.textContent.includes('ثبت غیبت')"),'tab restored after reload');
});
