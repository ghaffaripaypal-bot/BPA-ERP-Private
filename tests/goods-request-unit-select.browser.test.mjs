import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('../',import.meta.url));
// The goods request form must offer the listed units only and keep the catalog unit locked.
test('goods request unit field is a choice list on desktop and phone',async t=>{
 let origin=process.env.BPA_FIXTURE_ORIGIN;
 if(!origin){
  const server=await createServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),logLevel:'error',server:{host:'127.0.0.1',port:0}});
  t.after(()=>server.close());await server.listen();
  origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 }
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'chrome',headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900},isMobile:width===390});
  try{
   await page.goto(`${origin}/tests/fixtures/root-stability.html?view=goods-requests&role=manager`,{waitUntil:'domcontentloaded'});
   const form=page.getByRole('heading',{name:'ثبت درخواست کالا'});
   await form.waitFor();
   const unit=page.getByLabel('واحد',{exact:true});
   assert.equal(await unit.evaluate(node=>node.tagName),'SELECT');
   assert.equal(await page.getByRole('textbox',{name:'واحد',exact:true}).count(),0);
   await unit.locator('option').first().waitFor({state:'attached'});
   assert.deepEqual(await unit.locator('option').allTextContents(),['انتخاب واحد','عدد','گرم','کیلوگرم','لیتر','متر','رول','بسته']);
   const name=page.getByRole('combobox',{name:'نام کالا'});
   await name.fill('قطعه');
   await page.getByRole('listbox',{name:'پیشنهادهای کالای موجود'}).getByRole('option').first().click();
   await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(node=>node.getAttribute('aria-label')==='واحد'&&node.disabled));
   assert.equal(await unit.inputValue(),'عدد');
   assert.equal(await unit.isDisabled(),true);
   await name.fill('برچسب گرم');
   assert.equal(await unit.isEnabled(),true);
   assert.equal(await unit.inputValue(),'');
   await unit.selectOption('گرم');
   await page.getByLabel('مقدار درخواست').fill('۳');
   await page.getByRole('button',{name:'ثبت درخواست کالا'}).click();
   await page.getByText('درخواست کالا ثبت شد.',{exact:true}).waitFor();
   const posted=await page.evaluate(()=>JSON.parse(document.body.dataset.goodsPost||'{}'));
   assert.equal(posted.unit,'گرم');
   assert.equal(posted.itemName,'برچسب گرم');
   if(width===390)assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }finally{await page.close();}
 }
});
