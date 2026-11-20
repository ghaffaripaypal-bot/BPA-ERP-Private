import test from 'node:test';
import assert from 'node:assert/strict';
// Uses the isolated fixture server; no requests or records reach production.
const base=process.env.BPA_FIXTURE_ORIGIN || 'http://127.0.0.1:4185';
test('daily production distinguishes unavailable catalog products at desktop and mobile widths',async()=>{
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL || 'msedge'});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.addInitScript(()=>sessionStorage.setItem('bpa-harness-auth','1'));
  await page.route('**/api/**',r=>r.fulfill({json:{records:[],definitions:[],personnel:[],shifts:[]}}));
  await page.goto(base+'/tests/fixtures/production-interaction.html?view=forms&availability');
  const unavailable=page.locator('[data-production-unavailable]');
  await unavailable.locator('summary').click();
  const text=await unavailable.innerText();
  assert.ok(text.includes('Stapler 60') && text.includes('Polymer Clips M'));
  assert.equal(await page.locator('[data-review-target="exit-order"] option[value]:not([value=""])').count(),1);
  await page.close();
 }}finally{await browser.close();}
});
