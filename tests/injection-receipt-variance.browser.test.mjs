import test from 'node:test';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');

test('counted injection receipt and discrepancy review keep both quantities visible on mobile and desktop',async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge'});
 try{
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:950}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto((process.env.BPA_VARIANCE_FIXTURE_ORIGIN||'http://127.0.0.1:4185')+'/tests/fixtures/warehouse-qc-readiness.html?mode=variance');
   await page.getByLabel('تعداد واقعی تحویل به کلین‌روم').fill('9');
   await page.getByLabel('علت مغایرت تعداد').fill('شمارش مجدد تحویل');
   await page.getByRole('button',{name:'ثبت ورود انبار',exact:true}).click();
   await page.getByText('دریافت بچ و ورود به انبار ثبت شد.',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>JSON.parse(document.body.dataset.post).countedQuantity),'9');
   await page.getByRole('button',{name:'دفتر مغایرت تحویل تزریق به کلین‌روم'}).click();
   const row=page.getByRole('row').filter({hasText:'شمارش مجدد تحویل'});
   await row.getByLabel('توضیح نهایی').fill('منشأ اختلاف شناسایی شد');
   await row.getByRole('button',{name:'بستن مغایرت'}).click();
   await page.getByText('مغایرتی با این وضعیت ثبت نشده است.').waitFor();
   await page.getByLabel('وضعیت مغایرت').selectOption('closed');
   await page.getByRole('cell').filter({hasText:'منشأ اختلاف شناسایی شد'}).waitFor();
   assert.deepEqual(errors,[]);await page.close();
  }
 }finally{await browser.close();}
});
