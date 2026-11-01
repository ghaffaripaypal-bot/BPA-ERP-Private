import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

test('sterile case documents and explicit closure work in Persian on desktop and mobile',async t=>{
 const root=fileURLToPath(new URL('../',import.meta.url));
 const vite=await createServer({root,configFile:root+'tests/fixtures/operation-vite.config.mjs',css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0}});
 await vite.listen();let browser;
 t.after(async()=>{await browser?.close();await vite.close();});
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
 browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge',args:['--no-proxy-server']});
 const origin='http://127.0.0.1:'+vite.httpServer.address().port;
 await mkdir(root+'output/sterile-case-preview',{recursive:true});
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/tests/fixtures/sterile-case.html',{waitUntil:'commit'});
  await page.getByRole('heading',{name:'دفتر حواله‌های خروج برای استریل',exact:true}).waitFor({timeout:90000});
  await page.getByRole('button',{name:'پرونده و مدارک',exact:true}).click({timeout:10000});
  const drawer=page.getByRole('dialog');await drawer.getByText('رسید انبار شرکت استریل',{exact:true}).first().waitFor();
  const close=drawer.getByRole('button',{name:'بستن پرونده با مدارک کامل',exact:true});assert.equal(await close.isEnabled(),false);
  for(const type of ['exit-form','sterile-request','packing-list','sterile-receipt']){
   await drawer.getByLabel('نوع مدرک',{exact:true}).selectOption(type);
   await drawer.getByLabel('فایل مدرک',{exact:true}).setInputFiles({name:'مدرک آزمایشی.pdf',mimeType:'application/pdf',buffer:Buffer.from('local synthetic file')});
   const old=await drawer.getByRole('link',{name:/مدرک آزمایشی/}).count();
   await drawer.getByRole('button',{name:'افزودن مدرک',exact:true}).click();
   await page.waitForFunction(n=>document.querySelectorAll('.sterile-case-document a').length===n,old+1);
   assert.equal(await close.isEnabled(),type==='sterile-receipt');
  }
  await drawer.screenshot({path:root+`output/sterile-case-preview/case-${width}.png`});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.match(await drawer.evaluate(el=>getComputedStyle(el).fontFamily),/Vazir/);
  await close.click();await drawer.getByText('پرونده با مدارک کامل بسته شد.',{exact:true}).waitFor();
  assert.equal(await drawer.getByLabel('فایل مدرک',{exact:true}).count(),0);
  await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.goto(origin+'/tests/fixtures/sterile-case.html?viewonly',{waitUntil:'commit'});
  await page.getByRole('button',{name:'پرونده و مدارک',exact:true}).click();
  await page.getByRole('dialog').getByText('رسید انبار شرکت استریل',{exact:true}).first().waitFor();
  assert.equal(await page.getByLabel('فایل مدرک',{exact:true}).count(),0);
  assert.deepEqual(errors,[]);await page.close();
 }
});
