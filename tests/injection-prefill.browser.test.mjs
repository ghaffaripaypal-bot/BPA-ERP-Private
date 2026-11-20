import {selectInjectionDelivery} from './helpers/select-injection-delivery.mjs';
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const latinDigits=s=>String(s).replace(/[۰-۹]/g,ch=>'0123456789'['۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)]).replaceAll('٫','.').replaceAll('٬','');
const shown=async(locator,expected)=>assert.equal(latinDigits(await locator.inputValue()),String(expected));
let server,base;
before(async()=>{const root=fileURLToPath(new URL('../',import.meta.url));server=await createServer({root,configFile:root+'tests/fixtures/operation-vite.config.mjs',css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,watch:{ignored:['**/output/**']}}});await server.listen();base='http://127.0.0.1:'+server.httpServer.address().port;await mkdir(new URL('../output/injection-prefill-20261104/',import.meta.url),{recursive:true});});
after(async()=>server?.close());
const field=(page,label)=>page.getByLabel(label,{exact:true});
const piece=page=>field(page,'وزن یک قطعه (گرم)'),cycle=page=>page.locator('input[name="cycleSeconds"]'),mold=page=>field(page,'قالب'),request=page=>field(page,'مواد تحویل‌گرفته‌شده از انبار');
const basis=page=>page.locator('input[name="injectionConsumption"]').inputValue().then(JSON.parse);
async function start(page,query=''){await page.goto(base+'/tests/fixtures/injection-prefill.html'+query,{waitUntil:'commit'});await request(page).waitFor();await selectInjectionDelivery(page,'SYN-REQ-A');await mold(page).locator('option[value="SYN-M2"]').waitFor({state:'attached'});await field(page,'دستگاه').selectOption('SYN-MACHINE');}
for(const width of [1440,390]){
 test('entry prefill tracks exact request/mold, remains editable and never restores counts '+width,{timeout:120000},async()=>{const browser=await chromium.launch({headless:true,channel:'msedge'});try{const page=await browser.newPage({viewport:{width,height:1000}});await start(page);
  await shown(piece(page),'2.5');await shown(cycle(page),'31');
  assert.deepEqual(await basis(page),{version:1,pieceWeightGrams:'2.5',cavities:'',shots:'',runnerScrapKg:0.125,clumpKg:0});await shown(field(page,'راهگاه (گرم)'),'125');await shown(field(page,'تعداد کل'),'0');
  await piece(page).fill('3.75');await cycle(page).fill('77');await page.evaluate(()=>window.__setPrefillRecords([...window.__prefillHistory]));await shown(piece(page),'3.75');await shown(cycle(page),'77');
  await mold(page).selectOption('SYN-M2');await shown(piece(page),'5.5');await shown(cycle(page),'55');await mold(page).selectOption('SYN-M3');assert.equal(await piece(page).inputValue(),'');assert.equal(await cycle(page).inputValue(),'');
  await selectInjectionDelivery(page,'SYN-REQ-B');await shown(piece(page),'99');await shown(cycle(page),'99');await selectInjectionDelivery(page,'SYN-REQ-A');assert.equal(await mold(page).inputValue(),'SYN-M1');await shown(piece(page),'2.5');await shown(cycle(page),'31');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 }finally{await browser.close();}});
 test('late records fill untouched fields independently and refresh preserves partial edits '+width,{timeout:120000},async()=>{const browser=await chromium.launch({headless:true,channel:'msedge'});try{const page=await browser.newPage({viewport:{width,height:1000}});await start(page,'?late');assert.equal(await piece(page).inputValue(),'');assert.equal(await cycle(page).inputValue(),'');await cycle(page).fill('77');
  await page.evaluate(()=>window.__setPrefillRecords(window.__prefillHistory));await piece(page).evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await shown(piece(page),'2.5');await shown(cycle(page),'77');
  await shown(field(page,'راهگاه (گرم)'),'125');await field(page,'راهگاه (گرم)').fill('45');await piece(page).fill('3.75');await field(page,'کویتهٔ فعال').fill('2');await field(page,'تعداد ضرب').fill('10');
  await page.evaluate(()=>window.__setPrefillRecords([...window.__prefillHistory,{...window.__prefillHistory[1],id:'SYN-NEW',createdAt:'2026-11-04 08:00:00',cycleSeconds:67,operationDetails:JSON.stringify({injection:{consumption:{version:1,pieceWeightGrams:6.5,cavities:99,shots:99,clumpKg:9,runnerScrapKg:9}}})}]));await piece(page).evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await shown(piece(page),'3.75');await shown(cycle(page),'77');assert.equal((await basis(page)).runnerScrapKg,0.045);assert.equal((await basis(page)).shots,'10');assert.equal((await basis(page)).cavities,'2');assert.equal((await basis(page)).clumpKg,0);await shown(field(page,'تعداد کل'),'20');
  await start(page,'?late');await piece(page).fill('4.25');await page.evaluate(()=>window.__setPrefillRecords(window.__prefillHistory));await cycle(page).evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await shown(piece(page),'4.25');await shown(field(page,'راهگاه (گرم)'),'125');await shown(cycle(page),'31');
  await start(page,'?late');await field(page,'راهگاه (گرم)').fill('45');await page.evaluate(()=>window.__setPrefillRecords(window.__prefillHistory));await piece(page).evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await shown(piece(page),'2.5');await shown(field(page,'راهگاه (گرم)'),'45');await shown(cycle(page),'31');
 }finally{await browser.close();}});
 test('edited defaults submit grams/kg correctly and retain mold/search on successful and failed save '+width,{timeout:120000},async()=>{const browser=await chromium.launch({headless:true,channel:'msedge'});try{const page=await browser.newPage({viewport:{width,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await start(page);await mold(page).selectOption('SYN-M2');await field(page,'جست‌وجوی قالب').fill('SYN-M2');
  const fill=async()=>{await piece(page).fill('3.75');await cycle(page).fill('77');await field(page,'کویتهٔ فعال').fill('2');await field(page,'تعداد ضرب').fill('10');await field(page,'تعداد سالم').fill('19');await field(page,'ضایعات').fill('1');await field(page,'راهگاه (گرم)').fill('125');await field(page,'کلوخه و دورریز اضافه (گرم)').fill('50');await page.locator('select[name="shift"]').selectOption('1');};
  await fill();await shown(page.locator('input[name="materialKg"]'),'0.25');await page.getByRole('button',{name:'ثبت نهایی فرم تزریق',exact:true}).click();await page.getByText('فرم ثبت شد · SYN-SAVED',{exact:true}).waitFor();assert.equal(await mold(page).inputValue(),'SYN-M2');assert.equal(await field(page,'جست‌وجوی قالب').inputValue(),'SYN-M2');assert.equal((await basis(page)).shots,'');assert.equal((await basis(page)).clumpKg,0);
  await page.evaluate(()=>window.__setPrefillRecords([...window.__prefillHistory,{...window.__prefillHistory[2],id:'SYN-AFTER-SUCCESS',createdAt:'2026-11-04 08:00:00',cycleSeconds:88}]));await cycle(page).evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await shown(cycle(page),'88');
  await fill();await page.getByRole('button',{name:'ثبت نهایی فرم تزریق',exact:true}).click();await page.getByText('خطای ساختگی؛ ورودی حفظ شود',{exact:true}).waitFor();await shown(piece(page),'3.75');await shown(cycle(page),'77');await shown(field(page,'راهگاه (گرم)'),'125');assert.equal(await mold(page).inputValue(),'SYN-M2');assert.equal(await field(page,'جست‌وجوی قالب').inputValue(),'SYN-M2');
  const posts=await page.evaluate(()=>window.__prefillPosts);assert.equal(posts.length,2);for(const post of posts){assert.equal(post.cycleSeconds,'77');assert.equal(post.moldCode,'SYN-M2');assert.equal(post.injectionConsumption.pieceWeightGrams,'3.75');assert.equal(post.injectionConsumption.runnerScrapKg,0.125);assert.equal(post.materialKg,'0.25');assert.equal(post.totalCount,20);}
  assert.deepEqual(errors,[]);await page.screenshot({path:fileURLToPath(new URL('../output/injection-prefill-20261104/form-'+width+'.png',import.meta.url)),fullPage:true});
 }finally{await browser.close();}});
}
