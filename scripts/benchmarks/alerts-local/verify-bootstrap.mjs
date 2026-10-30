// Functional checks against a locally packaged production bundle. This is not a
// timing benchmark: routing is used only to inject auth/source failure states.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const origin=process.argv[2],sessionFile=process.argv[3],output=process.argv[4];
const url=new URL(origin);
if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.pathname!=='/')throw Error('LOCAL_ORIGIN_REQUIRED');
const credentials=JSON.parse(await fs.readFile(sessionFile,'utf8'));
const {chromium}=await import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost','--disable-background-networking']});
const checks=[],errors=[],hydrationErrors=[],priorities=[];
const required=new Set(['/api/warehouses','/api/catalog','/api/production-orders','/api/purchase-requests','/api/quality-releases']);
async function createPage(width,loggedIn=true){
 const context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block'});
 await context.addCookies([{name:'bpa_migration',value:credentials.gate,url:origin,httpOnly:true},...(loggedIn?[{name:'bpa_session',value:credentials.session,url:origin,httpOnly:true}]:[])]);
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error'&&/hydration|Minified React error|Content Security Policy|Refused to execute|Refused to apply/i.test(message.text()))hydrationErrors.push(message.text());});
 const cdp=await context.newCDPSession(page);await cdp.send('Network.enable');cdp.on('Network.requestWillBeSent',event=>{if(/\/_next\/static\/chunks\/index-[^/]+\.js$/.test(event.request.url))priorities.push(event.request.initialPriority);});
 return {context,page};
}
async function populated(page){await page.locator('.action-alerts[data-all-count][aria-busy="false"]').waitFor();}
async function styled(page){
 await page.evaluate(()=>document.fonts.ready);
 assert.match(await page.locator('body').evaluate(element=>getComputedStyle(element).fontFamily),/Vazir/);
 assert.ok(await page.evaluate(()=>document.fonts.check('12px BPA-Vazir')));
 assert.ok(await page.evaluate(()=>[...document.querySelectorAll('link[rel="stylesheet"]')].every(link=>link.sheet&&(!link.media||link.media==='all'))));
}
try{
 for(const width of [1440,390]){
  const {context,page}=await createPage(width);let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/auth/me',async route=>{await gate;await route.continue();});
  const completed=new Set(),bodies=[];page.on('response',response=>{const path=new URL(response.url()).pathname;if(required.has(path)&&response.status()===200)bodies.push(response.body().then(()=>completed.add(path)));});
  await page.goto(origin+'?view=system-alerts',{waitUntil:'domcontentloaded'});
  await page.locator('[data-startup-alert].alert-skeleton').waitFor({state:'visible'});
  assert.match(await page.locator('[data-startup-alert]').innerText(),/بررسی نشست.*داده‌ها هنوز دریافت نشده‌اند/);
  assert.equal(await page.locator('[data-all-count],[data-alert-id]').count(),0);
  release();await populated(page);await Promise.all(bodies);assert.equal(completed.size,5);
  assert.equal(await page.locator('[data-startup-alert]').count(),0);await styled(page);
  // Real Home navigation mounts the physically split profile workspace and its
  // CSS. No form submission, profile change or business write is performed.
  await page.getByRole('button',{name:'بازکردن پروفایل',exact:true}).click();
  await page.locator('.profile-form').waitFor();await styled(page);
  assert.equal(await page.locator('.profile-form').evaluate(element=>getComputedStyle(element).borderTopWidth),'3px');
  assert.equal(await page.locator('[data-startup-alert].alert-skeleton').count(),0);
  checks.push({width,scenario:'pending-auth-real-five-bodies-and-profile-navigation',passed:true});await context.close();
 }
 {
  const {context,page}=await createPage(390,false);await page.goto(origin+'?view=system-alerts');
  await page.locator('.login-card').waitFor();
  await page.getByRole('heading',{name:'خوش آمدید',exact:true}).waitFor();
  assert.equal(await page.locator('[data-startup-alert],[data-all-count]').count(),0);await styled(page);
  checks.push({scenario:'actual-auth-401-login',passed:true});await context.close();
 }
 {
  const {context,page}=await createPage(1440);await page.route('**/api/auth/me',route=>route.fulfill({status:500,contentType:'application/json',body:'{"error":"LOCAL_AUTH_FAILURE"}'}));
  await page.goto(origin+'?view=system-alerts');await page.getByRole('heading',{name:'ارتباط شروع سامانه کامل نشد',exact:true}).waitFor();
  assert.equal(await page.locator('[data-startup-alert],[data-all-count]').count(),0);
  await page.unroute('**/api/auth/me');await page.getByRole('button',{name:'تلاش دوباره برای اتصال',exact:true}).click();await populated(page);
  checks.push({scenario:'auth-500-then-real-retry',passed:true});await context.close();
 }
 {
  const {context,page}=await createPage(1440);await page.route('**/api/catalog?alerts=1',route=>route.fulfill({status:403,contentType:'application/json',body:'{"error":"LOCAL_SOURCE_FORBIDDEN"}'}));
  await page.goto(origin+'?view=system-alerts');await page.getByText('LOCAL_SOURCE_FORBIDDEN',{exact:false}).waitFor();
  assert.equal(await page.locator('[data-startup-alert],[data-all-count],[data-alert-id]').count(),0);
  await page.unroute('**/api/catalog?alerts=1');await page.getByRole('button',{name:'تلاش دوباره',exact:true}).click();await populated(page);
  checks.push({scenario:'source-403-no-counts-then-real-retry',passed:true});await context.close();
 }
 assert.ok(priorities.includes('High'),'Hydration entry did not receive actual CDP High priority');
 assert.deepEqual(errors,[]);assert.deepEqual(hydrationErrors,[]);
}finally{
 await browser.close();
 const result={localOnly:true,functionalNotTiming:true,checks,errors,hydrationErrors,actualHydrationEntryPriorities:priorities};
 await fs.writeFile(output,JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));
}
