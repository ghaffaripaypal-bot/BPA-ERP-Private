import test from 'node:test';
import assert from 'node:assert/strict';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {mkdirSync,readFileSync} from 'node:fs';
import XLSX from 'xlsx-js-style';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));

const out='output/factory-pulse-ui';
mkdirSync(out,{recursive:true});
let server,browser;

test.before(async()=>{
 server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','react/jsx-runtime','xlsx-js-style','qrcode']});
 browser=await (async()=>{
  const channels=[process.env.BPA_BROWSER_CHANNEL,'msedge','chrome'].filter((value,index,all)=>value&&all.indexOf(value)===index);
  let last;
  for(const channel of channels){
    try{return await chromium.launch({channel,headless:true});}catch(error){last=error;}
  }
  try{return await chromium.launch({headless:true});}catch(error){throw last||error;}
 })();
});
test.after(async()=>{await browser?.close();await server?.close();});

async function open(page,path,heading){
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(server.url+'/tests/fixtures/manager-suite.html'+path,{waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:heading,level:1}).waitFor({timeout:60000});
 return errors;
}

function listHeading(page,mode){
 return page.getByRole('heading',{level:2,name:mode==='production'?'برنامه‌های تولید':'کسری مواد و مبنای نامشخص'});
}

test('factory manager opens only the Tehran payments workspace and downloads its scoped workbook',{timeout:90000},async()=>{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:880}});
  try{
   const errors=await open(page,'?view=tehran-payments&finance=ledger&fixtureActor=factoryTehran','پرداخت از تهران');
   const view=page.locator('.finance-workspace');
   await view.getByText('پرداخت مستقل نمونه',{exact:false}).waitFor();
   assert.equal(await view.getByRole('tab').count(),0);
   assert.equal(await view.getByRole('form').count(),0);
   assert.equal(await view.getByText(/سابقهٔ گردش‌های باطل‌شده/).count(),0);
   assert.equal(await page.getByRole('link',{name:/بانک، تنخواه و گردش مالی/}).count(),0);
   const [download]=await Promise.all([page.waitForEvent('download'),view.getByRole('button',{name:'دریافت اکسل پرداخت تهران'}).click()]);
   const book=XLSX.read(readFileSync(await download.path()),{type:'buffer'}),sheet=book.Sheets['پرداخت تهران'];
   assert.equal(sheet.D4.v,'پرداخت مستقل نمونه');
   assert.equal(sheet.E4.v,12345);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(errors,[]);
  }finally{await page.close();}
 }
});

test('assigned PPA2 opens the actual first receipt screen without enabling any manual adjustment',{timeout:90000},async()=>{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 try{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.url+'/tests/fixtures/manager-suite.html?view=inventory-adjustments&fixtureActor=owner',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'اصلاح دستی موجودی',level:2}).waitFor({timeout:20000});
  await page.getByLabel('انبار',{exact:true}).selectOption('LOCAL-RAW-WH');
  await page.getByLabel('کالای کددار').selectOption('LOCAL-PPA2',{timeout:7000});
  await page.getByText('هنوز ردیف موجودی برای این کالا ثبت نشده است.',{exact:false}).waitFor();
  assert.equal(await page.getByLabel('ردیف دقیق موجودی').isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'پیش‌نمایش اصلاح'}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'تأیید و ثبت اصلاح'}).isDisabled(),true);
  await page.getByRole('button',{name:'ثبت اولین موجودی',exact:true}).click();
  await page.waitForURL(url=>url.searchParams.get('view')==='warehouse'
    && url.searchParams.get('section')==='in'
    && url.searchParams.get('receiptWarehouse')==='LOCAL-RAW-WH'
    && url.searchParams.get('receiptCatalog')==='LOCAL-PPA2');
  const form=page.locator('.warehouse-movement-form');
  await form.getByRole('heading',{name:'ثبت اولین موجودی',exact:true}).waitFor();
  const warehouse=form.locator('[name=warehouseId]');
  const catalog=form.getByRole('button',{name:'انتخاب کالای مرکزی انبار'});
  assert.equal(await warehouse.inputValue(),'LOCAL-RAW-WH');
  assert.equal(await warehouse.isDisabled(),true);
  assert.equal(await catalog.isDisabled(),true);
  assert.match(await catalog.innerText(),/EW061.*PPA2/);
  assert.equal(await form.locator('[name=catalogItemId]').inputValue(),'LOCAL-PPA2');
  for(const field of ['quantity','lotNumber','notes'])assert.equal(await form.locator(`[name=${field}]`).inputValue(),'');
  await page.waitForFunction(()=>document.activeElement?.getAttribute('name')==='lotNumber');
  assert.equal(await form.locator('[name=lotNumber]').evaluate(field=>field.required),true);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
});

