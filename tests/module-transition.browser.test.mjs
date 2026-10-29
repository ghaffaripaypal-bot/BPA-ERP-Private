import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const out='output/browser-remediation-20261029/module-transition';

// Catches previous-product routes overriding a valid new-product selection and POST identity.
test('ModuleForm preserves requested module and submitted identity across delayed product routes',{timeout:180000},async t=>{
  await mkdir(out,{recursive:true});
  const server=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,cacheDir:out+'/vite-cache',appType:'spa',logLevel:'error',css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,entries:['tests/fixtures/module-transition.html'],include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
  await server.listen();t.after(()=>server.close());const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
  const evidence=[];
  for(const width of [1440,390])await t.test(`selection and POST at ${width}px`,async()=>{
    const page=await browser.newPage({viewport:{width,height:1000}});try{
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/api/module-records?optionsFor=*',async route=>{const product=new URL(route.request().url()).searchParams.get('optionsFor'),labels=product==='استپلر 60P'?['QC مرحلهٔ نهایی','ربات سوزن']:['پیش تولید ماژول 1 سایز 5','تست نشتی'];await route.fulfill({json:{active:true,versionId:'LOCAL-TEST',routes:labels.map(label=>({label,title:label,group:'main',parts:[]}))}})});
      await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/module-transition.html');
      const form=page.locator('.module-form'),product=form.locator('select').filter({has:page.locator('option[value="استپلر 60P"]')}),module=form.locator('select[name="moduleName"]');
      let ready=page.waitForResponse(r=>new URL(r.url()).searchParams.get('optionsFor')==='استپلر 60P');await product.selectOption('استپلر 60P');await(await ready).finished();
      await module.selectOption('QC مرحلهٔ نهایی');await form.locator('#module-total-count').fill('200');await form.locator('#module-healthy-count').fill('200');
      await product.selectOption('تروکار 5');await module.selectOption('تست نشتی');
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await module.inputValue(),'تست نشتی','fast route response must not replace the explicitly selected new-product module');
      ready=page.waitForResponse(r=>new URL(r.url()).searchParams.get('optionsFor')==='استپلر 60P');await product.selectOption('استپلر 60P');await(await ready).finished();await module.selectOption('QC مرحلهٔ نهایی');await form.locator('#module-total-count').fill('200');await form.locator('#module-healthy-count').fill('200');
      await page.evaluate(()=>window.__moduleTransition.held.add('تروکار 5'));
      await product.selectOption('تروکار 5');await module.selectOption('تست نشتی');
      await page.waitForFunction(()=>window.__moduleTransition.pending.some(p=>p.product==='تروکار 5'));
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await product.inputValue(),'تروکار 5');
      assert.equal(await module.inputValue(),'تست نشتی','old product route defaults must not overwrite the newly selected module');
      await page.evaluate(()=>window.__moduleTransition.release('تروکار 5'));
      await form.getByLabel('تعداد کل کانولا',{exact:true}).waitFor();
      assert.equal(await module.inputValue(),'تست نشتی','arrival of the correct routes must preserve the selected module');
      await form.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();await page.locator('[data-personnel-id="PERSON-1"]').click();
      await form.getByLabel('تعداد کل کانولا',{exact:true}).fill('10');await form.getByLabel('نشتی کانولا',{exact:true}).fill('2');
      await form.getByRole('button',{name:'ثبت آمار',exact:true}).click();
      await page.waitForFunction(()=>window.__moduleTransition.posts.length===1);
      const payload=await page.evaluate(()=>window.__moduleTransition.posts[0]);
      assert.equal(payload.productName,'تروکار 5');assert.equal(payload.moduleName,'تست نشتی');assert.equal(payload.totalCount,10);assert.equal(payload.healthyCount,8);assert.equal(payload.recordMode,'statistics_only');
      assert.deepEqual(payload.leakTests,[{part:'canula',totalCount:10,leakCount:2}]);
      await page.evaluate(()=>window.__moduleTransition.held.add('استپلر 60P'));
      await product.selectOption('استپلر 60P');await page.waitForFunction(()=>window.__moduleTransition.pending.some(p=>p.product==='استپلر 60P'));
      ready=page.waitForResponse(r=>new URL(r.url()).searchParams.get('optionsFor')==='تروکار 5');await product.selectOption('تروکار 5');await(await ready).finished();await module.selectOption('تست نشتی');
      await form.getByLabel('تعداد کل کانولا',{exact:true}).fill('10');await form.getByLabel('نشتی کانولا',{exact:true}).fill('2');
      ready=page.waitForResponse(r=>new URL(r.url()).searchParams.get('optionsFor')==='استپلر 60P');await page.evaluate(()=>window.__moduleTransition.release('استپلر 60P'));await(await ready).finished();
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await product.inputValue(),'تروکار 5');assert.equal(await module.inputValue(),'تست نشتی','late response from old product must be ignored');assert.equal(await form.getByLabel('تعداد کل کانولا',{exact:true}).inputValue(),'10');
      assert.deepEqual(errors,[]);evidence.push({width,selectedProduct:await product.inputValue(),selectedModule:await module.inputValue(),payload});
      await page.screenshot({path:out+'/selected-'+width+'.png',fullPage:false});
    }finally{await page.close()}
  });
  await writeFile(out+'/evidence.json',JSON.stringify(evidence,null,2));
});
