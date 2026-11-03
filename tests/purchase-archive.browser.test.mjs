import test from 'node:test';import assert from 'node:assert/strict';import {mkdir} from 'node:fs/promises';import {createServer} from 'vite';import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
test('PUR08 all roles use disjoint terminal archive and fixed filters at 1440/390',{timeout:180000},async t=>{
 const out='output/pur08-20261103';await mkdir(out,{recursive:true});
 const server=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:fileURLToPath(new URL('fixtures/operation-vite.config.mjs',import.meta.url)),css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,hmr:false}});await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch({channel:'msedge',headless:true});t.after(()=>browser.close());
 for(const width of [1440,390])for(const role of ['manager','buyer','receiver','requester']){
  t.diagnostic(`PUR08 ${role} ${width}`);
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/purchase-archive.html?role=${role}`,{waitUntil:'domcontentloaded',timeout:60000});
  const archive=page.locator('.purchase-archive');await archive.waitFor({timeout:60000});
  for(const status of ['received','rejected','cancelled']){const cell=archive.getByText('PR-'+status,{exact:true});assert.equal(await cell.count(),1,role+':'+status);await cell.scrollIntoViewIfNeeded();assert.equal(await cell.isVisible(),true);}
  for(const status of ['pending','purchased','partially_received'])assert.equal(await archive.getByText('PR-'+status,{exact:true}).count(),0,role+':'+status);
  const toggle=page.getByRole('button',{name:'جست‌وجو و فیلتر درخواست‌ها'});if(await toggle.isVisible())await toggle.click();
  const select=page.getByRole('combobox',{name:'وضعیت',exact:true});assert.deepEqual(await select.locator('option').evaluateAll(rows=>rows.map(row=>row.value)),['all','rejected','received','cancelled']);
  for(const status of ['received','rejected','cancelled']){await select.selectOption(status);assert.equal(await archive.locator('tbody tr').filter({hasText:'PR-'}).count(),1);assert.equal(await archive.getByText('PR-'+status,{exact:true}).count(),1);}
  await select.selectOption('all');await page.getByRole('button',{name:'آزمون باز',exact:true}).click();
  for(const status of ['pending','purchased','partially_received'])assert.equal(await page.getByText('PR-'+status,{exact:true}).count(),1,role+':'+status);
  for(const status of ['received','rejected','cancelled'])assert.equal(await page.getByText('PR-'+status,{exact:true}).count(),0,role+':'+status);
  await page.getByRole('button',{name:'آزمون آرشیو',exact:true}).click();assert.match(await archive.innerText(),/لغوشده/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);
  if(role==='manager'){await archive.scrollIntoViewIfNeeded();await page.screenshot({path:out+`/archive-${width}.png`});}
  const cancelledRow=archive.locator('tr').filter({has:page.getByText('PR-cancelled',{exact:true})}),details=cancelledRow.getByRole('button',{name:'مشاهده جزئیات'});
  if(!await details.isVisible())await cancelledRow.getByRole('button',{name:'نمایش جزئیات',exact:true}).click();
  await details.click();
  const progress=page.locator('.purchase-progress');await progress.waitFor();assert.match(await progress.innerText(),/نتیجه:.*لغو/s);assert.doesNotMatch(await progress.innerText(),/اقدام بعدی|در انتظار/);
  await page.close();
 }
});
