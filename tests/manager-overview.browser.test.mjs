import test from 'node:test';
import assert from 'node:assert/strict';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';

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