test('manager home shows overall achievement, concrete attention items, and no zero-count rows',{timeout:120000},async()=>{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 try{
  const errors=await open(page,'?view=dashboard','نبض کارخانه');
  await page.getByRole('button',{name:/خروج اعلامی برنامه‌ها/}).waitFor();
  assert.match(await page.getByRole('button',{name:/خروج اعلامی برنامه‌ها/}).innerText(),/۱[,٬]۴۰۰/);
  assert.match(await page.getByRole('button',{name:/خروج اعلامی برنامه‌ها/}).innerText(),/۵۸[٫.]۳٪/);
  assert.match(await page.getByRole('button',{name:/خروج اعلامی برنامه‌ها/}).innerText(),/تحقق کل/);
  const attention=page.locator('.manager-attention');
  await attention.getByText('محصول نمونهٔ الف',{exact:true}).waitFor();
  assert.match(await attention.innerText(),/قطعهٔ نمونهٔ مونتاژ/);
  assert.match(await attention.innerText(),/پیگیری اصلاح نمونه/);
  assert.doesNotMatch(await attention.innerText(),/۰ ردیف|۰ کار|داده‌های نیازمند بررسی/);
  assert.equal(await page.getByRole('heading',{name:'نیازمند توجه'}).count(),1);
  assert.deepEqual(errors,[]);
  await page.screenshot({path:`${out}/manager-home-1440.png`,fullPage:true});
 }finally{await page.close();}
});

