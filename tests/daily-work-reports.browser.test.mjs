import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
let base=process.env.BPA_REPORT_PREVIEW||'';
let ownedServer;
test.before(async()=>{if(!base){ownedServer=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});base=ownedServer.url;}});
test.after(async()=>{await ownedServer?.close();});
if(base&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local preview only');
const output=fileURLToPath(new URL('../output/daily-work-reports-browser/',import.meta.url));await mkdir(output,{recursive:true});
test('daily report text, attachment, draft and submission work in desktop and mobile',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const [name,width,height] of [['desktop',1440,1100],['mobile',390,844]]){
   const page=await browser.newPage({viewport:{width,height}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/tests/fixtures/daily-work-reports.html');await page.getByRole('button',{name:'ارسال گزارش به مدیر',exact:true}).waitFor();
   await page.locator('input[name=reportTitle]').fill('گزارش آزمون محلی');await page.locator('textarea[name=reportBody]').fill('بررسی فعالیت روزانه و موضوع نیازمند پیگیری.');
   await page.locator('input[type=file]').setInputFiles({name:'sample.txt',mimeType:'text/plain',buffer:Buffer.from('local test')});
   await page.getByRole('link',{name:/پیوست محلی/}).waitFor();
   await page.getByRole('button',{name:'ذخیرهٔ پیش‌نویس',exact:true}).click();await page.getByText('پیش‌نویس ذخیره شد؛',{exact:false}).waitFor();
   assert.equal(await page.evaluate(()=>window.lastPayload.action),'draft');
   assert.equal(await page.evaluate(()=>document.querySelector('form').dataset.bpaUnsaved),'false');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.screenshot({path:output+`/staff-${name}.png`,fullPage:true});
   await page.getByRole('button',{name:'ارسال گزارش به مدیر',exact:true}).click();await page.getByText('گزارش ثبت و برای مدیر ارسال شد.').waitFor();
   assert.equal(await page.evaluate(()=>window.lastPayload.action),'submit');assert.equal(await page.locator('textarea[name=reportBody]').isDisabled(),true);
   await page.getByRole('button',{name:'گزارش‌های من',exact:true}).click();await page.getByRole('button',{name:/خانم عزیزی.*گزارش آزمون محلی/}).click();await page.locator('.dr-report-body').waitFor();
   assert.match(await page.locator('.dr-report-body').innerText(),/نیازمند پیگیری/);assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});
test('Zamani inbox, workday roster and missing list work in both widths',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const [name,width,height] of [['desktop',1440,1000],['mobile',390,844]]){
  const page=await browser.newPage({viewport:{width,height}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/tests/fixtures/daily-work-reports.html?manager');await page.getByRole('button',{name:/خانم عزیزی.*پیگیری مونتاژ/}).click();await page.getByRole('link',{name:/گزارش مونتاژ.xlsx/}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:output+`/zamani-${name}.png`,fullPage:true});
  await page.getByRole('button',{name:'پیگیری ثبت روزانه',exact:true}).click();await page.getByText('هنوز ارسال نکرده‌اند').waitFor();
  await page.getByRole('button',{name:'روزهای کاری',exact:true}).click();await page.getByRole('checkbox',{name:/خانم کریمی/}).uncheck();
  await page.getByRole('button',{name:'ذخیرهٔ روز کاری',exact:true}).click();await page.getByText('افراد مشمول ثبت شدند؛').waitFor();
  assert.equal(await page.evaluate(()=>window.lastPayload.action),'set-workday');assert.equal((await page.evaluate(()=>window.lastPayload.userIds)).includes('test-1'),false);
  assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});
test('Abdoli opens a copied report from its notification focus on desktop and mobile',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/tests/fixtures/daily-work-reports.html?abdoli&focus');
   await page.getByRole('link',{name:/گزارش مونتاژ.xlsx/}).waitFor();
   assert.equal(await page.getByRole('heading',{name:'گزارش‌های دریافتی',exact:true}).count(),1);
   assert.equal(await page.getByRole('button',{name:'روزهای کاری',exact:true}).count(),0);
   assert.equal(await page.getByRole('button',{name:'پیگیری ثبت روزانه',exact:true}).count(),0);
   assert.equal(await page.locator('.dr-viewer form').count(),0);
   assert.equal(await page.evaluate(()=>window.lastPayload),undefined);
   await page.getByRole('button',{name:'گزارش امروز',exact:true}).click();
   await page.getByRole('button',{name:'ارسال گزارش به مدیر',exact:true}).waitFor();
   assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});
