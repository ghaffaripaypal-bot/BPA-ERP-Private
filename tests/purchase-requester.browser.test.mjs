import '../scripts/browser-test-runtime.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE);
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.join(root,'output/purchase-request-requester-20261209');

test('purchase lines show and save the requester on desktop and mobile',{timeout:180000},async t=>{
 await mkdir(out,{recursive:true});
 const server=await createServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),css:{postcss:{plugins:[]}},appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false},optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']}});
 t.after(()=>server.close());await server.listen();
 const url='http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/purchase-requester.html';
 const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url+'?mode=create');
  const first=page.getByLabel('درخواست‌کنندهٔ قلم 1',{exact:true}),second=page.getByLabel('درخواست‌کنندهٔ قلم 2',{exact:true});
  await first.waitFor();
  assert.equal(await first.inputValue(),'usr-ghavamzadeh','a new line starts with its creator');
  assert.equal(await second.inputValue(),'usr-sara','a goods-request line keeps its own requester');
  await first.selectOption('usr-reza');
  const form=page.locator('form').filter({has:first});
  for(const select of await form.getByRole('combobox',{name:/انبار مقصد/}).all())await select.selectOption('LOCAL-W');
  await page.screenshot({path:path.join(out,`create-${width}.png`),fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`no horizontal overflow at ${width}`);
  await form.evaluate(element=>element.requestSubmit());
  await page.waitForFunction(()=>window.__requesterPosts.length===1);
  const posted=await page.evaluate(()=>window.__requesterPosts[0].items.map(item=>item.requesterUserId));
  assert.deepEqual(posted,['usr-reza','usr-sara']);

  await page.goto(url+'?mode=detail');
  const table=page.locator('.purchase-screen-table');
  await table.getByText('درخواست‌کننده: سارا احمدی').waitFor();
  assert.equal(await table.getByText('درخواست‌کننده: رضا کریمی').count(),1);
  assert.equal(await table.getByText('درخواست‌کننده: —').count(),1,'a historical line stays empty');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`no horizontal overflow at ${width}`);
  await table.getByText('درخواست‌کننده: سارا احمدی').scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,`detail-${width}.png`),fullPage:true});

  await page.goto(url+'?mode=receipt');
  await page.locator(".purchase-detail").getByRole("button",{name:"تحویل انبار"}).click();
  const editor=page.locator('.purchase-receipt-editor');
  await editor.getByText('درخواست‌کننده: سارا احمدی').waitFor();
  assert.equal(await editor.getByText('درخواست‌کننده: رضا کریمی').count(),1);
  assert.equal(await editor.getByText('درخواست‌کننده: —').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`no horizontal overflow at ${width}`);
  await editor.getByText('درخواست‌کننده: سارا احمدی').scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,`receipt-${width}.png`),fullPage:true});
  assert.deepEqual(errors,[]);
  await page.close();
 }
});
