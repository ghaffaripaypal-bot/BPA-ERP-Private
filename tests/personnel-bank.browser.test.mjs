import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
let ownedServer;test.before(async()=>{if(!process.env.BPA_BANK_TEST_BASE){ownedServer=await startPushFixtureServer();process.env.BPA_BANK_TEST_BASE=ownedServer.url;}});test.after(async()=>{await ownedServer?.close();});
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const output=new URL('../output/payroll-bank-02280/',import.meta.url);await mkdir(output,{recursive:true});
for(const width of [1440,390])test(`personnel IBAN explicit reveal and print privacy ${width}`,async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'chrome'});
 try{const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto((process.env.BPA_BANK_TEST_BASE||'http://127.0.0.1:63380')+'/tests/fixtures/payroll-leave.html?tab=personnel&bankCases');
 if(width===390)await page.getByRole('button',{name:'نمایش جزئیات',exact:true}).first().click();
 const reveal=page.getByRole('button',{name:'نمایش شبا',exact:true}).first();await reveal.waitFor();
 assert.equal(await page.locator('input[value="IR123456789012345678901234"]').count(),0);
 await page.evaluate(()=>document.documentElement.dataset.bpaTheme='dark');await reveal.click();const dialog=page.getByRole('dialog',{name:'شبای پرسنل'});await dialog.waitFor();assert.notEqual(await dialog.locator('.action-dialog').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 255, 255)');assert.equal(await dialog.locator('input').inputValue(),'IR123456789012345678901234');
 assert.equal(await page.locator('table').evaluateAll(ts=>ts.some(t=>t.textContent.includes('IR123456789012345678901234'))),false);
 assert.ok(await page.locator('table').evaluateAll(ts=>ts.some(t=>t.textContent.includes('•••• 1234'))));
 const models=await page.evaluate(()=>{const m=new Map();document.dispatchEvent(new CustomEvent('bpa:collect-workbook',{detail:m}));return JSON.stringify([...m.values()]);});assert.ok(models.includes('•••• 1234'));assert.equal(models.includes('IR123456789012345678901234'),false);
 await page.screenshot({path:fileURLToPath(new URL(`reveal-${width}.png`,output)),fullPage:true});
 await page.emulateMedia({media:'print'});assert.equal(await dialog.isVisible(),false);await page.emulateMedia({media:'screen'});await dialog.getByRole('button',{name:'بستن',exact:true}).click();assert.equal(await page.getByRole('dialog',{name:'شبای پرسنل'}).count(),0);await page.locator('.row-edit').first().click();const form=page.locator('.personnel-editor form');const bank=form.getByRole('textbox',{name:'ویرایش شماره شبا',exact:true});await bank.waitFor();assert.equal(await bank.isDisabled(),true);assert.equal(await form.evaluate(f=>new FormData(f).has('iban')),false);await form.getByRole('button',{name:'نمایش شبا',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="ویرایش شماره شبا"]')?.disabled===false);assert.equal(await bank.inputValue(),'IR123456789012345678901234');assert.equal(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}).includes('IR123456789012345678901234')),false);await bank.fill('');assert.equal(await form.evaluate(f=>new FormData(f).get('iban')),'');await form.getByRole('button',{name:'لغو ویرایش شبا',exact:true}).click();assert.equal(await form.evaluate(f=>new FormData(f).has('iban')),false);assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

test('personnel IBAN reveal read timeout reports Persian error and unlocks control',async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'chrome'});
 try{const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto((process.env.BPA_BANK_TEST_BASE||'http://127.0.0.1:63380')+'/tests/fixtures/payroll-leave.html?tab=personnel&bankCases');const button=page.getByRole('button',{name:'نمایش شبا',exact:true}).first();await button.waitFor();await page.clock.install();await page.evaluate(()=>{const original=window.fetch;window.fetch=(input,init)=>{if(init?.method==='POST'&&JSON.parse(String(init.body)).action==='reveal-personnel-iban')return new Promise(()=>{});return original(input,init);};});await button.click();assert.equal(await button.isDisabled(),true);await page.clock.fastForward(20001);await page.getByRole('alert').filter({hasText:'پاسخ مشاهده شبا در ۲۰ ثانیه دریافت نشد'}).waitFor();assert.equal(await button.isDisabled(),false);assert.equal(await page.getByRole('dialog',{name:'شبای پرسنل'}).count(),0);
 }finally{await browser.close();}
});

