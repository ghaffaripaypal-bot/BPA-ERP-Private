import test from 'node:test';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
for(const width of [1440,390])test(`FIN-01 actual finance form at ${width}: invalid disabled, words, normalization and direction`,async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],posts=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()==='POST')posts.push(r.postDataJSON());});
  await page.goto('http://127.0.0.1:63337/tests/fixtures/finance-documents.html');
  await page.evaluate(()=>{const original=window.fetch;window.__moneyPosts=[];window.fetch=(input,init)=>{if(init?.method==='POST')window.__moneyPosts.push(JSON.parse(init.body));return original(input,init);};});
  const form=page.getByRole('form',{name:'ثبت پرداخت تهران'}),input=form.getByLabel('پرداخت (ریال)',{exact:true}),save=form.getByRole('button',{name:/^ثبت (?:گردش|پرداخت [۰-۹٬]+ ریال)$/});
  await input.waitFor();assert.equal(await save.isDisabled(),true);assert.equal(await save.innerText(),'ثبت گردش');
  await form.getByRole('searchbox',{name:'جست‌وجوی طرف حساب',exact:true}).fill('آزمایشی');await form.getByRole('button',{name:'آزمایشی — سایر',exact:true}).click();assert.equal(await form.locator('[name=counterpartyId]').inputValue(),'PARTY-MONEY');await form.locator('[name=description]').fill('تست مبلغ');
  for(const value of ['-500','abc','1234567.89','0','10000000000001','12345678901234567890','1,23']){
   await input.fill(value);assert.equal(await save.isDisabled(),true,value);assert.equal(await input.getAttribute('aria-invalid'),'true');assert.equal(await form.getByRole('alert').isVisible(),true);assert.equal(posts.length,0);
  }
  await input.fill('');await input.pressSequentially('1234567');assert.equal(await input.inputValue(),'۱٬۲۳۴٬۵۶۷');
  await input.evaluate(field=>field.setSelectionRange(3,3));await input.pressSequentially('9');assert.equal(await input.inputValue(),'۱۲٬۹۳۴٬۵۶۷');assert.equal(await input.evaluate(field=>field.selectionStart),4);
  const formDigits=()=>form.evaluate(element=>String(new FormData(element).get('credit')).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[,٬]/g,''));assert.equal(await formDigits(),'12934567');
  await input.fill('1234567');await input.evaluate(field=>field.setSelectionRange(2,2));await input.press('Backspace');assert.equal(await input.inputValue(),'۱٬۲۳۴٬۵۶۷');assert.equal(await input.evaluate(field=>field.selectionStart),1);assert.equal(await formDigits(),'1234567');
  await input.fill('000500000');assert.equal(await input.inputValue(),'۵۰۰٬۰۰۰');assert.equal(await form.getByText('پانصد هزار ریال',{exact:true}).isVisible(),true);assert.equal(await save.isDisabled(),false);
  await input.fill('10000000000000');assert.equal(await input.inputValue(),'۱۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰');assert.equal(await form.getByText('ده تریلیون ریال',{exact:true}).isVisible(),true);assert.equal(await save.isDisabled(),false);
  await input.fill('٥٠٠٬٠٠٠');await form.getByRole('button',{name:'ثبت پرداخت ۵۰۰٬۰۰۰ ریال',exact:true}).click();await page.getByRole('button',{name:'ویرایش پرداخت تهران تست مبلغ'}).waitFor();assert.equal(await page.evaluate(()=>window.__moneyPosts.length),1);assert.equal(await page.evaluate(()=>window.__moneyPosts[0].credit),'۵۰۰٬۰۰۰');
  await page.getByRole('tab',{name:'ثبت دریافت / پرداخت',exact:true}).click();
  const regular=page.getByRole('form',{name:'ثبت گردش مالی'});await regular.getByLabel('دریافت (ریال)',{exact:true}).fill('۵۰۰۰۰۰');await regular.getByRole('radio',{name:'پرداخت',exact:true}).check();assert.equal(await regular.locator('input[type=hidden][name=debit]').inputValue(),'0');assert.equal(await regular.getByLabel('پرداخت (ریال)',{exact:true}).inputValue(),'۵۰۰٬۰۰۰');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
