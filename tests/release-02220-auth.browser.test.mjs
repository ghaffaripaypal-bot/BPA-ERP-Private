import test from 'node:test';import assert from 'node:assert/strict';import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {build,preview} from 'vite';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
test('adjacent login methods, password-first second factor and optional enrollment are usable at both widths',async t=>{
 const outDir=await mkdtemp(join(tmpdir(),'bpa-auth-fixture-'));
 let server,browser;
 t.after(async()=>{try{await browser?.close();}finally{try{await server?.close();}finally{await rm(outDir,{recursive:true,force:true});}}});
 const config={configFile:false,logLevel:'error',build:{outDir,rollupOptions:{input:'tests/fixtures/release-02220-auth.html'}}};
 await build(config);
 server=await preview({...config,preview:{host:'127.0.0.1',port:0}});
 const url=new URL('tests/fixtures/release-02220-auth.html',server.resolvedUrls.local[0]).href;
 browser=await chromium.launch({headless:true});await mkdir('output/release-02220',{recursive:true});
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(15000);
  await page.goto(url);const password=page.getByRole('button',{name:'ورود با رمز',exact:true}),sms=page.getByRole('button',{name:'ورود پیامکی',exact:true});await password.waitFor();const a=await password.boundingBox(),b=await sms.boundingBox();assert.equal(a.y,b.y);const lede=page.locator('.lg-lede');
  assert.match(await lede.innerText(),/رمز ورود/);
  await sms.click();
  assert.match(await lede.innerText(),/کد یک‌بارمصرف/);
  assert.doesNotMatch(await lede.innerText(),/رمز ورود/);
  assert.equal(await page.locator('input[autocomplete="current-password"]').count(),0);
  await page.getByRole('button',{name:'دریافت رمز پیامکی',exact:true}).waitFor();
  await password.click();
  assert.match(await lede.innerText(),/رمز ورود/);
  await page.getByPlaceholder('نام کاربری یا شماره موبایل ثبت‌شده').fill('local.test');await page.locator('input[autocomplete="current-password"]').fill('local-password');await page.getByRole('button',{name:'ورود به سامانه',exact:false}).click();await page.getByRole('heading',{name:'تأیید دومرحله‌ای',exact:true}).waitFor();assert.equal(await lede.count(),0);await page.getByLabel('کد تأیید مرحله دوم',{exact:true}).fill('111111');await page.getByRole('button',{name:'تأیید و ورود',exact:true}).click();await page.getByText('کد نادرست است؛ دوباره بررسی کنید.',{exact:true}).waitFor();await page.getByLabel('کد تأیید مرحله دوم',{exact:true}).fill('123456');await page.screenshot({path:`output/release-02220/mfa-login-${width}.png`,fullPage:true});await page.getByRole('button',{name:'تأیید و ورود',exact:true}).click();await page.getByRole('heading',{name:'ورود آزمایشی موفق',exact:true}).waitFor();
  await page.goto(url+'?profile');await page.getByLabel('رمز عبور فعلی برای تنظیم دومرحله‌ای',{exact:true}).fill('local-password');await page.getByRole('button',{name:'شروع فعال‌سازی',exact:true}).click();await page.getByRole('img',{name:'کد QR افزودن همین حساب به Authenticator',exact:true}).waitFor();await page.getByLabel('کد تأیید یا بازیابی',{exact:true}).fill('111111');await page.getByRole('button',{name:'تأیید و فعال‌سازی',exact:true}).click();await page.getByText('کد نادرست است؛ فعال‌سازی انجام نشد.',{exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'کدهای بازیابی — فقط همین بار نمایش داده می‌شوند',exact:true}).count(),0);await page.getByLabel('کد تأیید یا بازیابی',{exact:true}).fill('123456');await page.screenshot({path:`output/release-02220/mfa-enroll-${width}.png`,fullPage:true});await page.getByRole('button',{name:'تأیید و فعال‌سازی',exact:true}).click();await page.getByRole('heading',{name:'کدهای بازیابی — فقط همین بار نمایش داده می‌شوند',exact:true}).waitFor();assert.equal(await page.locator('.mfa-recovery-codes code').count(),8);await page.getByRole('button',{name:'کدها را ذخیره کردم؛ بستن نمایش',exact:true}).click();assert.equal(await page.locator('.mfa-recovery-codes code').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);await page.close();
 }
});
