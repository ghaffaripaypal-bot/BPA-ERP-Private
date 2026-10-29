import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
test('FIN13 manual unmeasured payroll minutes stay unknown and never produce a matched reconciliation',{timeout:150000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{const page=await browser.newPage();for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});await page.goto(server.url+'/tests/fixtures/payroll-attendance.html?tab=reconciliation&manual=1');
  await page.locator('[data-advance-period] label:nth-child(2) select').selectOption('7');
  await page.getByText('نیازمند محاسبه تردد دستی',{exact:true}).waitFor();
  assert.equal(await page.locator('tbody td').filter({hasText:/^تطبیق$/}).count(),0);
  await page.getByRole('tab',{name:'حضور و غیاب',exact:true}).click();
  const row=page.locator('article').filter({has:page.getByRole('heading',{name:'ریز حضور و غیاب',exact:true})}).locator('tbody tr').first();
  assert.match(await row.innerText(),/تردد دستی/);assert.equal(await row.locator('td').filter({hasText:/^نامشخص$/}).count(),3);
 }}finally{await browser.close();await server.close();}
});
