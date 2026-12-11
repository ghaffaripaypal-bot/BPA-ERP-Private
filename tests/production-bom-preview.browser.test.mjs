import test from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import react from '@vitejs/plugin-react';
import {mkdirSync} from 'node:fs';import {fileURLToPath,pathToFileURL} from 'node:url';import {join} from 'node:path';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
test('exact selected and frozen BOM consumption is visible at1440/390, with reset and stale protection',{timeout:120000},async()=>{
 const out='output/production-shortage-preview/browser';mkdirSync(out,{recursive:true});
 const server=await createServer({configFile:false,root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:out+'/vite',plugins:[react()],css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,hmr:false,watch:null},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']}});let browser;const labelMismatches=[];
 try{await server.listen();const base='http://127.0.0.1:'+server.httpServer.address().port;browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'chrome',headless:true});
 for(const width of [1440,390]){const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],writes=[],scenarios=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(request.method()!=='GET')writes.push(request.method());
  if(url.pathname!=='/api/production-plan-shortages')return route.fulfill({json:{orders:[],definitions:[]}});
  const monthly={planId:'SYN-PLAN0',complete:false,documentedOnly:true,issues:[{reason:'مقدار مصرف بخشی از سفارش‌های دیگر هنوز قطعی نیست.'}],lines:[
   {catalogItemId:'SYN-CARTON',itemName:'کارتن کوچک آزمایشی',unit:'عدد',stock:130,required:50,shortage:null,shortageMin:0,shortageMax:18},
   {catalogItemId:'SYN-PACK',itemName:'بسته محافظ آزمایشی',unit:'عدد',stock:8,required:56,shortage:48,shortageMin:48,shortageMax:48},
   {catalogItemId:'SYN-LABEL',itemName:'برچسب محصول آزمایشی',unit:'عدد',stock:309,required:400,shortage:null,shortageMin:91,shortageMax:400},
   {catalogItemId:'SYN-MASTER',itemName:'مستربچ آبی آزمایشی',unit:'گرم',stock:70.5,required:5.25,shortage:null},
  ]};
  const planId=url.searchParams.get('previewPlanId');
  if(!planId)return route.fulfill({json:{today:'1405/08/30',plans:[monthly]}});
  const bomRevisionId=url.searchParams.get('previewBomRevisionId'),targetCount=Number(url.searchParams.get('previewTargetCount'));
  scenarios.push({planId,bomRevisionId,targetCount});
  if(targetCount===4)return route.fulfill({status:409,json:{error:'موجودی هم‌زمان تغییر کرد؛ دوباره تلاش کنید.'}});
  if(targetCount===7)await new Promise(resolve=>setTimeout(resolve,800));
  const itemName=bomRevisionId==='SYN-R1'?'کارتن کوچک آزمایشی':'جعبه جایگزین آزمایشی';
  const exact=targetCount===2;
  const scenario={planId,bomRevisionId,targetCount,complete:exact,issues:exact?[]:monthly.issues,lines:[
   {catalogItemId:'SYN-CASE',itemName,unit:'عدد',stock:9,required:targetCount*2,shortage:exact?1:null,shortageMin:exact?1:0,shortageMax:exact?1:targetCount*2},
   {catalogItemId:'SYN-MASTER',itemName:'مستربچ آبی آزمایشی',unit:'گرم',stock:70.5,required:targetCount*0.25,shortage:0,shortageMin:0,shortageMax:0},
  ]};
  return route.fulfill({json:{today:'1405/08/30',scenario}}).catch(()=>{});
 });
 await page.goto(base+'/tests/fixtures/production-bom-preview.html');
 await page.getByText('برای بررسی نیاز قطعات و ثبت ابلاغ، یک برنامهٔ ماهانه انتخاب کنید.').waitFor();
 assert.equal(await page.getByText(/محصول برنامه در فهرست محصول‌ها پیدا نشد/).count(),0);
 await page.getByLabel('محصول از برنامه ماهانه').selectOption('SYN-PLAN0');const picker=page.locator('select[name="bomRevisionId"]');
 assert.equal(await picker.locator('option[value="SYN-DRAFT"]').count(),0);assert.equal(await picker.locator('option[value="SYN-OLD"]').count(),0);
 const expectedLabels=[['SYN-R1','مصرف کارتن کوچک آزمایشی · توضیح مصرف کارتن کوچک آزمایشی؛ قطعات و اقلام بسته‌بندی طبق همین ترکیب انتخاب می‌شوند.\nتوضیح تکمیلی آزمایشی برای بررسی متن بلند در عرض گوشی.'],['SYN-R2','مصرف جایگزین آزمایشی · توضیح مصرف جایگزین آزمایشی'],['SYN-EMPTY','مرجع بی‌توضیح آزمایشی · توضیحات ثبت نشده']];
 for(const [id,expected] of expectedLabels){const actual=await picker.locator(`option[value="${id}"]`).textContent();if(actual!==expected)labelMismatches.push({width,id,actual,expected});}
 assert.equal(await picker.inputValue(),'');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:`${out}/options-${width}.png`,fullPage:true});
 await picker.selectOption('SYN-R1');const preview=page.locator('[data-selected-bom-preview]');await preview.waitFor();
 assert.equal(await preview.evaluate(details=>details.open),false);
 await preview.locator('summary').click();
 assert.match(await preview.innerText(),/مصرف کارتن کوچک آزمایشی/);assert.doesNotMatch(await preview.textContent(),/مرجع تأییدشده آزمایشی/);assert.doesNotMatch(await preview.innerText(),/SYN-R1|شناسه مرجع/);assert.match(await preview.innerText(),/کارتن کوچک آزمایشی/);assert.doesNotMatch(await preview.innerText(),/جعبه جایگزین آزمایشی/);
 await picker.selectOption('SYN-R2');assert.match(await preview.innerText(),/مصرف جایگزین آزمایشی/);assert.match(await preview.innerText(),/قابل انتخاب/);assert.doesNotMatch(await preview.innerText(),/کارتن کوچک آزمایشی/);
 const monthlySection=page.getByRole('region',{name:'کسری قطعات برنامه ماهانه',exact:true});
 const monthly=monthlySection.getByRole('table');
 await monthly.waitFor();
 assert.match(await monthlySection.innerText(),/فقط اقلام و نیازِ بخش محاسبه‌شده/);
 assert.match(await monthly.innerText(),/موجودی فعلی/);
 assert.match(await monthly.getByRole('row',{name:/کارتن کوچک آزمایشی/}).innerText(),/۰\s+تا\s+۱۸/);
 assert.equal(await monthly.getByRole('row',{name:/بسته محافظ/}).locator('td').nth(4).innerText(),'۴۸');
 assert.match(await monthly.getByRole('row',{name:/مستربچ/}).innerText(),/نامشخص/);
 const bounds=monthly.getByRole('row',{name:/برچسب محصول آزمایشی/}).locator('.production-preview-range');
 assert.equal((await bounds.innerText()).replace(/\s+/g,' '),'از ۹۱ تا ۴۰۰');
 assert.equal(await bounds.evaluate(range=>{
  const [from,min,to,max]=range.children;
  if(!from || !min || !to || !max)return false;
  const [a,b,c,d]=[from,min,to,max].map(word=>word.getBoundingClientRect());
  const fromThenMin=a.top<b.top || (a.top===b.top&&a.left>b.left);
  return fromThenMin && b.top===c.top && c.top===d.top && b.left>c.left && c.left>d.left;
 }),true,'RTL reads از, 91, تا, 400, with both bounds on one line');

 const target=page.getByLabel('تعداد این ابلاغ'),draftSection=page.getByRole('region',{name:'پیش‌نمایش کسری این ابلاغ'});
 assert.equal(scenarios.length,0);
 const delayed=page.waitForRequest(request=>request.url().includes('previewTargetCount=7'));
 await target.fill('۷');
 await delayed;
 await target.fill('۵');
 await draftSection.getByRole('table').waitFor();
 assert.match(await draftSection.innerText(),/برای ۵ عدد/);
 assert.match(await draftSection.getByRole('table').innerText(),/جعبه جایگزین آزمایشی/);
 assert.match(await draftSection.getByRole('row',{name:/جعبه جایگزین/}).innerText(),/۰\s+تا\s+۱۰/);
 assert.equal(await draftSection.getByRole('row',{name:/مستربچ/}).locator('td').nth(4).innerText(),'۰');
 await new Promise(resolve=>setTimeout(resolve,850));
 assert.match(await draftSection.getByRole('row',{name:/جعبه جایگزین/}).innerText(),/۰\s+تا\s+۱۰/);
 assert.doesNotMatch(await draftSection.innerText(),/برای ۷ عدد|۰\s+تا\s+۱۴/);

 await target.fill('۴');
 await draftSection.getByText('موجودی هم‌زمان تغییر کرد؛ دوباره تلاش کنید.').waitFor();
 assert.equal(await draftSection.getByRole('table').count(),0);
 assert.equal(await monthly.count(),1);
 await target.fill('۱٫۵');
 await draftSection.waitFor({state:'hidden'});
 await target.fill('۱۰');
 await page.getByText('تعداد واردشده بیشتر از ماندهٔ قابل ابلاغ است.').waitFor();
 await target.fill('۲');
 await draftSection.getByRole('table').waitFor();
 assert.equal(await draftSection.getByRole('table').getAttribute('dir'),'rtl');
 assert.match(await draftSection.innerText(),/نیاز این ابلاغ/);
 assert.match(await draftSection.innerText(),/برای ۲ عدد/);
 await draftSection.getByText('ابلاغ قابل ثبت است و برای این تعداد باید کسری قطعات را تأمین کنید.').waitFor();
 assert.deepEqual(scenarios.at(-1),{planId:'SYN-PLAN0',bomRevisionId:'SYN-R2',targetCount:2});

 const wrappers=page.locator('.production-preview-table-wrap');
 assert.equal(await wrappers.count(),3);
 const scrolling=await wrappers.evaluateAll(elems=>elems.map(element=>{
  const overflow=element.scrollWidth-element.clientWidth;
  const initial=element.scrollLeft;
  element.scrollLeft=-element.scrollWidth;
  const reachesEnd=Math.abs(element.scrollLeft+overflow)<=1;
  element.scrollLeft=initial;
  return {overflow,reachesEnd,scrollable:['auto','scroll'].includes(getComputedStyle(element).overflowX)};
 }));
 if(width<600){
  // The inventory table intentionally scrolls inside its wrapper on phones,
  // so the separate quantity columns and RTL shortage range stay readable.
  assert.ok(scrolling.every(result=>result.overflow>0&&result.reachesEnd&&result.scrollable));
 }else assert.deepEqual(scrolling.map(result=>result.overflow),[0,0,0]);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.evaluate(()=>document.fonts.ready);
 assert.equal(await page.evaluate(()=>Array.from(document.fonts).some(font=>font.family==='BPA-Vazir'&&font.status==='loaded')),true);
 await page.screenshot({path:`${out}/selected-${width}.png`,fullPage:true});
 await draftSection.screenshot({path:`${out}/shortage-draft-${width}.png`});
 await monthlySection.screenshot({path:`${out}/shortage-monthly-${width}.png`});
 await page.getByLabel('محصول از برنامه ماهانه').selectOption('SYN-PLAN1');assert.equal(await preview.count(),0);assert.equal(await picker.inputValue(),'');
 await page.getByLabel('محصول از برنامه ماهانه').selectOption('SYN-PLAN0');assert.equal(await picker.inputValue(),'');await picker.selectOption('SYN-R1');
 await page.getByRole('button',{name:'حذف انتخاب از snapshot آزمایشی'}).click();assert.equal(await preview.count(),0);assert.equal(await picker.inputValue(),'');
 await page.goto(base+'/tests/fixtures/production-bom-preview.html?executor');await page.locator('[data-workbench-record="SYN-O"]').waitFor();assert.equal(await page.locator('select[name="bomRevisionId"]').count(),0);
 const row=page.locator('[data-workbench-record="SYN-O"]');assert.match(await row.innerText(),/نسخه تاریخی آزمایشی/);assert.doesNotMatch(await row.innerText(),/SYN-OLD|شناسه مرجع/);await row.locator('summary').click();assert.match(await row.innerText(),/قطعه نسخه تاریخی/);assert.doesNotMatch(await row.innerText(),/کارتن کوچک آزمایشی/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.locator('html').getAttribute('dir'),'rtl');assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await page.screenshot({path:`${out}/frozen-${width}.png`,fullPage:true});await page.close();
 }
 assert.deepEqual(labelMismatches,[],'each consumption BOM option must show its own description at both widths');
 }finally{await browser?.close();await server.close();}
});
