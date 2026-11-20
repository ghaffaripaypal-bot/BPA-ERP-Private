import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
const pw=process.env.BPA_PLAYWRIGHT_MODULE||'playwright';
const {chromium}=await import(pw);
const base=process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4185';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local fixture only');
const output='output/warehouse-qc-20261022';await mkdir(output,{recursive:true});
async function open(browser,width,query){
 const page=await browser.newPage({viewport:{width,height:1000}});page.setDefaultTimeout(30000);
 const errors=[],events=[];let droppedEvents=0,status=null,phase='navigation';
 const role=new Map([['employee','employee'],['unlinked','unlinked'],['manager','manager-1'],['rostami','manager-2']]).get(new URLSearchParams(query).get('actor'))||'unknown';
 // Never persist free text, query strings, account IDs, headers or payloads.
 const safePath=value=>{
  try{
   const url=new URL(value,base);if(url.origin!==new URL(base).origin)return '[external]';
   const pathname=decodeURIComponent(url.pathname);
   if(['/tests/fixtures/payroll-leave.html','/tests/fixtures/payroll-leave-harness.tsx','/favicon.ico','/@vite/client','/@react-refresh'].includes(pathname))return pathname;
   const file=path.resolve(pathname.slice(1));
   if(file.startsWith(path.resolve('app')+path.sep)&&/\.(?:tsx?|mjs|css)$/.test(file)&&existsSync(file))return '/app/'+path.relative(path.resolve('app'),file).split(path.sep).join('/');
   for(const route of ['/api/payroll','/api/personnel-summary','/api/master-definitions'])if(pathname===route||pathname.startsWith(route+'/'))return route+(pathname===route?'':'/[redacted]');
  }catch{ /* best-effort: failure is intentionally ignored */ }
  return '[redacted]';
 };
 const number=value=>Number.isInteger(value)&&value>=0&&value<=10000000?value:null;
 const location=value=>({path:safePath(value?.url||''),lineNumber:number(value?.lineNumber),columnNumber:number(value?.columnNumber)});
 const errorName=error=>['Error','TimeoutError','TypeError','ReferenceError','SyntaxError','RangeError','URIError','EvalError','AggregateError'].includes(error?.name)?error.name:'Error';
 const record=event=>{if(events.length<100)events.push(event);else droppedEvents++;};
 page.on('pageerror',error=>{
  const locations=[...String(error.stack||'').matchAll(/https?:\/\/[^\s)]+/g)].slice(0,8).map(match=>{
   const parts=/^(.*):(\d+):(\d+)$/.exec(match[0]);return location({url:parts?parts[1]:match[0],lineNumber:parts?Number(parts[2]):null,columnNumber:parts?Number(parts[3]):null});
  });
  const event={kind:'pageerror',name:errorName(error),locations};if(errors.length<100)errors.push(event);record(event);
 });
 page.on('console',message=>{if(message.type()==='error')record({kind:'console',type:'error',location:location(message.location())});});
 page.on('requestfailed',request=>{
  const code=/^net::ERR_[A-Z_]+/.exec(request.failure()?.errorText||'')?.[0];
  record({kind:'requestfailed',path:safePath(request.url()),method:['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(request.method())?request.method():'OTHER',resourceType:['document','stylesheet','image','media','font','script','texttrack','xhr','fetch','eventsource','websocket','manifest','other'].includes(request.resourceType())?request.resourceType():'other',code:['net::ERR_FAILED','net::ERR_ABORTED','net::ERR_CONNECTION_REFUSED','net::ERR_CONNECTION_RESET','net::ERR_TIMED_OUT','net::ERR_NAME_NOT_RESOLVED','net::ERR_BLOCKED_BY_CLIENT','net::ERR_INTERNET_DISCONNECTED','net::ERR_EMPTY_RESPONSE','net::ERR_SSL_PROTOCOL_ERROR','net::ERR_CERT_AUTHORITY_INVALID','net::ERR_CERT_DATE_INVALID'].includes(code)?code:'unknown'});
 });
 page.on('response',response=>{if(response.status()>=400)record({kind:'response-error',path:safePath(response.url()),status:response.status()});});
 try{
  const response=await page.goto(base+'/tests/fixtures/payroll-leave.html?'+query,{waitUntil:'commit',timeout:90000});status=response?.status()??null;
  phase='page-visible';await page.locator('.payroll-page').waitFor({timeout:90000});return {page,errors};
 }catch(error){
  let documentState={readyState:null,rootCount:null,payrollCount:null,errorOverlay:null},timer;
  try{
   const observed=await Promise.race([
    page.evaluate(()=>({readyState:document.readyState,rootCount:document.querySelectorAll('#root').length,payrollCount:document.querySelectorAll('.payroll-page').length,errorOverlay:!!document.querySelector('vite-error-overlay')})),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Diagnostic DOM unavailable')),2000);}),
   ]);
   documentState={readyState:['loading','interactive','complete'].includes(observed?.readyState)?observed.readyState:null,rootCount:number(observed?.rootCount),payrollCount:number(observed?.payrollCount),errorOverlay:typeof observed?.errorOverlay==='boolean'?observed.errorOverlay:null};
  }catch{ /* best-effort: failure is intentionally ignored */ }finally{clearTimeout(timer);}
  try{
   const directory=path.resolve(process.env.BPA_BROWSER_ARTIFACT_ROOT||output);
   if(!directory.startsWith(path.resolve('output')+path.sep))throw new Error('Evidence must stay in output');
   await mkdir(directory,{recursive:true});const folder=await mkdtemp(path.join(directory,'leave-open-'));
   await writeFile(path.join(folder,'evidence.json'),JSON.stringify({version:1,role,width,phase,error:{name:errorName(error)},navigation:{path:'/tests/fixtures/payroll-leave.html',currentPath:safePath(page.url()),status},document:documentState,events,droppedEvents},null,2)+'\n',{flag:'wx'});
  }catch{console.error('Leave privacy failure evidence could not be saved.');}
  throw error;
 }
}
async function finish(page,errors,label){assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);await page.screenshot({path:`${output}/${label}.png`,fullPage:true});await page.close();}

test('leave privacy selectors and history enforce own scope, unlinked denial and both fixed managerial accounts at 1440/390',{timeout:300000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1440,390])for(const actor of ['employee','unlinked','manager','rostami']){
  const {page,errors}=await open(browser,width,`leaveOnly&privacyCases&actor=${actor}`);
  const form=page.locator('#payroll-leave-form'),history=page.locator('.payroll-leave-history');await history.waitFor();
  const values=await form.locator('select[name=personnelId] option').evaluateAll(options=>options.map(o=>o.value).filter(Boolean));
  assert.deepEqual(values,actor==='employee'?['P1']:actor==='unlinked'?[]:['P1','P2','P10']);
  const text=await history.textContent();
  if(['employee','unlinked'].includes(actor)){assert.equal(text.includes('نفر دو'),false);assert.equal(text.includes('توضیح خصوصی دیگری'),false);}
  if(actor==='employee'){
   assert.equal(text.includes('نفر یک'),true);assert.equal(await form.locator('fieldset').isDisabled(),false);
   if(width===390)await history.getByRole('button',{name:'نمایش جزئیات'}).first().click();
   await history.getByRole('button',{name:'ویرایش مرخصی نفر یک 1405/07/01',exact:true}).click();
   await form.locator('input[name=notes]').fill('اصلاح فقط پرونده خود');await form.getByRole('button',{name:'ذخیره ویرایش',exact:true}).click();
   await page.waitForFunction(()=>{const text=document.querySelector('#last-payload')?.textContent;if(!text)return false;const p=JSON.parse(text);return p.action==='update-leave'&&p.personnelId==='P1';});
  }else if(actor==='unlinked'){assert.notEqual(await form.locator('fieldset').getAttribute('disabled'),null);assert.equal(await form.getByRole('button',{name:'ارسال درخواست مرخصی',exact:true}).count(),0);assert.equal(await history.getByRole('button',{name:/ویرایش مرخصی/}).count(),0);}
  else{assert.equal(text.includes('نفر یک'),true);assert.equal(text.includes('نفر دو'),true);assert.equal(text.includes('توضیح خصوصی دیگری'),true);if(width===390)await history.locator('tbody tr').filter({hasText:'نفر دو'}).getByRole('button',{name:'نمایش جزئیات'}).click();await history.getByRole('button',{name:'ویرایش مرخصی نفر دو 1405/07/01',exact:true}).click();assert.equal(await form.locator('select[name=personnelId]').inputValue(),'P2');}
  await finish(page,errors,`leave-privacy-${actor}-${width}`);
 }}finally{await browser.close();}
});

