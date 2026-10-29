import test from 'node:test';
import assert from 'node:assert/strict';
test('opening source and count correction remain usable on desktop/mobile without changing original quantity',async()=>{
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge'});
 try{for(const width of [1440,390]){
  const p=await browser.newPage({viewport:{width,height:950}});
  await p.goto((process.env.BPA_FIXTURE_ORIGIN||'http://127.0.0.1:4185')+'/tests/fixtures/assembly-opening.html');
  await p.getByRole('button',{name:'مشاهدهٔ موجودی مبنا',exact:true}).click();
  await p.getByLabel('جست‌وجوی قطعه یا ماژول',{exact:true}).fill('ربات');
  await p.locator('tbody tr').first().waitFor();
  assert.equal(await p.locator('tbody tr').count(),1);
  await p.getByRole('button',{name:'ثبت شمارش',exact:true}).click();
  await p.getByLabel('تعداد شمارش‌شده',{exact:true}).fill('12');
  await p.getByLabel('علت اصلاح',{exact:true}).fill('شمارش فیزیکی آزمایشی');
  await p.getByRole('button',{name:'ثبت شمارش با سابقه',exact:true}).click();
  await p.getByRole('status').waitFor();
  assert.match(await p.locator('tbody').innerText(),/اصلاح‌شده/);
  assert.match(await p.locator('tbody').innerText(),/موقتاً صفر شده/);
  await p.close();
 }}finally{await browser.close();}
});
