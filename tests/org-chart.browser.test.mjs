import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:63337';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local preview only');
const output=fileURLToPath(new URL('../output/org-chart-048/',import.meta.url));
await mkdir(output,{recursive:true});

test('owner reviews and confirms the display chart; the operational editor remains accessible on phone and desktop',async()=>{
 const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
 try{for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:900}});
  const chart={sourceHash:'test',revision:'reviewed',positions:[
    {id:11,parentId:0,title:'معاونت تولید',holders:['حساب نمونه'],vacancy:null},
    {id:108,parentId:11,title:'برنامه‌ریزی',holders:['همکار یک','همکار دو'],vacancy:null},
    {id:118,parentId:11,title:'کنترل کیفیت',holders:[],vacancy:'explicit'}]};
  const actions=[];
  await page.route('**/api/payroll?scope=org-chart',route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{canPublishChart:true,permissions:{canEdit:true},positions:[],people:[{id:'P1',fullName:'نفر اول'},{id:'P2',fullName:'نفر دوم'}],accounts:[],unassigned:[]}});
   const body=route.request().postDataJSON();actions.push(body.action);
   if(body.action==='edit-published-chart-slot'){
     assert.deepEqual(body,{action:'edit-published-chart-slot',slotId:118,title:'کیفیت آزمایشی',parentId:11,holderKeys:['person:P2'],expectedRevision:chart.revision});
     return route.fulfill({json:{chart:{...chart,revision:'edited',positions:chart.positions.map(p=>p.id===118?{...p,title:body.title}:p)}}});
   }
   if(body.action==='publish-approved-chart')assert.equal(body.expectedRevision,chart.revision);
   return route.fulfill({json:{chart}});
  });
  await page.goto(base+'/tests/fixtures/org-chart-workspace.html');
  await page.addStyleTag({url:base+'/app/theme-tokens.css?direct'});
  await page.addStyleTag({url:base+'/app/globals.css?direct'});
  await page.getByRole('button',{name:'پیش‌نمایش چارت ۲۴ جایگاه'}).click();
  await page.getByText('همکار یک، همکار دو').waitFor();
  await page.getByRole('button',{name:'انصراف',exact:true}).click();
  assert.deepEqual(actions,['preview-approved-chart']);
  await page.getByRole('button',{name:'پیش‌نمایش چارت ۲۴ جایگاه'}).click();
  await page.getByRole('button',{name:'تأیید و ثبت چارت'}).click();
  await page.getByRole('heading',{name:'چارت سازمانی مصوب',exact:true}).waitFor();
  await page.getByText('بلاتصدی',{exact:true}).waitFor();
  const rowEdit=page.getByRole('button',{name:'ویرایش کنترل کیفیت',exact:true});
  await rowEdit.click();
  assert.equal(await page.getByRole('heading',{name:'ویرایش جایگاه «کنترل کیفیت»'}).evaluate(el=>el===document.activeElement),true);
  const editHeading=page.getByRole('heading',{name:'ویرایش جایگاه «کنترل کیفیت»'});
  assert.equal(await editHeading.evaluate(el=>getComputedStyle(el).fontWeight),'400');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:output+'/published-position-edit-'+width+'.png'});
  const candidate=page.getByRole('combobox',{name:'انتخاب متصدی'});
  const add=page.getByRole('button',{name:'افزودن متصدی',exact:true});
  await candidate.focus();
  await candidate.press('ArrowDown');
  await candidate.press('ArrowDown');
  assert.equal(await candidate.inputValue(),'person:P2');
  assert.equal(await page.getByRole('button',{name:/برداشتن نفر/}).count(),0);
  await add.click();
  await page.getByRole('button',{name:'برداشتن نفر دوم'}).waitFor();
  assert.equal(await add.isDisabled(),true);
  await candidate.selectOption('person:P1');
  await page.getByLabel('عنوان سمت').fill('تغییر آزمایشی');
  await page.getByRole('button',{name:'انصراف',exact:true}).click();
  assert.equal(await rowEdit.evaluate(el=>el===document.activeElement),true);
  assert.ok(!actions.includes('edit-published-chart-slot'));
  await page.getByRole('button',{name:'ویرایش چارت سازمانی',exact:true}).click();
  await page.getByLabel('انتخاب جایگاه').selectOption('118');
  assert.equal(await candidate.inputValue(),'');
  assert.equal(await page.getByRole('button',{name:/برداشتن نفر/}).count(),0);
  await candidate.selectOption('person:P2');
  await add.click();
  await candidate.selectOption('person:P1');
  await page.getByLabel('عنوان سمت').fill('کیفیت آزمایشی');
  const save=page.getByRole('button',{name:'ثبت تغییرات جایگاه'});
  assert.equal(await save.isDisabled(),true);
  await page.getByRole('status').filter({hasText:'انتخاب متصدی را پاک کنید'}).waitFor();
  await page.getByLabel('عنوان سمت').press('Enter');
  await editHeading.waitFor();
  assert.ok(!actions.includes('edit-published-chart-slot'));
  await candidate.selectOption('');
  await save.click();
  await page.getByLabel('درخت چارت مصوب').getByText('کیفیت آزمایشی',{exact:true}).waitFor();
  await page.getByRole('status').filter({hasText:'ثبت شد'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.ok(actions.includes('edit-published-chart-slot'));
  assert.equal(await page.getByRole('heading',{name:'درخت سِمت‌ها'}).count(),0);
  await page.getByRole('button',{name:'سِمت‌های عملیاتی و اختیار ثبت'}).click();
  await page.getByRole('heading',{name:'درخت سِمت‌ها'}).waitFor();await page.close();
 }}finally{await browser.close();}
});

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
  await page.getByText('درخواست‌های جدید برای تصمیم نهایی مدیریت ارسال می‌شوند.').waitFor();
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