test('foreign personnel summary shows denial without false zero or baseline editor and keeps advance information at 1440/390',{timeout:300000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1440,390])for(const actor of ['employee','manager','rostami']){
  const {page,errors}=await open(browser,width,`tab=summary&privacyCases&actor=${actor}`),summary=page.locator('.personnel-summary');await summary.waitFor();
  await summary.locator('select').selectOption('P2');await summary.getByRole('textbox',{name:'از تاریخ شمسی',exact:true}).fill('1405/07/01');await summary.getByRole('textbox',{name:'تا تاریخ شمسی',exact:true}).fill('1405/07/30');await summary.getByRole('button',{name:'نمایش گزارش',exact:true}).click();
  await summary.getByRole('heading',{name:/نفر دو —/}).waitFor();
  if(actor==='employee'){
   assert.equal(await summary.getByText('به اطلاعات مرخصی این پرسنل دسترسی ندارید.',{exact:true}).count(),1);
   assert.equal(await summary.locator('.success-message').count(),0);assert.equal(await summary.locator('input[name=usedDays]').count(),0);
   assert.equal(await summary.locator('th').filter({hasText:'مصرف مبنا'}).count(),0);assert.equal(await summary.locator('td[data-label="مبلغ (ریال)"]').filter({hasText:'۱۲۳٬۴۵۶'}).isVisible(),true);
  }else{assert.equal(await summary.locator('.success-message').count(),1);assert.equal(await summary.locator('input[name=usedDays]').count(),1);assert.equal((await summary.innerText()).includes('دسترسی ندارید'),false);}
  await finish(page,errors,`leave-summary-${actor}-${width}`);
 }}finally{await browser.close();}
});
