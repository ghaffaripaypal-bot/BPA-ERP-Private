import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {mkdirSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const XLSX=createRequire(import.meta.url)('xlsx-js-style');
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
const material=(kg)=>({status:kg===null?'unknown':'known',kg});
const summary=(knownKg,totalKg)=>({knownKg,totalKg,unknownEvents:totalKg===null?1:0});
const report={version:1,scope:{month:'1405/08',label:'آبان 1405',start:'1405/08/01',end:'1405/09/01'},partial:true,policy:{monthlyQCIncludesDaily:true,monthlyAggregateAddedToDaily:false},sourceStatus:{monthlyQC:'not_recorded'},
 definitions:{production:'ثبت واقعی بسته‌بندی؛ دریافت نهایی دوباره شمرده نمی‌شود.',mass:'مصرف فرمولی / حسابداری؛ برداشت جدید از موجودی نیست.',scrap:'تجمیع کل ماهانه QC شامل ضایعات روزانه است و دوباره با روزانه جمع نمی‌شود؛ تجمیع ماهانه QC هنوز ثبت نشده است.'},
 production:[{id:'SYN-PK',sourceId:'SYN-PK',kind:'packaging',date:'1405/08/02',productName:'محصول آزمایشی',productCode:'SYN-P',bomRevisionId:'SYN-BOM',bomRevisionNo:7,quantity:10,unit:'عدد',PC:material(0.6802),ABS:material(0.468),source:{file:'synthetic.pdf',sha256:'a'.repeat(64),page:1,bom:'SYN-BOM1'}}],
 injectionScrap:[{id:'SYN-INJ',sourceId:'SYN-INJ',date:'1405/08/03',material:'PC',materialCode:'PC-121R',massKg:0.06,unit:'kg'}],
 lineScrap:[{id:'SYN-QC',sourceId:'SYN-QC',date:'1405/08/03',part:'قطعه آزمایشی',kind:'qc',quantity:3,unit:'عدد قطعه',massKg:null,overlap:true,reason:'احتمال هم‌پوشانی مونتاژ و QC'}],
 issues:[{code:'RECIPE_MASS_UNKNOWN',sourceId:'SYN-UNKNOWN',reason:'مرجع وزن کامل نیست.'}],
 totals:{production:{PC:summary(0.6802,0.6802),ABS:summary(0.468,0.468)},injection:{PC:summary(0.06,0.06),ABS:summary(0,0)},line:{PC:summary(0,null),ABS:summary(0,null)},dailyWasteSubtotal:{PC:summary(0.06,null),ABS:summary(0,null)},wasteTotal:{PC:summary(null,null),ABS:summary(null,null)},accountingConsumption:{PC:summary(0.7402,null),ABS:summary(0.468,null)}}};

test('Tehran read-only report preserves partial totals, source identities, output grants and stale/error protection at1440/390',{timeout:120000},async()=>{
 const out='output/tehran-monthly-stage1';mkdirSync(out,{recursive:true});
 const server=await createServer({configFile:false,root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:out+'/vite',plugins:[react()],server:{host:'127.0.0.1',port:0,watch:{ignored:['**/output/**']}},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style']}});let browser;
 try{await server.listen();const base='http://127.0.0.1:'+server.httpServer.address().port;browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:1000}}),requests=[],errors=[];let fail=false;
   page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/api/**',route=>{const request=route.request();requests.push({url:request.url(),method:request.method()});return route.fulfill({status:fail?500:200,json:request.url().includes('access-operation')?{}:fail?{error:'Synthetic read failed'}:{report}});});
   await page.goto(base+'/tests/fixtures/tehran-monthly-cardex.html');
   try{await page.locator('td').filter({hasText:'محصول آزمایشی'}).waitFor({timeout:5000});}
   catch(cause){throw new Error(JSON.stringify({errors,body:await page.locator('body').innerText()}),{cause});}
   const panel=page.locator('[data-tehran-monthly-cardex]');assert.match(await panel.innerText(),/مصرف فرمولی/);assert.match(await panel.innerText(),/ضایعات روزانه، جمع معلوم: ۰٫۰۶/);assert.match(await panel.innerText(),/زیرجمع حسابداری مستند: ۰٫۷۴۰۲/);assert.match(await panel.innerText(),/تجمیع ماهانه QC هنوز ثبت نشده/);assert.match(await panel.innerText(),/دوباره با روزانه جمع نمی‌شود/);
   await page.getByText('جزئیات منبع',{exact:true}).click();assert.match(await panel.innerText(),/SYN-BOM/);assert.match(await panel.innerText(),/synthetic.pdf/);
   await page.evaluate(()=>{window.print=()=>{document.documentElement.dataset.printed='yes';};});await page.getByRole('button',{name:'چاپ گزارش'}).click();await page.waitForFunction(()=>document.documentElement.dataset.printed==='yes');
   assert.ok(requests.some(request=>request.url.includes('purpose=print')));
   assert.ok(requests.some(request=>request.url.includes('access-operation')&&request.url.includes('action=print')));
   const downloadReady=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل گزارش'}).click();const download=await downloadReady;
   const workbookPath=`${out}/report-${width}.xlsx`;await download.saveAs(workbookPath);const workbook=XLSX.readFile(workbookPath);
   assert.ok(requests.some(request=>request.url.includes('purpose=export')));
   const exported=XLSX.utils.sheet_to_json(workbook.Sheets['جمع و ابهام'],{header:1});assert.equal(exported[1][2],'نامشخص');assert.equal(exported[1][1],0.06);assert.equal(exported[1][3],0.7402);assert.equal(exported[1][4],'نامشخص');
   assert.equal(XLSX.utils.sheet_to_json(workbook.Sheets['تولید و مواد'],{header:1})[1][0],'SYN-PK');
   await page.screenshot({path:`${out}/report-${width}.png`,fullPage:true});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   fail=true;await page.getByRole('button',{name:'تازه‌سازی گزارش'}).click();await page.getByRole('alert').waitFor();assert.equal(await page.locator('td').filter({hasText:'محصول آزمایشی'}).count(),0,'failed reload hides stale report');
   assert.equal(requests.every(request=>request.method==='GET'),true);assert.deepEqual(errors,[]);await page.close();
   const denied=await browser.newPage({viewport:{width,height:1000}});await denied.route('**/api/**',route=>route.fulfill({json:{report}}));await denied.goto(base+'/tests/fixtures/tehran-monthly-cardex.html?deny');await denied.locator('td').filter({hasText:'محصول آزمایشی'}).waitFor();assert.equal(await denied.getByRole('button',{name:'چاپ گزارش'}).isDisabled(),true);assert.equal(await denied.getByRole('button',{name:'اکسل گزارش'}).isDisabled(),true);await denied.close();
  }
 }finally{await browser?.close();await server.close();}
});
