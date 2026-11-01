// Functional checks against a locally packaged production bundle. This is not a
// timing benchmark: routing is used only to inject auth/source failure states.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const origin=process.argv[2],sessionFile=process.argv[3],output=process.argv[4],scope=process.argv[5]||'all';
if(!['all','alerts','workspaces','reminder'].includes(scope))throw Error('SCOPE');
const url=new URL(origin);
if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.pathname!=='/')throw Error('LOCAL_ORIGIN_REQUIRED');
const credentials=JSON.parse(await fs.readFile(sessionFile,'utf8'));
const {chromium}=await import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost','--disable-background-networking']});
const checks=[],errors=[],hydrationErrors=[],priorities=[],workspacePriorities=[];
const required=new Set(['/api/warehouses','/api/catalog','/api/production-orders','/api/purchase-requests','/api/quality-releases']);
async function createPage(width,loggedIn=true,sessionCredentials=credentials){
 const context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block'});
 await context.addCookies([{name:'bpa_migration',value:sessionCredentials.gate,url:origin,httpOnly:true},...(loggedIn?[{name:'bpa_session',value:sessionCredentials.session,url:origin,httpOnly:true}]:[])]);
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error'&&/hydration|Minified React error|Content Security Policy|Refused to execute|Refused to apply/i.test(message.text()))hydrationErrors.push(message.text());});
 const cdp=await context.newCDPSession(page);await cdp.send('Network.enable');cdp.on('Network.requestWillBeSent',event=>{if(/\/_next\/static\/chunks\/index-[^/]+\.js$/.test(event.request.url))priorities.push(event.request.initialPriority);if(/\/(?:PerformanceReviewView|ManagementReportsView|AuditReport)-[^/]+\.js$/.test(event.request.url))workspacePriorities.push({path:new URL(event.request.url).pathname,priority:event.request.initialPriority});});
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
 if(scope==='all'||scope==='alerts'){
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
 }
 if(scope==='all'||scope==='workspaces')for(const scenario of [
  {view:'performance',search:'?view=performance',code:['PerformanceReviewView-'],required:'/api/daily-reports',auth:'ok'},
  {view:'audit',search:'?view=reports&report=audit',code:['ManagementReportsView-','AuditReport-'],required:'/api/audit-log',auth:'ok'},
  {view:'audit',search:'?view=reports&report=audit',code:['ManagementReportsView-','AuditReport-'],required:'/api/audit-log',auth:'ok',source:'403'},
  {view:'audit',search:'?view=reports&report=audit',code:['ManagementReportsView-','AuditReport-'],auth:'401'},
  {view:'performance',search:'?view=performance',code:['PerformanceReviewView-'],auth:'500'},
 ]){
  const priorityOffset=workspacePriorities.length;
  const {context,page}=await createPage(1440,scenario.auth!=='401');let release,unlocked=false;
  const gate=new Promise(resolve=>{release=resolve;}),earlyPrivateRequests=[],allPrivateRequests=[];
  page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.startsWith('/api/')&&path!=='/api/auth/me'){allPrivateRequests.push(path);if(!unlocked)earlyPrivateRequests.push(path);}});
  if(scenario.source==='403')await page.route('**/api/audit-log*',route=>route.fulfill({status:403,contentType:'application/json',body:'{"error":"LOCAL_REPORT_SOURCE_FORBIDDEN"}'}));
  await page.route('**/api/auth/me',async route=>{await gate;if(scenario.auth==='500')await route.fulfill({status:500,contentType:'application/json',body:'{"error":"LOCAL_AUTH_FAILURE"}'});else await route.continue();});
  await page.goto(origin+scenario.search,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(code=>code.every(name=>performance.getEntriesByType('resource').some(resource=>resource.name.includes('/'+name))),scenario.code,{timeout:5000});
  assert.ok(scenario.code.every(name=>workspacePriorities.slice(priorityOffset).some(request=>request.path.includes('/'+name)&&request.priority==='High')),'Selected public workspace entry did not receive actual CDP High priority');
  assert.deepEqual(earlyPrivateRequests,[],'Only public workspace code may load while authentication is pending');
  assert.equal(await page.locator('[data-all-count],[data-alert-id],.audit-report,.report-performance').count(),0);
  const requiredBody=scenario.required?page.waitForResponse(response=>new URL(response.url()).pathname===scenario.required&&response.status()===(scenario.source==='403'?403:200)):null;
  unlocked=true;release();
  if(requiredBody){
   await(await requiredBody).body();
   if(scenario.source==='403'){
    await page.getByText('LOCAL_REPORT_SOURCE_FORBIDDEN',{exact:false}).waitFor();
    assert.equal(await page.locator('.audit-report table').count(),0);
    assert.ok(await page.getByRole('button',{name:'اکسل همه نتایج ممیزی',exact:true}).isDisabled());
    await page.unroute('**/api/audit-log*');
    const retry=page.waitForResponse(response=>new URL(response.url()).pathname===scenario.required&&response.status()===200);
    await page.locator('.audit-report').getByRole('button',{name:'تلاش دوباره',exact:true}).click();await(await retry).body();
    await page.locator('.audit-report table tbody tr').first().waitFor();
   }
   if(scenario.view==='performance'){
    const threshold=page.getByRole('spinbutton',{name:'مرز قرمز و کهربایی',exact:true});
    await threshold.fill('51');const clock=await page.locator('.top-date time').innerText();
    await page.waitForFunction(previous=>document.querySelector('.top-date time')?.textContent!==previous,clock);
    assert.equal(await threshold.inputValue(),'51','A parent clock render remounted the loaded workspace');
    // Exercise actual Home logout state with a local response only. The native
    // session is synthetic, and this check performs no server/business write.
    await page.route('**/api/auth/logout',route=>route.fulfill({status:200,contentType:'application/json',body:'{"ok":true}'}));
    await page.getByRole('button',{name:'خروج از حساب',exact:false}).click();await page.locator('.login-card').waitFor();
    assert.equal(await page.locator('.app-shell,.dr-performance-table,.audit-report,[data-all-count]').count(),0);
    checks.push({scenario:'stable-performance-draft-after-clock-and-local-response-logout-private-barrier',passed:true});
   }else if(!scenario.source){
    const search=page.locator('input[name="auditSearch"]');await search.fill('local-only-unsent-filter');
    const clock=await page.locator('.top-date time').innerText();await page.waitForFunction(previous=>document.querySelector('.top-date time')?.textContent!==previous,clock);
    assert.equal(await search.inputValue(),'local-only-unsent-filter','A parent clock render remounted the loaded audit report');
    checks.push({scenario:'stable-audit-draft-after-parent-clock',passed:true});
   }
  }
  else if(scenario.auth==='401'){await page.locator('.login-card').waitFor();assert.deepEqual(allPrivateRequests,[]);}
  else{await page.getByRole('heading',{name:'ارتباط شروع سامانه کامل نشد',exact:true}).waitFor();assert.deepEqual(allPrivateRequests,[]);}
  checks.push({scenario:`${scenario.view}-public-code-only-before-auth-${scenario.auth}${scenario.source?'-source-'+scenario.source:''}`,passed:true});await context.close();
 }
 if(scope==='reminder'){
  const other=JSON.parse(await fs.readFile(process.argv[6],'utf8'));
  for(const [role,sessionCredentials] of [['manager',credentials],['non-manager',other]]){
   const {context,page}=await createPage(1440,true,sessionCredentials);let release,unlocked=false;
   const gate=new Promise(resolve=>{release=resolve;}),early=[];
   await context.route('**/api/**',route=>{
    const request=route.request(),path=new URL(request.url()).pathname;
    if(request.method()==='GET')return route.continue();
    if(request.method()==='POST'&&path==='/api/auth/activity')return route.fulfill({status:200,contentType:'application/json',body:'{"ok":true}'});
    throw Error('REMINDER_CHECK_REFUSES_WRITES');
   });
   page.on('request',request=>{const path=new URL(request.url()).pathname;if(!unlocked&&path.startsWith('/api/')&&path!=='/api/auth/me')early.push(path);});
   await page.route('**/api/auth/me',async route=>{await gate;await route.continue();});
   const ownReport=page.waitForResponse(response=>{const target=new URL(response.url());return target.pathname==='/api/daily-reports'&&!target.search&&response.status()===200;});
   const user=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/auth/me'&&response.status()===200);
   await page.goto(origin+'?view=dashboard',{waitUntil:'domcontentloaded'});await page.locator('.session-loading').waitFor();
   assert.deepEqual(early,[]);assert.equal(await page.locator('.dr-reminder,.app-shell').count(),0);unlocked=true;release();
   const reportData=await(await ownReport).json(),userData=await(await user).json();assert.equal(reportData.userId,userData.user.id);
   if(role==='manager'){await page.locator('.app-shell').waitFor();assert.equal(await page.locator('.dr-reminder').count(),0);}
   else{
    await page.locator('.dr-reminder').waitFor();assert.doesNotMatch(await page.locator('.dr-reminder').innerText(),/دریافت نشد/);
    await page.locator('.dr-reminder').getByRole('button',{name:/بازکردن گزارش روزانه/}).click();
    await page.waitForURL(target=>target.searchParams.get('view')==='daily-reports');await page.locator('.daily-reports').waitFor();await styled(page);
   }
   checks.push({scenario:`native-${role}-reminder-role-auth-and-open-preserved`,passed:true});await context.close();
  }
 }
 assert.ok(priorities.includes('High'),'Hydration entry did not receive actual CDP High priority');
 assert.deepEqual(errors,[]);assert.deepEqual(hydrationErrors,[]);
}finally{
 await browser.close();
 const result={localOnly:true,functionalNotTiming:true,checks,errors,hydrationErrors,actualHydrationEntryPriorities:priorities,actualWorkspaceEntryPriorities:workspacePriorities};
 await fs.writeFile(output,JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));
}
