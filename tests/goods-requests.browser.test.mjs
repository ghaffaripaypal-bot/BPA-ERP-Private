import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('../',import.meta.url));
test('goods request menu and role actions open at desktop and mobile widths',async t=>{
 let origin=process.env.BPA_FIXTURE_ORIGIN;
 if(!origin){
  const server=await createServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),logLevel:'error',server:{host:'127.0.0.1',port:0}});
  t.after(()=>server.close());await server.listen();
  origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 }
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'chrome',headless:true});t.after(()=>browser.close());
 for(const width of [1280,390])for(const role of ['manager','keeper','goodsReviewer']){
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width===390});
  try{
   await page.goto(`${origin}/tests/fixtures/root-stability.html?view=goods-requests&role=${role}`,{waitUntil:'domcontentloaded'});
   await page.getByRole('heading',{name:role==='goodsReviewer'?'درخواست‌های کالا برای تأیید مدیر کارخانه':role==='keeper'?'کارتابل درخواست‌های کالا':'درخواست‌های من'}).waitFor();
   await page.getByRole('button',{name:/قطعه نمونه کارتابل/}).click();
   await page.getByRole('region',{name:'جزئیات درخواست کالا'}).waitFor();
   const warehouse=page.getByLabel('انبار تحویل یا مقصد خرید');
   if(role==='keeper'){
    await warehouse.selectOption('W');
    await page.getByLabel('ردیف موجودی و Lot').selectOption('I-GOODS');
    const quantity=page.getByLabel('مقدار تحویل واقعی');
    const deliver=page.getByRole('button',{name:'ثبت تحویل و خروج از انبار'});
    await page.getByText('قابل خروج پس از رزرو: ۲ عدد',{exact:true}).waitFor();
    await quantity.fill('۴');
    await page.getByText('حداکثر مقدار قابل ثبت ۲ عدد است.',{exact:true}).waitFor();
    assert.equal(await deliver.isDisabled(),true);
    await quantity.fill('۲');
    assert.equal(await deliver.isEnabled(),true);
    await page.getByRole('button',{name:/ثبت درخواست خرید برای/}).waitFor();
    assert.equal(await page.getByRole('button',{name:/ثبت درخواست خرید برای/}).isDisabled(),true);
    const shortage=page.getByRole('checkbox',{name:/موجودی قابل‌تحویل/});
    const box=await shortage.boundingBox();
    assert.ok(box&&box.width<=30&&box.height<=30);
    await shortage.check();
    assert.equal(await page.getByRole('button',{name:/ثبت درخواست خرید برای/}).isEnabled(),true);
    if(width===1280){
     const toggle=page.getByRole('button',{name:/قطعه نمونه کارتابل/});
     // The list remains stale while another user records a purchase receipt.
     await page.evaluate(()=>{
      const fixtureFetch=window.fetch;
      window.fetch=async (input,init)=>{
       const response=await fixtureFetch(input,init),url=new URL(String(input),location.origin);
       if(url.pathname!=='/api/goods-requests'||!url.searchParams.has('id'))return response;
       const data=await response.json();
       return Response.json({...data,row:{...data.row,...JSON.parse(document.body.dataset.testPurchase)}});
      };
     });
     for(const [status,action,hint] of [['received','deliver','خرید قبلی به انبار رسیده است'],['partially_received','open','خرید قبلی هنوز باز است'],
      ['received','buy',''],['rejected','buy',''],['cancelled','buy','']]){
      await toggle.click();
      await page.evaluate(state=>{document.body.dataset.testPurchase=JSON.stringify(state);},{purchaseId:'P',purchaseStatus:status,purchaseAction:action});
      await toggle.click();await warehouse.selectOption('W');
      const buyButton=page.getByRole('button',{name:/ثبت درخواست خرید برای/});
      if(action==='buy')await buyButton.waitFor();
      else{await page.getByText(hint,{exact:false}).waitFor();assert.equal(await buyButton.count(),0);}
     }
    }
   }else{
    assert.equal(await warehouse.count(),0);
    const reject=page.getByRole('button',{name:'رد درخواست',exact:true});
    if(role==='goodsReviewer'){
     const rejectToggle=page.getByRole('button',{name:'رد با ذکر علت'});
     await rejectToggle.click();
     assert.equal(await reject.isDisabled(),true);
     if(width===390){
      await page.getByLabel('علت رد درخواست').fill('شرح نمونه');
      await reject.click();
      await page.getByText('رد توسط مدیر کارخانه نمونه · شرح نمونه').waitFor();
     }else{
      await page.getByRole('button',{name:'تأیید و ارجاع به انبار'}).click();
      await page.getByText('تأیید توسط مدیر کارخانه نمونه').waitFor();
     }
     assert.equal(await reject.count(),0);
     await page.getByRole('button',{name:'اعلان‌ها',exact:true}).click();
     await page.getByText('نتیجه درخواست کالای نمونه',{exact:true}).click();
     await page.getByText('شرح درخواست آرشیوی',{exact:true}).waitFor();
     assert.equal(await page.getByRole('button',{name:/کالای خارج از صفحهٔ اول/}).getAttribute('aria-expanded'),'true');
    }else{
     assert.equal(await reject.count(),0);
     const name=page.getByRole('combobox',{name:'نام کالا'});
     const options=page.getByRole('listbox',{name:'پیشنهادهای کالای موجود'});
     if(width===1280){
      const nameBox=await name.boundingBox(),unitBox=await page.getByLabel('واحد',{exact:true}).boundingBox();
      assert.ok(nameBox&&unitBox&&Math.abs(nameBox.y-unitBox.y)<6,'item and unit fields must align on desktop');
     }
     await name.fill('قطعه');
     await options.getByRole('option').first().click();
     assert.equal(await name.inputValue(),'قطعه نمونه کارتابل');
     // A parent-controlled label update used to launch a second search after 250ms.
     await page.waitForTimeout(600);
     assert.equal(await name.getAttribute('aria-expanded'),'false');
     await name.fill('نمونه');
     await options.getByRole('option').first().waitFor();
    }
   }
   const link=page.locator('.sidebar a[href="/?view=goods-requests"]');
   const group=page.locator('.sidebar button.nav-group-toggle').filter({hasText:'خرید و تدارکات'});
   if(await group.count()&&await group.getAttribute('aria-expanded')==='false')await group.evaluate(button=>button.click());
   assert.equal(await link.count(),1);
   if(width===390)assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }finally{await page.close();}
 }
});