test('reveal is clean while actual bank edits preserve real unsaved protection',async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'chrome'});
 try{const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto((process.env.BPA_BANK_TEST_BASE||'http://127.0.0.1:63380')+'/tests/fixtures/payroll-leave.html?tab=personnel&bankCases');await page.locator('.row-edit').first().click();const form=page.locator('.personnel-editor form'),bank=form.getByRole('textbox',{name:'ویرایش شماره شبا',exact:true}),dirty=page.getByTestId('bank-unsaved');await bank.waitFor();assert.equal(await dirty.innerText(),'false');await form.getByRole('button',{name:'نمایش شبا',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="ویرایش شماره شبا"]')?.disabled===false);await bank.focus();await page.waitForTimeout(50);assert.equal(await dirty.innerText(),'false','reveal alone is not a bank edit');assert.equal(await form.evaluate(f=>new FormData(f).has('iban')),false);await form.getByRole('button',{name:'پنهان کردن شبا',exact:true}).click();await page.waitForTimeout(50);assert.equal(await dirty.innerText(),'false');await form.getByRole('button',{name:'نمایش شبا',exact:true}).click();const original=await bank.inputValue();
  await bank.fill('');await page.waitForFunction(()=>document.querySelector('[data-testid="bank-unsaved"]')?.textContent==='true');
  await bank.fill(original);await page.waitForFunction(()=>document.querySelector('[data-testid="bank-unsaved"]')?.textContent==='false');
  assert.equal(await form.evaluate(f=>new FormData(f).has('iban')),false);
  await bank.fill('IR999999999999999999999999');await page.waitForTimeout(50);assert.equal(await dirty.innerText(),'true');assert.equal(await form.evaluate(f=>new FormData(f).get('iban')),'IR999999999999999999999999');await form.getByRole('button',{name:'لغو ویرایش شبا',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-testid="bank-unsaved"]')?.textContent==='false');await form.locator('[name="mobile"]').fill('123456');await page.waitForTimeout(50);assert.equal(await dirty.innerText(),'true');await form.getByRole('button',{name:'نمایش شبا',exact:true}).click();await bank.fill('');await page.waitForTimeout(50);assert.equal(await form.evaluate(f=>new FormData(f).get('iban')),'');await form.getByRole('button',{name:'لغو ویرایش شبا',exact:true}).click();await page.waitForTimeout(50);assert.equal(await dirty.innerText(),'true','cancel bank must preserve unrelated dirty field');
 }finally{await browser.close();}
});

test('revealing an empty account stays clean and reverting an edit only clears this field',async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.goto(process.env.BPA_BANK_TEST_BASE+'/tests/fixtures/payroll-leave.html?tab=personnel&bankCases&bankEmpty');
  await page.getByRole('button',{name:'نمایش جزئیات',exact:true}).first().click();
  await page.locator('.row-edit').first().click();
  const form=page.locator('.personnel-editor form');
  const bank=form.getByRole('textbox',{name:'ویرایش شماره شبا',exact:true});
  await form.getByRole('button',{name:'نمایش شبا',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="ویرایش شماره شبا"]')?.disabled===false);
  assert.equal(await bank.inputValue(),'');
  assert.equal(await page.getByTestId('bank-unsaved').innerText(),'false');
  const testValue='IR999999999999999999999999';
  await bank.fill(testValue);
  await page.waitForFunction(()=>document.querySelector('[data-testid="bank-unsaved"]')?.textContent==='true');
  assert.equal(await form.evaluate(f=>new FormData(f).has('iban')),true);
  assert.equal(await page.evaluate(value=>Object.keys(localStorage).filter(key=>key.startsWith('bpa-form-draft')).some(key=>localStorage.getItem(key)?.includes(value)),testValue),false);
  await bank.fill('');
  await page.waitForFunction(()=>document.querySelector('[data-testid="bank-unsaved"]')?.textContent==='false');
  assert.equal(await form.evaluate(f=>new FormData(f).has('iban')),false);
 }finally{await browser.close();}
});
