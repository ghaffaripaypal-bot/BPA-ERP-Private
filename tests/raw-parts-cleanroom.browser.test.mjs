import assert from 'node:assert/strict';
import test from 'node:test';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';

test('raw and rework handovers use their selected source at mobile and desktop widths',{timeout:90000},async t=>{
  const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});
  t.after(()=>server.close());
  const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
  const browser=await chromium.launch({headless:true,...(process.env.BPA_BROWSER_CHANNEL?{channel:process.env.BPA_BROWSER_CHANNEL}:{})});
  t.after(()=>browser.close());
  const url=server.url+'/tests/fixtures/warehouse-operations.html';
  for(const width of [390,1440]){
    const rework=width===1440;
    const sourceCode=rework?'WH-REWORK':'WH-RAW';
    const itemId=rework?'REWORK-PIN-LOT':'RAW-PIN-LOT';
    const page=await browser.newPage({viewport:{width,height:900}});
    try {
      await page.goto(url+'?scenario=raw-request');
      await page.getByRole('button',{name:'درخواست قطعه برای کلین‌روم'}).click();
      const source=page.getByLabel('انبار مبدأ');
      assert.equal(await source.locator('option').count(),2);
      await source.selectOption(sourceCode);
      const stock=page.getByLabel('قطعه و سری ساخت');
      await stock.selectOption(itemId);
      assert.equal(await stock.locator('option').count(),2);
      await page.getByLabel('تعداد قطعه').fill('۶');
      await page.getByLabel('توضیحات',{exact:true}).fill('توضیح آزمایشی واحدی');
      assert.equal(await page.getByRole('button',{name:'ثبت تحویل به کلین‌روم'}).count(),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
      await page.getByRole('button',{name:'ثبت درخواست قطعه'}).click();
      await page.getByText(rework?'درخواست قطعه برای مسئول دمونتاژی ثبت شد.':'درخواست قطعه برای مسئول انبار مواد اولیه ثبت شد.').waitFor();
      const request=JSON.parse(await page.locator('#fixture-payload').textContent());
      assert.equal(request.action,'request-raw-parts');
      assert.equal(request.sourceCode,sourceCode);
      assert.equal(request.itemId,itemId);
      assert.equal(request.quantity,'۶');
      assert.equal(request.notes,'توضیح آزمایشی واحدی');
      await page.goto(url+(rework?'?scenario=rework-delivery':'?scenario=raw-delivery'));
      const delivery=page.getByRole('button',{name:'ثبت تحویل به کلین‌روم'});
      await delivery.waitFor();
      assert.equal(await page.getByRole('button',{name:'درخواست قطعه برای کلین‌روم'}).count(),0);
      assert.equal(await page.getByRole('button',{name:'ارسال از مبدا'}).count(),0);
      assert.equal(await page.getByText('توضیح آزمایشی واحدی',{exact:true}).count(),1);
      await delivery.click();
      await page.getByText('تحویل به کلین‌روم ثبت شد',{exact:true}).waitFor();
      assert.equal(await delivery.count(),0);
      const delivered=JSON.parse(await page.locator('#fixture-payload').textContent());
      assert.equal(delivered.action,'deliver-raw-parts');
      assert.equal(delivered.id,rework?'TR-REWORK-TEST':'TR-RAW-TEST');
    } finally {await page.close();}
  }
});
