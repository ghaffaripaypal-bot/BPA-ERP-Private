import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build,preview} from 'vite';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
test('incoming scope is editable with reasons, updates choices and remains readable on mobile and desktop',async t=>{
 // Bundle the real fixture and its styles before starting the browser so dependency
 // optimization cannot replace pages midway through their load or interactions.
 const outDir=await mkdtemp(join(tmpdir(),'bpa-incoming-qc-'));
 let server,browser;
 t.after(async()=>{try{await browser?.close();}finally{try{await server?.close();}finally{await rm(outDir,{recursive:true,force:true});}}});
 const config={configFile:false,logLevel:'error',build:{outDir,rollupOptions:{input:'tests/fixtures/release-02219.html'}}};
 await build(config);
 server=await preview({...config,preview:{host:'127.0.0.1',port:0}});
 const url=new URL('tests/fixtures/release-02219.html',server.resolvedUrls.local[0]).href;
 browser=await chromium.launch({headless:true});await mkdir('output/release-02219',{recursive:true});
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url);
  await page.getByRole('heading',{name:'اقلام ورودی',exact:true}).waitFor();
  const choices=page.getByLabel('قطعه',{exact:true});try{await choices.waitFor({timeout:5000});}catch {await page.screenshot({path:'output/release-02219/failure.png',fullPage:true});throw Error(JSON.stringify({errors,body:(await page.locator('body').innerText()).slice(0,3500)}));}assert.equal(await choices.locator('option').filter({hasText:'فرش اداری محلی'}).count(),0);
  await page.locator('.qc-incoming-policies summary').click();
  await page.getByLabel('جست‌وجوی نام یا کد کالا',{exact:true}).fill('قطعه تعیین');
  await page.getByRole('button',{name:'تعیین / اصلاح',exact:true}).click();
  await page.getByLabel('تصمیم مسئول QC',{exact:true}).selectOption('required');
  await page.getByLabel('دلیل تصمیم',{exact:true}).fill('قطعه تولید طبق تصمیم مسئول QC');
  await page.getByRole('button',{name:'ثبت تصمیم با سابقه',exact:true}).click();
  await page.getByText('تصمیم دامنه QC ذخیره شد؛ قالب و موجودی کالا تغییر نکرد.',{exact:true}).waitFor();
  assert.equal(await choices.locator('option').filter({hasText:'قطعه تعیین‌نشده محلی'}).count(),1);
  await page.getByLabel('قطعه',{exact:true}).selectOption('C');await page.getByText('برای این انتخاب پارامتر کنترل کیفیت تأییدشده و دارای نگاشت دقیق تعریف نشده است.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'ثبت بازرسی',exact:true}).isEnabled(),false,'scope decision cannot approve a template');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:`output/release-02219/incoming-${width}.png`,fullPage:true});assert.deepEqual(errors,[]);await page.close();
  const exemption=await browser.newPage({viewport:{width,height:1000}});await exemption.goto(url);
  await exemption.getByLabel('قطعه',{exact:true}).selectOption('A');await exemption.locator('.qc-incoming-policies summary').click();
  await exemption.locator('.qc-incoming-policies select').first().selectOption('all');
  await exemption.getByLabel('جست‌وجوی نام یا کد کالا',{exact:true}).fill('LOCAL-A');
  await exemption.getByRole('button',{name:'تعیین / اصلاح',exact:true}).click();await exemption.getByLabel('تصمیم مسئول QC',{exact:true}).selectOption('not_required');
  await exemption.getByLabel('دلیل تصمیم',{exact:true}).fill('معافیت صرفاً در آزمون نرم‌افزار');await exemption.getByRole('button',{name:'ثبت تصمیم با سابقه',exact:true}).click();
  await exemption.getByRole('button',{name:'کالای انتخاب‌شده دیگر در دامنه QC ورودی نیست؛ انتخاب را تغییر دهید.',exact:true}).waitFor();
  assert.equal(await exemption.getByRole('button',{name:'ثبت بازرسی',exact:true}).isEnabled(),false);await exemption.close();
  const readonly=await browser.newPage({viewport:{width,height:1000}});await readonly.goto(url+'?readonly');
  await readonly.locator('.qc-incoming-policies summary').click();assert.equal(await readonly.getByRole('button',{name:'تعیین / اصلاح',exact:true}).count(),0);
  await readonly.getByRole('button',{name:'تغییر مسیر ردیابی',exact:true}).click();await readonly.getByLabel('محصول',{exact:true}).selectOption('P1');
  await readonly.getByText('الگوی مرجع: هموکلیپس',{exact:false}).waitFor();assert.equal(await readonly.getByRole('button',{name:'ثبت فرم ردیابی',exact:true}).isEnabled(),false);
  await readonly.getByLabel('محصول',{exact:true}).selectOption('P2');await readonly.getByText(/هنوز الگوی ردیابیِ تأییدشده/).waitFor();
  assert.equal(await readonly.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await readonly.screenshot({path:`output/release-02219/trace-${width}.png`,fullPage:true});await readonly.close();
 }
});