test('both charts list all named subordinates by their actual position and reporting level',async()=>{
 const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
 try{
  for(const [width,canEdit] of [[390,false],[1440,true]]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const slots=[
    {id:1,parentId:0,title:'مدیر نمونه',names:['مدیر یک']},
    {id:2,parentId:1,title:'تدارکات',names:['همکار یک','همکار دو']},
    {id:3,parentId:1,title:'انبار',names:[]},
    {id:4,parentId:3,title:'کمک‌انباردار',names:['همکار سه']},
   ];
   const chart={sourceHash:'fixture',revision:'fixture',positions:slots.map(s=>({...s,holders:s.names,vacancy:s.names.length?null:'explicit'}))};
   const positions=slots.map(s=>({...s,id:String(s.id),parentId:s.parentId?String(s.parentId):'',holders:s.names.map((n,i)=>({id:s.id+'-'+i,personnelNo:s.id+'-'+i,fullName:'عملیاتی '+n,grants:[]})),isFinalApprover:0}));
   const writes=[];
   await page.route('**/api/payroll?scope=org-chart',route=>{
    if(route.request().method()!=='GET')writes.push(route.request().method());
    return route.fulfill({json:{publishedChart:chart,permissions:{canEdit},positions,people:positions.flatMap(s=>s.holders),accounts:[],unassigned:[]}});
   });
   await page.goto(base+'/tests/fixtures/org-chart-workspace.html');
   await page.addStyleTag({url:base+'/app/theme-tokens.css?direct'});
   await page.addStyleTag({url:base+'/app/globals.css?direct'});
   const tree=page.getByLabel('درخت چارت مصوب');
   const publication=tree.getByRole('button',{name:'زیرمجموعهٔ مدیر نمونه',exact:true});
   await publication.click({timeout:3000});
   const reports=tree.getByRole('region',{name:'زیرمجموعهٔ مدیر نمونه',exact:true});
   const direct=reports.getByRole('list',{name:'زیرمجموعهٔ مستقیم',exact:true});
   assert.match(await direct.innerText(),/همکار یک، همکار دو/);
   assert.match(await direct.innerText(),/انبار\s*بدون متصدی/);
   assert.doesNotMatch(await direct.innerText(),/همکار سه|عملیاتی/);
   assert.match(await reports.getByRole('list',{name:'زیرمجموعهٔ غیرمستقیم',exact:true}).innerText(),/همکار سه/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await reports.scrollIntoViewIfNeeded();
   await page.screenshot({path:output+'/named-subordinates-'+width+'.png'});
   await tree.getByRole('button',{name:'زیرمجموعهٔ کمک‌انباردار',exact:true}).click();
   await tree.getByText('این سمت زیرمجموعه‌ای ندارد.',{exact:true}).waitFor();
   assert.equal(await publication.getAttribute('aria-expanded'),'false');
   await page.getByRole('button',{name:'سِمت‌های عملیاتی و اختیار ثبت'}).click();
   const operational=page.getByRole('tree',{name:'چارت سازمانی'});
   await operational.getByRole('button',{name:/مدیر نمونه/}).click();
   const details=page.locator('aside').getByRole('region',{name:'زیرمجموعهٔ مدیر نمونه',exact:true});
   const listing=await details.getByRole('list',{name:'زیرمجموعهٔ مستقیم',exact:true}).innerText();
   assert.match(listing,/عملیاتی همکار یک، عملیاتی همکار دو/);
   assert.doesNotMatch(listing,/عملیاتی همکار سه/);
   assert.match(await details.getByRole('list',{name:'زیرمجموعهٔ غیرمستقیم',exact:true}).innerText(),/عملیاتی همکار سه/);
   assert.deepEqual(writes,[]);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();
  }
 }finally{await browser.close();}
});
