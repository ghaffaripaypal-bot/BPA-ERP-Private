import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),out=path.join(root,'output/finance06-cancellation/browser');mkdirSync(out,{recursive:true});
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
for(const [name,width,height] of [['desktop',1440,1000],['mobile',390,844]])test(`FIN06 cancellation ${name}: exact confirmation, reason, active exclusion and read-only history`,async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width,height}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:63337/tests/fixtures/finance-ledger.html');
  // Rows with equal dates keep the app's tie order, so act on whichever row is first and derive its fixture values.
  const first=page.locator('.finance-ledger-table tbody tr').first();const cancelName=await first.getByRole('button',{name:/^ابطال گردش پرداخت آزمایشی \d+$/}).getAttribute('aria-label'),n=Number(cancelName.match(/(\d+)$/)[1]);await first.getByRole('button',{name:cancelName,exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.waitFor();await assert.equal(await dialog.innerText().then(t=>t.includes('۲۵٬۰۰۰')&&t.includes('۲۶٬۰۰۰')),true);
  await dialog.getByRole('button',{name:'ابطال تراکنش',exact:true}).click();assert.equal(await dialog.isVisible(),true);assert.equal(await dialog.getByLabel('دلیل ابطال / حذف').evaluate(el=>el.validity.valueMissing),true);
  await dialog.getByLabel('دلیل ابطال / حذف').fill('ثبت تکراری آزمایشی');await dialog.getByRole('button',{name:'ابطال تراکنش',exact:true}).click();
  await page.getByRole('status').filter({hasText:'تراکنش باطل شد'}).waitFor();assert.equal(await page.getByRole('button',{name:cancelName,exact:true}).count(),0);
  await page.getByText('سابقهٔ گردش‌های باطل‌شده — فقط مشاهده',{exact:true}).click();await page.getByRole('button',{name:'دریافت سابقهٔ ابطال',exact:true}).click();
  const history=page.locator('details').filter({has:page.getByText('سابقهٔ گردش‌های باطل‌شده — فقط مشاهده',{exact:true})});await history.getByText('ثبت تکراری آزمایشی',{exact:true}).waitFor();
  assert.equal(await history.getByRole('columnheader',{name:'شناسه اصل',exact:true}).count(),1);assert.equal(await history.getByRole('columnheader',{name:'حساب',exact:true}).count(),1);assert.equal(await history.getByText('TX-'+n,{exact:true}).count(),1);assert.equal(await history.locator('tbody button,tbody input').count(),0);assert.equal(await history.getByText('باطل‌شده؛ فقط مشاهده',{exact:true}).count(),1);
  await page.screenshot({path:path.join(out,`history-${name}.png`),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
