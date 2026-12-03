import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';

test('purchase archive and detail can browse 306 events without duplicate milestones or losing a page on retry',async t=>{
 const server=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:fileURLToPath(new URL('fixtures/operation-vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
 await server.listen();t.after(()=>server.close());
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'chrome',headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});t.after(()=>page.close());
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/purchase-archive.html?journal=1`);
  const panel=page.locator('.purchase-history'),more=panel.getByRole('button',{name:/رویدادهای قدیمی‌تر/});
  await panel.getByText('شرح گردش 306',{exact:true}).waitFor({state:'attached'});assert.equal(await panel.getByText('ثبت درخواست',{exact:true}).count(),0);
  await page.evaluate(()=>{window.failNextHistory=true;});await more.click();
  await panel.getByRole('alert').waitFor();await more.click();
  const next=panel.getByRole('button',{name:'صفحه بعد'});await next.waitFor();
  for(let i=0;i<3;i++)await next.click();
  await panel.getByText('شرح گردش 219',{exact:true}).waitFor({state:'attached'});
  const archiveRow=page.locator('.purchase-archive tbody tr').filter({hasText:'PR-received'});
  const open=archiveRow.getByRole('button',{name:'مشاهده جزئیات'});
  if(!await open.isVisible())await archiveRow.getByRole('button',{name:'نمایش جزئیات',exact:true}).click();
  await open.click();
  const timeline=page.locator('.purchase-history-list').filter({has:page.getByRole('heading',{name:'تاریخچه درخواست',exact:true})});
  await timeline.getByText(/شرح گردش 219$/).waitFor();
  for(const last of [139,59]){
   await timeline.getByRole('button',{name:/رویدادهای قدیمی‌تر/}).click();await timeline.getByText(new RegExp('شرح گردش '+last+'$')).waitFor();
  }
  await timeline.getByRole('button',{name:/رویدادهای قدیمی‌تر/}).click();
  const complete=page.locator('.purchase-history-list').filter({has:page.getByRole('heading',{name:'تاریخچه کامل درخواست'})});
  await complete.getByText('ثبت درخواست',{exact:true}).waitFor();
  assert.equal(await complete.locator('time').count(),306);assert.equal(await complete.getByRole('button',{name:/قدیمی‌تر/}).count(),0);
  assert.match(await complete.locator('time').first().locator('..').innerText(),/شرح گردش 306/);
 }
});