test('production report drills to source records and keeps filters after close and browser Back',{timeout:120000},async()=>{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 try{
  const errors=await open(page,'?view=dashboard','نبض کارخانه');
  await page.getByRole('button',{name:/خروج اعلامی برنامه‌ها/}).click();
  await page.getByRole('heading',{name:'برنامه و عملکرد تولید',level:1}).waitFor();
  await listHeading(page,'production').waitFor();
  await page.screenshot({path:`${out}/production-report-1440.png`,fullPage:true});
  const search=page.getByLabel('جست‌وجو در فهرست');
  await search.fill('الف');
  await page.getByRole('button',{name:'جزئیات برنامه SAMPLE-1405-001'}).waitFor();
  assert.equal(await page.getByRole('button',{name:/جزئیات برنامه/}).count(),1);
  await page.getByRole('button',{name:'جزئیات برنامه SAMPLE-1405-001'}).click();
  await page.getByRole('heading',{name:'رکوردهای منبع خروج اعلامی'}).waitFor();
  assert.match(await page.locator('.manager-detail').innerText(),/SAMPLE-PLAN-A-RECORD-PERIOD/);
  await page.getByRole('button',{name:'بازگشت به فهرست با حفظ فیلتر'}).click();
  await page.getByRole('heading',{name:'رکوردهای منبع خروج اعلامی'}).waitFor({state:'hidden'});
  assert.equal(await search.inputValue(),'الف');
  assert.match(page.url(),/overview_q=/);
  await page.goBack();
  await page.getByRole('heading',{name:'نبض کارخانه',level:1}).waitFor();
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
});

test('obstacles report keeps per-item units, explicit نامشخص, and does not turn a fetch error into zero',{timeout:120000},async()=>{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 try{
  const errors=await open(page,'?view=reports&overview=obstacles&overview_period=1405/08','موانع و پیگیری‌ها');
  const materials=page.locator('.manager-panel').filter({has:page.getByRole('heading',{name:'کسری مواد و مبنای نامشخص'})});
  await materials.getByText('۰٫۰۰۰۰۱ رول',{exact:true}).waitFor();
  assert.match(await materials.innerText(),/عدد/);
  assert.match(await materials.innerText(),/رول/);
  assert.match(await materials.innerText(),/kg/);
  assert.match(await materials.innerText(),/نامشخص/);
  const tasks=page.locator('.manager-panel').filter({has:page.getByRole('heading',{name:'کارهای باز در محدودهٔ مسئولیت من'})});
  assert.match(await tasks.innerText(),/نامشخص/);
  await page.goto(server.url+'/tests/fixtures/manager-suite.html?view=dashboard&fixtureScenario=error');
  await page.getByRole('heading',{name:'نبض کارخانه',level:1}).waitFor({timeout:60000});
  await page.getByText('دریافت ناموفق',{exact:false}).first().waitFor();
  const home=await page.locator('.manager-overview').innerText();
  assert.match(home,/نامشخص/);
  assert.doesNotMatch(home,/خروج اعلامی برنامه‌ها[\s\S]{0,40}۰/);
  assert.doesNotMatch(await page.getByRole('button',{name:/خروج اعلامی/}).innerText(),/(^|[^\d])۰([^\d]|$)/);
  const productionCard=await page.getByRole('button',{name:/خروج اعلامی/}).innerText();
  assert.match(productionCard,/نامشخص/);
  assert.doesNotMatch(productionCard,/تحقق کل\s*۰/);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
});

test('limited role keeps its own workspace and never sees factory pulse',{timeout:120000},async()=>{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 try{
  const errors=await open(page,'?view=dashboard','نبض کارخانه');
  await page.getByLabel('نقش آزمون محلی').selectOption({label:'سرپرست تولید'});
  await page.getByText('کارپوشهٔ سرپرست نمونهٔ محلی',{exact:true}).waitFor({timeout:60000});
  assert.equal(await page.getByRole('heading',{name:'نبض کارخانه'}).count(),0);
  assert.equal(await page.locator('.manager-overview').count(),0);
  await page.getByText('دستورهای اجرایی من',{exact:false}).first().waitFor();
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
});

for(const width of [360,390,1440])test('factory pulse list stays reachable at '+width,{timeout:120000},async()=>{
 const height=width===1440?900:720;
 const page=await browser.newPage({viewport:{width,height}});
 try{
  const path=width===1440?'?view=reports&overview=production&overview_period=1405/08':'?view=reports&overview=obstacles&overview_period=1405/08';
  const title=width===1440?'برنامه و عملکرد تولید':'موانع و پیگیری‌ها';
  const errors=await open(page,path,title);
  await page.addStyleTag({content:'#root>label,#root>.fixture-controls{display:none!important}'});
  const heading=listHeading(page,width===1440?'production':'obstacles');
  await heading.waitFor();
  await page.evaluate(()=>window.scrollTo(0,0));
  if(width===360)await page.screenshot({path:`${out}/obstacles-360.png`,fullPage:true});
  if(width===390)await page.screenshot({path:`${out}/obstacles-390.png`,fullPage:true});
  const top=await heading.evaluate(node=>node.getBoundingClientRect().top);
  assert.ok(Number.isFinite(top),'list heading is in the layout');
  if(width<=390){
   assert.ok(top>=0&&top<height,`list heading top=${top} should be above the fold at height ${height}`);
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
});

for(const width of [390,1440])test('personal home drives production periods, device filters and the decision source at '+width,{timeout:120000},async()=>{
 const page=await browser.newPage({viewport:{width,height:width===390?850:1000}});
 try{
  page.setDefaultTimeout(10000);
  await page.clock.setFixedTime(new Date('2026-11-24T08:00:00Z')); // ۳ آذر تهران
  const errors=await open(page,'?view=dashboard&fixtureActor=owner','داشبورد میلاد نمونهٔ محلی');
  await page.addStyleTag({content:'#root>label,#root>.fixture-controls{display:none!important}'});
  const home=page.getByRole('region',{name:'داشبورد میلاد'});
  const panel=title=>home.locator('article').filter({has:page.getByRole('heading',{name:title,exact:true})});
  const cleanroom=panel('محصولات تولیدشدهٔ کلین‌روم');
  const injection=panel('آمار تزریق');
  const stock=panel('موجودی انبار محصول نهایی');
  const purchases=panel('خریدهای دریافت‌نشده');
  const decisions=home.getByRole('button',{name:/منتظر تصمیم من/});
  await decisions.waitFor();
  await cleanroom.getByText('۵۲',{exact:true}).first().waitFor();
  await injection.getByText('۲۱۰',{exact:true}).waitFor();
  await stock.getByText('۹۵ عدد',{exact:true}).waitFor();
  await purchases.getByText('۳ عدد',{exact:true}).waitFor();
  await panel('عملکرد کلین‌روم در برابر برنامهٔ ماهانه').getByText('محصول نمونهٔ الف',{exact:true}).waitFor();
  await home.getByRole('link',{name:/پروژه‌ها و وظایف/}).waitFor();
  assert.equal(await home.getByRole('button',{name:'ماهانه',exact:true}).getAttribute('aria-pressed'),'true');

  const device=injection.getByLabel('فیلتر دستگاه تزریق');
  assert.equal(await device.locator('option').count(),4);
  await device.selectOption('SIM-60');
  await injection.getByText('در این بازه ثبتی وجود ندارد.').waitFor();
  await device.selectOption('SIM-120-1');
  await injection.getByText('پوشر نمونه',{exact:true}).waitFor();
  assert.equal(await injection.getByText('در کانولای نمونه',{exact:true}).count(),0);
  const reportLink=new URL(await injection.getByRole('link',{name:/گزارش تزریق/}).getAttribute('href'),server.url);
  assert.equal(reportLink.searchParams.get('machine'),'SIM-120-1');
  assert.equal(reportLink.searchParams.get('machineAlias'),'120-1');
  assert.equal(await device.evaluate(node=>getComputedStyle(node).fontFamily.split(',')[0].replaceAll('"','')),'BPA-Injection-Vazirmatn');
  await device.selectOption('160-2');
  await injection.getByText('۱۱۰',{exact:true}).waitFor();
  assert.equal(await injection.getByText('۲۱۰',{exact:true}).count(),0);
  await injection.getByText('در کانولای نمونه',{exact:true}).waitFor();
  await injection.getByText('بدنهٔ نمونه',{exact:true}).waitFor();
  await home.getByRole('button',{name:'روزانه',exact:true}).click();
  await cleanroom.getByText('۳۳',{exact:true}).first().waitFor();
  await injection.getByText('۱۷۰',{exact:true}).waitFor();
  assert.equal(await device.inputValue(),'');
  await home.getByRole('button',{name:'هفتگی',exact:true}).click();
  await cleanroom.getByText('۳۳',{exact:true}).first().waitFor();
  assert.match(await home.locator('.milad-range').innerText(),/۱۴۰۵\/۰۸\/۳۰.*۱۴۰۵\/۰۹\/۰۶/s);
  await home.getByRole('button',{name:'ماهانه',exact:true}).click();
  await cleanroom.getByText('۵۲',{exact:true}).first().waitFor();
  await home.getByRole('button',{name:'بازهٔ دلخواه',exact:true}).click();
  await home.getByRole('button',{name:'باز کردن تقویم تا تاریخ',exact:true}).click();
  await home.getByRole('dialog',{name:'تقویم تا تاریخ'}).getByRole('button',{name:'۳',exact:true}).click();
  await cleanroom.getByText('۳۳',{exact:true}).first().waitFor();
  assert.match(await home.locator('.milad-range').innerText(),/۱۴۰۵\/۰۹\/۰۱.*۱۴۰۵\/۰۹\/۰۳/s);
  assert.match(await decisions.innerText(),/۱/);
  assert.equal(await stock.getByText('۹۵ عدد',{exact:true}).count(),1);
  const warehouseReads=await page.evaluate(()=>window.warehouseReads);
  assert.deepEqual(warehouseReads,['/api/warehouses?section=stock&report=1&warehouseType=finished']);
  await home.getByRole('button',{name:'تازه‌سازی',exact:true}).click();
  await stock.getByText('۹۵ عدد',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.warehouseReads.length),2);

  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const lastCell=panel('عملکرد کلین‌روم در برابر برنامهٔ ماهانه').getByRole('columnheader',{name:'مانده'});
  const bounds=await lastCell.boundingBox();
  assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=width,'monthly remainder must stay inside the viewport');

  if(process.env.BPA_MILAD_DASHBOARD_SCREENSHOTS){
   await home.getByRole('button',{name:'ماهانه',exact:true}).click();
   await cleanroom.getByText('۵۲',{exact:true}).first().waitFor();
   const layout=width===390?'mobile':'desktop';
   await page.screenshot({path:join(process.env.BPA_MILAD_DASHBOARD_SCREENSHOTS,'implemented-'+layout+'.png'),fullPage:true});
  }

  await decisions.click();
  const decisionLink=home.getByRole('link',{name:'تصمیم خرید نمونه',exact:true});
  const destination=new URL(await decisionLink.getAttribute('href'),server.url);
  assert.equal(destination.pathname,'/');
  assert.equal(destination.searchParams.get('view'),'purchase');
  assert.equal(destination.searchParams.get('request'),'P-0');
  // Vite mounts the actual shell at the fixture URL. Preserve the real link's
  // complete query when booting that shell, including the focused request.
  await page.goto(server.url+'/tests/fixtures/manager-suite.html'+destination.search,{waitUntil:'domcontentloaded'});
  await page.getByRole('dialog',{name:'درخواست خرید DRK-LOCAL-0'}).waitFor({timeout:15000});
  await page.waitForFunction(()=>window.warehouseReads.includes('/api/warehouses'));
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
});
