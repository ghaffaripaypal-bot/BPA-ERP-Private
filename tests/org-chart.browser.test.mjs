import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:63337';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local preview only');
const output=fileURLToPath(new URL('../output/org-chart-048/',import.meta.url));
await mkdir(output,{recursive:true});

test('actual chart shows each holder and assigned registrar without rendering editor accounts for a viewer',async()=>{
 const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
 try{
  for(const canEdit of [false,true]){
   const page=await browser.newPage({viewport:{width:390,height:844}});
   const holder=(id,name,registrar)=>({id,fullName:name,personnelNo:id,grants:[{name:registrar,...(canEdit?{registrarUserId:id+'-R'}:{}),canRegisterLeave:1,canRegisterOvertime:0}]});
   const people=[holder('1','متصدی اول','ثبت‌کننده اول'),holder('2','متصدی دوم','ثبت‌کننده دوم')];
   await page.route('**/api/payroll?scope=org-chart',route=>route.fulfill({json:{permissions:{canEdit},people,positions:[{id:'P',title:'سمت نمونه',holders:people,parentId:'',isFinalApprover:0}],accounts:canEdit?[{id:'EDIT',name:'نامزد انتخاب'}]:[],unassigned:[]}}));
   await page.goto(base+'/tests/fixtures/org-chart-workspace.html');
   await page.getByRole('tree',{name:'چارت سازمانی'}).waitFor();
   await page.getByRole('tree').getByRole('button').last().click();
   if(canEdit){await page.getByLabel('افزودن ثبت‌کننده').selectOption('EDIT');}
   else{
    const readable=page.getByRole('region',{name:'ثبت‌کنندگان فعلی'});
    for(const person of people){await readable.getByText(person.fullName).waitFor();await readable.getByText(person.grants[0].name,{exact:false}).waitFor();}
    assert.equal(await page.getByLabel('افزودن ثبت‌کننده').count(),0);
   }
   await page.close();
  }
 }finally{await browser.close();}
});

test('org chart positions are editable in RTL and leave/overtime follow two-stage approval',async()=>{
 const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1100}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/tests/fixtures/org-chart.html',{waitUntil:'commit',timeout:90000});
  assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
  await page.getByRole('tree',{name:'چارت سازمانی'}).waitFor();
  await page.getByRole('button',{name:'اپراتور · احسان پهلوان‌زاده',exact:true}).click();
  await page.getByLabel('سِمت مافوق').selectOption('POS-PER-HR-007');
  await page.getByLabel('ثبت اضافه‌کاری عبدلی').uncheck();
  await page.getByRole('button',{name:'ذخیرهٔ تغییرات درخت',exact:true}).click();
  const tree=await page.locator('#last-payload').textContent();
  const saved=JSON.parse(tree);
  assert.equal(saved.action,'save-org-position');
  assert.equal(saved.positionId,'POS-PER-PAHLAVAN');
  assert.equal(saved.parentId,'POS-PER-HR-007');
  assert.equal(saved.grants.find(row=>row.registrarUserId==='usr-abdoli').canRegisterOvertime,false);
  await page.getByRole('tab',{name:'ثبت مرخصی برای تیم',exact:true}).click();
  await page.getByText('اگر ثبت‌کننده همان سرپرست باشد، درخواست مستقیم به مدیر می‌رود.').waitFor();
  await page.getByRole('button',{name:'ارسال درخواست مرخصی',exact:true}).click();
  const leave=JSON.parse(await page.locator('#last-payload').textContent());
  assert.equal(leave.action,'save-leave');
  assert.equal(leave.status,'pending_manager');
  await page.getByRole('tab',{name:'مسیر تأیید اضافه‌کاری',exact:true}).click();
  await page.getByRole('button',{name:'تأیید',exact:true}).click();
  assert.equal(JSON.parse(await page.locator('#last-payload').textContent()).action,'approve-work');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:output+'/org-chart-desktop.png',fullPage:true});
  assert.deepEqual(errors,[]);
  await page.close();
 }finally{await browser.close();}
});
