import test from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {fileURLToPath} from 'node:url';import {mkdir} from 'node:fs/promises';
test('fractional roll shortage remains visible in the actual supply UI on desktop and mobile',async t=>{
 const root=fileURLToPath(new URL('../',import.meta.url)),vite=await createServer({root,configFile:root+'tests/fixtures/operation-vite.config.mjs',css:{postcss:{plugins:[]}},cacheDir:root+'output/browser-remediation-cache/supply-roll',optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,watch:null}});await vite.listen();let browser;t.after(async()=>{await browser?.close();await vite.close();});
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'chrome',args:['--no-proxy-server']});await mkdir(root+'output/approved-mappings-02261',{recursive:true});
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/production-supply.html',{waitUntil:'commit'});const row=page.locator('tbody tr').filter({hasText:'EL022'});await row.waitFor({timeout:90000});
  assert.equal((await row.locator('[data-label="نیاز BOM"]').textContent()).trim(),'۰٫۰۰۰۲۲');assert.equal((await row.locator('[data-label="کسری"] strong').textContent()).trim(),'۰٫۰۰۰۲۲ کسری');assert.equal((await row.locator('[data-label="کسری"] small').textContent()).trim(),'ماندهٔ قابل درخواست: ۰٫۰۰۰۲۲');
  await page.getByLabel('فقط اقلام دارای کسری',{exact:true}).check();assert.equal(await row.count(),1);
  await page.screenshot({path:root+`output/approved-mappings-02261/roll-${width}.png`,fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.match(await row.evaluate(e=>getComputedStyle(e).fontFamily),/Vazir/);assert.deepEqual(errors,[]);await page.close();
 }
});
