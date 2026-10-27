import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import xlsx from 'xlsx-js-style';
const root=fileURLToPath(new URL('../',import.meta.url)),out=path.join(root,'output/finance-documents-browser');mkdirSync(out,{recursive:true});
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
for(const [name,width,height] of [['desktop',1440,1000],['mobile',390,844]])test(`Tehran and official invoices ${name}: create, edit, flag, search, period and Excel`,async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage({viewport:{width,height},acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:63337/tests/fixtures/finance-documents.html');
 const form=page.getByRole('form',{name:'ثبت پرداخت تهران'});await form.locator('[name=counterparty]').waitFor();assert.equal(await form.locator('[name=debit]').count(),0);assert.equal(await form.locator('[name=accountId]').count(),0);
 await form.locator('[name=counterparty]').fill('فروشنده جدید');await form.locator('[name=description]').fill('پرداخت جدید تهران');await form.locator('[name=credit]').fill('1234567');assert.equal(await form.locator('[name=credit]').inputValue(),'۱٬۲۳۴٬۵۶۷');await form.getByRole('checkbox',{name:'فاکتور رسمی'}).check();await form.getByRole('button',{name:'ثبت پرداخت ۱٬۲۳۴٬۵۶۷ ریال',exact:true}).click();await page.getByRole('button',{name:'ویرایش پرداخت تهران پرداخت جدید تهران'}).waitFor();
 await page.getByLabel('جست‌وجوی پرداخت تهران').fill('پرداخت جدید تهران');assert.equal(await page.locator('table tbody tr').count(),1);await page.screenshot({path:path.join(out,`tehran-${name}.png`),fullPage:true});
 await page.getByRole('button',{name:'ویرایش پرداخت تهران پرداخت جدید تهران'}).click();await form.locator('[name=credit]').fill('2000000');await form.getByRole('checkbox',{name:'فاکتور رسمی'}).uncheck();await form.getByRole('button',{name:'ثبت پرداخت ۲٬۰۰۰٬۰۰۰ ریال',exact:true}).click();await page.getByRole('dialog').getByLabel('دلیل اصلاح').fill('تصحیح مبلغ');await page.getByRole('dialog').getByRole('button',{name:'تأیید و ادامه',exact:true}).click();await page.waitForFunction(()=>document.querySelector('table tbody')?.textContent.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[,٬]/g,'').includes('2000000'));
 await page.getByRole('tab',{name:'فاکتور رسمی',exact:true}).click();await page.getByRole('button',{name:'دریافت اکسل فاکتور رسمی'}).waitFor();assert.equal(await page.locator('table tbody tr').count(),50);await page.getByRole('button',{name:'نمایش ۵۰ فاکتور بیشتر'}).click();assert.equal(await page.locator('table tbody tr').count(),55);
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'دریافت اکسل فاکتور رسمی'}).click();const download=await pending,filename=path.join(out,`official-${name}.xlsx`);await download.saveAs(filename);const book=xlsx.read(readFileSync(filename),{type:'buffer',cellNF:true,cellStyles:true}),sheet=book.Sheets['فاکتور رسمی'];assert.equal(xlsx.utils.sheet_to_json(sheet,{header:1}).length,58);assert.equal(sheet.G4.t,'n');assert.equal(sheet.G4.z,'#,##0');assert.equal(sheet.B2.v,55000);
 await page.getByLabel('جست‌وجوی فاکتور رسمی').fill('فاکتور تنخواه');assert.equal(await page.locator('table tbody tr').count(),1);await page.screenshot({path:path.join(out,`official-${name}.png`),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.getByRole('button',{name:'نمایش همهٔ فاکتورها'}).click();await page.getByRole('button',{name:'باز کردن تقویم از تاریخ فاکتور',exact:true}).click();await page.locator('.calendar-days').getByRole('button',{name:'۱۶',exact:true}).click();await page.getByRole('button',{name:'باز کردن تقویم تا تاریخ فاکتور',exact:true}).click();await page.locator('.calendar-days').getByRole('button',{name:'۱۶',exact:true}).click();assert.equal(await page.getByRole('button',{name:'دریافت اکسل فاکتور رسمی'}).isDisabled(),true);
 await page.getByRole('tab',{name:'ثبت دریافت / پرداخت',exact:true}).click();const regular=page.getByRole('form',{name:'ثبت گردش مالی'});await regular.getByRole('checkbox',{name:'فاکتور رسمی'}).waitFor();assert.equal(await regular.locator('[name=debit]').count(),1);
 await page.goto('http://127.0.0.1:63337/tests/fixtures/finance-documents.html?readonly=1');await page.getByText('ثبت یا ویرایش برای این حساب فعال نیست؛ فهرست قابل مشاهده است.').waitFor();assert.equal(await page.locator('form[aria-label="ثبت پرداخت تهران"]').count(),0);assert.equal(await page.getByRole('button',{name:/ویرایش پرداخت تهران/}).count(),0);assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
