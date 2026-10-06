import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:63337';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local preview only');
const output=fileURLToPath(new URL('../docs/releases/0.22.2/evidence/',import.meta.url));
await mkdir(output,{recursive:true});

test('leave-only accounts can edit, cancel and record absence on desktop and mobile',async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const [name,width,height] of [['desktop',1440,1100],['mobile',390,844]]){
  const page=await browser.newPage({viewport:{width,height}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/tests/fixtures/payroll-leave.html?leaveOnly');
  await page.getByRole('button',{name:'ویرایش مرخصی نفر یک 1405/07/01',exact:true}).waitFor();
  assert.equal(await page.getByRole('tab').count(),2);
  await page.getByRole('button',{name:'ویرایش مرخصی نفر یک 1405/07/01',exact:true}).click();
  await page.locator('#payroll-leave-form input[name=notes]').fill('اصلاح توسط ثبت‌کننده');
  await page.getByRole('button',{name:'ذخیره ویرایش',exact:true}).click();
  await page.waitForFunction(()=>JSON.parse(document.querySelector('#last-payload').textContent).action==='update-leave');
  await page.getByRole('button',{name:'حذف مرخصی نفر یک 1405/07/01',exact:true}).click();
  await page.getByRole('textbox',{name:'دلیل حذف'}).fill('ثبت اشتباه');
  await page.getByRole('button',{name:'حذف از محاسبات',exact:true}).click();
  await page.waitForFunction(()=>JSON.parse(document.querySelector('#last-payload').textContent).action==='cancel-leave');
  await page.getByRole('button',{name:'ویرایش مرخصی نفر یک 1405/07/01',exact:true}).waitFor({state:'detached'});
  await page.getByRole('tab',{name:'ثبت غیبت',exact:true}).click();
  await page.locator('#payroll-leave-form select[name=personnelId]').selectOption('P2');
  await page.locator('#payroll-leave-form input[name=notes]').fill('غیبت آزمون محلی');
  await page.getByRole('button',{name:'ثبت غیبت',exact:true}).click();
  await page.waitForFunction(()=>{const p=JSON.parse(document.querySelector('#last-payload').textContent);return p.action==='save-leave'&&p.leaveCategory==='absence';});
  await page.locator('.payroll-leave-history').getByText('غیبت آزمون محلی',{exact:true}).waitFor();
  const history=page.locator('.payroll-leave-history');
  await history.getByRole('button',{name:/ویرایش مرخصی نفر دو/}).click();
  await page.locator('#payroll-leave-form input[name=notes]').fill('غیبت اصلاح‌شده');
  await page.getByRole('button',{name:'ذخیره ویرایش',exact:true}).click();
  await page.waitForFunction(()=>{const p=JSON.parse(document.querySelector('#last-payload').textContent);return p.action==='update-leave'&&p.leaveCategory==='absence';});
  await history.getByText('غیبت اصلاح‌شده',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:output+`/leave-absence-${name}.png`,fullPage:true});
  assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});
