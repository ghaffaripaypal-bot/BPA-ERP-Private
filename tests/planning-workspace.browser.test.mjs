import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BPA_BROWSER_ORIGIN||'http://127.0.0.1:4185';
if(new URL(base).hostname!=='127.0.0.1')throw Error('Run only on the local browser fixture');
const out=process.env.BPA_BROWSER_ARTIFACT_ROOT||resolve('output/planning-workspace-preview');
await mkdir(out,{recursive:true});

const views=['dashboard','plan','plan:monthly','ppc','work-orders','progress','material-needs','purchase'];
const user={id:'usr-milad-zamani',displayName:'مالک آزمایشی',roleTitle:'مدیر تولید',accessResolved:true,
 permissions:views.map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1}))};
const executor={id:'SYN-EXECUTOR',displayName:'مجری آزمایشی',roleTitle:'سرپرست تولید',isActive:1};
const plans=[
 {id:'SYN-PLAN-A',planCode:'AP-TEST-A',planMonth:'آبان 1405',productId:'P1',productName:'فورسپس آزمایشی',targetCount:400,startDate:'2026-10-23',dueDate:'2026-11-21',status:'active',productionOrderCount:1},
 {id:'SYN-PLAN-B',planCode:'AP-TEST-B',planMonth:'آذر 1405',productId:'P2',productName:'هندل آزمایشی',targetCount:80,startDate:'2026-11-22',dueDate:'2026-12-21',status:'active',productionOrderCount:1},
];
const privateSource='internal-BOM-source · SHA256: '+'a'.repeat(64);
const orders=plans.map((plan,index)=>({id:'SYN-ORDER-'+index,orderCode:'DT-TEST-'+index,planId:plan.id,planCode:plan.planCode,
 productName:plan.productName,targetCount:50,status:'released',workDate:'1405/09/01',responsibleName:executor.displayName,bomRevisionId:'R'+index,bomRevisionNo:1,actualLastDate:'1405/08/20'}));
const shortageOrders=orders.map((order,index)=>({...order,planMonth:plans[index].planMonth,remainingTarget:40,lines:[
 {catalogItemId:'PART',itemName:'قطعه مشترک آزمایشی',itemCode:'PT-TEST',unit:'عدد',shortage:index?40:25,required:40,moduleOffset:0,
  lineIds:[index?'L1':'L0'],rawRequired:40,allocated:index?0:15,stock:90,purchaseEligible:true,purchaseUncoveredQuantity:index?40:25}
],issues:[]}));

const progressOnly={id:'SYN-PROGRESS-VIEW',displayName:'ناظر آزمایشی',roleTitle:'انباردار',accessResolved:true,
 permissions:[{viewId:'progress',canView:1}]};
const restrictedUser={id:'SYN-MATERIAL-VIEW',displayName:'انباردار آزمایشی',roleTitle:'انباردار',accessResolved:true,
 permissions:[{viewId:'material-needs',canView:1,canRecord:0}]};
for(const [width,restricted] of [[1440,false],[390,false],[390,'material-needs'],[390,'progress']])test(restricted
 ? 'existing '+restricted+' bookmark allows only the original read scope on mobile'
 : 'actual Home workspace scopes unchanged supply and opens all four views '+width,{timeout:90000},async()=>{
 const browser=await chromium.launch({headless:true});try{
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],requests=[],writes=[];
  page.setDefaultTimeout(12000);
  page.on('pageerror',cause=>errors.push(cause.message));
  await page.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin!==base)return route.abort('blockedbyclient');
   if(!url.pathname.startsWith('/api/'))return route.continue();
   requests.push(url.pathname+url.search);
   if(url.pathname==='/api/auth/activity')return route.fulfill({json:{ok:true}});
   if(request.method()!=='GET'){writes.push(request.method()+' '+url.pathname);return route.fulfill({status:405,json:{error:'read-only fixture'}});}
   if(url.pathname==='/api/production-plan-shortages'&&url.searchParams.has('previewPlanId')){
    return route.fulfill({json:{scenario:{planId:url.searchParams.get('previewPlanId'),bomRevisionId:url.searchParams.get('previewBomRevisionId'),
     targetCount:Number(url.searchParams.get('previewTargetCount')),complete:true,lines:[
      {catalogItemId:'PART',itemName:'قطعهٔ پیش‌نمایش آزمایشی',unit:'عدد',stock:90,required:20,shortage:7}
     ]}}});
   }
   if(url.pathname==='/api/production-kpis'){
    const month=url.searchParams.get('period')||'1405/08',productName=url.searchParams.get('product_name'),productId=url.searchParams.get('product_id')||'';
    const members=plans.filter(plan=>(!(productName||productId)||plan.productName===productName||plan.productId===productId)&&
      (month==='1405/08'?plan.id==='SYN-PLAN-A':plan.id==='SYN-PLAN-B'));
    const incomplete=productName===plans[1].productName;
    const unknown=incomplete&&!members.length;
    const rows=members.map(plan=>({id:plan.id,plan_code:plan.planCode,product_name:plan.productName,product_id:plan.productId,
      period:month,product_lineage:{consistent:true,child_orders:[]},target:plan.targetCount,produced:15,produced_in_period:15,scrap:0,today_produced:0}));
    return route.fulfill({json:{scope:{period:month,product_id:productId,include_overdue:false,...(productName?{product_name:productName}:{})},
      as_of_date:'1405/08/20',complete:!incomplete,cohort_complete:!incomplete,plan_count:rows.length,target:unknown?null:rows.reduce((sum,row)=>sum+row.target,0),
      produced:unknown?null:rows.length*15,produced_in_period:unknown?null:rows.length*15,overdue:{plan_count:0},
      plans:rows,product_options:[],issues:incomplete?[{plan_id:'SYN-UNKNOWN',reason:'unresolved_bom_product_id'}]:[],definitions:{}}});
   }
   const payload={
    '/api/auth/me':{user:restricted==='progress'?progressOnly:restricted?restrictedUser:user},'/api/notifications':{notifications:[]},'/api/admin/users':{users:[executor]},
    '/api/push':{enabled:false,publicKey:'',subscriptions:[]},'/api/appearance':{preferences:{theme:'light',backgroundKey:''}},
    '/api/production-plans':{plans},'/api/production-orders':{orders,executors:[executor]},
    '/api/catalog':{products:plans.map((plan,index)=>({id:plan.productId,code:'P'+index,name:plan.productName,isActive:1})),
      revisions:orders.map((order,index)=>({id:order.bomRevisionId,productId:plans[index].productId,revisionNo:1,bomName:'ساخت آزمایشی',sourceName:privateSource,notes:'شرح مصرف آزمایشی',status:'active'})),
      lines:[{id:'L0',bomRevisionId:'R0',itemName:'قطعه مشترک آزمایشی',itemCode:'PT-TEST',section:'آماده‌سازی آزمایشی',quantity:1,unit:'عدد'}]},
    '/api/warehouses':{warehouses:[],items:[],catalogItems:[],movements:[],accesses:[],permissions:{canManage:false,canMove:false}},
    '/api/workflow-records':{records:[],personnel:[],criteriaTemplates:[],nextCursor:null},
    '/api/cleanroom-material-requests':{requests:[],history:[],stock:[],nextCursor:null,historyNextCursor:null},
    '/api/injection-weekly-plans':{plans:[],nextCursor:null},'/api/material-needs':{lines:[{id:'L0',bomRevisionId:'R0',section:'آماده‌سازی آزمایشی'}],supplyOrders:restricted?shortageOrders.map(({planMonth,...order})=>order):shortageOrders,actorId:restricted?restrictedUser.id:user.id,
     completeStockScope:true,canCreatePurchase:true,supplyWarehouseCodes:['WH-CLEAN','WH-ASSEMBLY'],
     outsideSupplyStock:restricted?[]:[{catalogItemId:'PART',unit:'عدد',warehouses:[{code:'WH-LABEL',name:'انبار لیبل آزمایشی',quantity:51}]}]},
    '/api/production-plan-shortages':{plans:[],complete:true,today:'1405/08/20'},
    '/api/production-progress':{planTotals:[{planId:plans[0].id,completed:200},{planId:plans[1].id,completed:25}]},
    '/api/master-definitions':{definitions:[]},'/api/purchase-requests':{requests:[],history:[]},'/api/audit-logs':{events:[]}
   }[url.pathname];
   return route.fulfill({json:payload||{}});
  });
  await page.goto(base+'/tests/fixtures/planning-manual-refresh.html?view='+(restricted||'plan&plan='+plans[1].id));
  const shell=page.locator('.planning-workspace'),nav=shell.getByRole('navigation',{name:'بخش‌های برنامه‌ریزی'});
  const scope=shell.locator('.planning-workspace-header');
  await shell.getByRole('heading',{name:'برنامه‌ریزی تولید',exact:true}).waitFor();
  if(restricted==='progress'){
   await shell.getByText(/گزارش برنامه ماهانه برای این حساب فعال نیست/).waitFor();
   assert.equal(requests.some(path=>path.startsWith('/api/production-kpis')),false);
   assert.equal(await shell.locator('.production-kpi-scope').count(),0);
   assert.deepEqual(errors,[]);
   return;
  }
  if(restricted){
   await shell.getByRole('table',{name:'کسری قطعات ابلاغ‌شده'}).waitFor();
   assert.equal(await nav.getByRole('button').count(),1);
   assert.equal(await nav.getByRole('button',{name:'کسری مواد',exact:true}).getAttribute('aria-current'),'page');
   assert.equal(await shell.getByRole('button',{name:/ثبت درخواست خرید برای کسری/}).count(),0);
   assert.equal(await shell.getByText(/انبار لیبل آزمایشی/).count(),0);
   assert.equal(await shell.getByRole('button',{name:'لغو باقی‌مانده دستور',exact:true}).count(),0);
   assert.equal(await shell.getByRole('button',{name:'ویرایش اولویت تأمین',exact:true}).count(),0);
   await scope.getByLabel('محصول',{exact:true}).selectOption(plans[0].productName);
   await scope.getByLabel('ماه',{exact:true}).selectOption('1405/09');
   assert.equal(requests.filter(path=>/production-(plans|orders|progress|kpis)|production-plan-shortages/.test(path)).length,0);
   assert.deepEqual(writes,[]);
   assert.deepEqual(errors,[]);
   return;
  }
  await page.locator('[data-workbench-record="SYN-PLAN-B"]').waitFor();
  assert.equal(await page.locator('[data-workbench-record="SYN-PLAN-A"]').count(),0);
  await scope.getByLabel('محصول',{exact:true}).selectOption(plans[0].productName);
  await scope.getByLabel('ماه',{exact:true}).selectOption('1405/08');
  await shell.locator('td').filter({hasText:/۲۰۰|200/}).first().waitFor();
  assert.equal(await page.locator('[data-workbench-record="SYN-PLAN-B"]').count(),0);
  assert.equal(new URL(page.url()).searchParams.has('plan'),false);
  assert.equal(await nav.getByRole('button',{name:'برنامه',exact:true}).getAttribute('aria-current'),'page');
  const snapshots=async stage=>{
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,stage+' viewport width');
   assert.equal(await shell.getAttribute('dir'),'rtl');
   await page.screenshot({path:resolve(out,stage+'-'+width+'.png'),fullPage:true});
  };
  await snapshots('plan');
  const countSupply=()=>requests.filter(path=>path==='/api/material-needs').length;
  const prior=countSupply();
  await nav.getByRole('button',{name:'کسری مواد',exact:true}).click();
  const supplyTable=shell.getByRole('table',{name:'کسری قطعات ابلاغ‌شده'});
  await supplyTable.getByText('قطعه مشترک آزمایشی',{exact:true}).waitFor();
  assert.equal(countSupply(),prior+1);
  assert.match(await supplyTable.locator('td[data-label="کسری فیزیکی"]').innerText(),/۲۵/);
  const sectionFilter=shell.getByLabel('بخش مصرف قطعه',{exact:true});
  await sectionFilter.selectOption('آماده‌سازی آزمایشی');
  assert.match(await supplyTable.locator('td[data-label="کسری فیزیکی"]').innerText(),/۲۵/);
  await sectionFilter.selectOption('all');
  const supplyStock=supplyTable.locator('td[data-label="موجودی انبارها"]');
  assert.match(await supplyStock.innerText(),/۹۰/);
  // outside-supply warehouse breakdown is no longer in the stock cell; quantity is still asserted above
  assert.match(await shell.locator('.context-strip').innerText(),/موجودی مشترک همهٔ انبارهای فعال/);
  await supplyTable.getByText('جزئیات نیاز و علت',{exact:true}).click();
  const detail=shell.locator('.planning-material-dialog');
  await detail.getByText('DT-TEST-0',{exact:true}).first().waitFor();
  assert.equal(await detail.getByText('DT-TEST-1',{exact:true}).count(),0);
  await detail.getByRole('button',{name:'بستن جزئیات',exact:true}).click();
  await detail.waitFor({state:'detached'});
  const purchase=supplyTable.getByRole('checkbox',{name:'انتخاب قطعه مشترک آزمایشی'});
  await purchase.check();
  assert.equal(await shell.getByRole('button',{name:/ثبت درخواست خرید برای کسری/}).isEnabled(),true);
  await scope.getByLabel('محصول',{exact:true}).selectOption('');
  await scope.getByLabel('ماه',{exact:true}).selectOption('');
  assert.equal(await purchase.isChecked(),false,'selection must not be copied onto a different set of orders');
  assert.match(await supplyTable.locator('td[data-label="کسری فیزیکی"]').innerText(),/۶۵/);
  assert.equal(countSupply(),prior+1,'UI filters do not request stock reallocation');
  await page.goBack();await page.goBack();
  await page.waitForFunction(expected=>document.querySelector('.planning-controls [aria-label="محصول"]')?.value===expected,plans[0].productName);
  await snapshots('shortage');
  await nav.getByRole('button',{name:'ابلاغ',exact:true}).click();
  await shell.getByRole('heading',{name:'ابلاغ برنامهٔ تولید',exact:true}).waitFor();
  const form=shell.locator('.production-order-form');
  await form.waitFor();
  assert.equal(await form.locator('option[value="SYN-PLAN-B"]').count(),0);
  assert.equal(await shell.getByRole('table',{name:'کسری قطعات ابلاغ‌شده'}).count(),0);
  assert.equal(countSupply(),prior+1,'issuance should not duplicate the issued-order projection');
  await form.locator('select').first().selectOption(plans[0].id);
  await form.locator('[name=bomRevisionId]').selectOption('R0');
  await form.locator('#production-order-target-count').fill('20');
  await form.getByRole('region',{name:'کسری قطعات برنامه ماهانه',exact:true}).waitFor();
  const draftScenario=form.getByRole('table',{name:'موجودی و کسری قطعات این ابلاغ'});
  await draftScenario.getByText('قطعهٔ پیش‌نمایش آزمایشی',{exact:true}).waitFor();
  assert.ok(requests.some(path=>path.includes('previewTargetCount=20')));
  const composition=form.locator('details[data-selected-bom-preview]');
  const summary=composition.locator('summary');
  await summary.getByText('ترکیب مصرفی این ابلاغ',{exact:true}).waitFor();
  assert.equal(await composition.evaluate(node=>node.open),false);
  assert.equal(await form.getByRole('table',{name:'اقلام ترکیب مصرفی'}).count(),0);
  assert.equal(await shell.getByText(privateSource,{exact:false}).count(),0);
  await snapshots('issuance');
  await summary.focus();
  await summary.press('Enter');
  const contents=composition.getByRole('table',{name:'اقلام ترکیب مصرفی'});
  await contents.getByText('PT-TEST',{exact:true}).waitFor();
  assert.equal(await draftScenario.isVisible(),true);
  await snapshots('issuance-bom-expanded');
  await summary.click();
  assert.equal(await composition.evaluate(node=>node.open),false);
  const issued=shell.locator('[data-workbench-record="SYN-ORDER-0"]');
  await issued.getByText(/اقلام مصرفی.+نسخه/).click();
  await issued.getByText(/قطعه مشترک آزمایشی/).waitFor();
  assert.equal(await shell.getByText(privateSource,{exact:false}).count(),0);
  const progressButton=nav.getByRole('button',{name:'پیشرفت',exact:true});
  await progressButton.click();
  await page.getByRole('button',{name:'ماندن در فرم',exact:true}).click();
  await form.locator('#production-order-target-count').waitFor();
  assert.match(await form.locator('#production-order-target-count').inputValue(),/20|۲۰/);
  await progressButton.click();
  await page.getByRole('button',{name:'خروج بدون ذخیره',exact:true}).click();
  const progress=shell.getByRole('table',{name:'دستورهای باز',exact:true});
  await progress.locator('td[data-label=محصول]').getByText(plans[0].productName,{exact:true}).waitFor();
  assert.equal(await progress.locator('td[data-label=محصول]').getByText(plans[1].productName,{exact:true}).count(),0);
  assert.equal((new URL(page.url())).searchParams.get('planningMonth'),'1405/08');
  await snapshots('progress');
  const report=shell.locator('.production-kpi-scope');
  await shell.locator('.planning-progress-report > summary').click();
  const reportScope=report.locator('[data-scope]');
  const expectReport=async (period,product)=>{
   await reportScope.waitFor();
   await page.waitForFunction(({period,product})=>{
    const state=document.querySelector('.production-kpi-scope [data-scope]')?.getAttribute('data-scope');
    return state&&JSON.parse(state).period===period&&JSON.parse(state).product_name===product;
   },{period,product});
   assert.ok(requests.some(value=>{
    const url=new URL(value,base);
    return url.pathname==='/api/production-kpis'&&url.searchParams.get('period')===period&&url.searchParams.get('product_name')===product;
   }));
  };
  await expectReport('1405/08',plans[0].productName);
  assert.equal(await report.locator('.scope-controls').count(),0);
  await report.getByText(plans[0].productName,{exact:true}).first().waitFor();
  await scope.getByLabel('محصول',{exact:true}).selectOption(plans[1].productName);
  await expectReport('1405/08',plans[1].productName);
  assert.match(await report.locator('.scope-warning').innerText(),/جمع گزارش نامشخص است/);
  assert.deepEqual(await report.locator('.scope-kpis strong').allTextContents(),['نامشخص','نامشخص','نامشخص','نامشخص']);
  await scope.getByLabel('ماه',{exact:true}).selectOption('1405/09');
  await expectReport('1405/09',plans[1].productName);
  assert.match(await report.locator('.scope-warning').innerText(),/زیرجمع برنامه‌های با عضویت مشخص/);
  assert.match(await report.locator('.scope-warning').innerText(),/SYN-UNKNOWN/);
  assert.equal(await report.locator('.scope-table tbody tr').count(),1);
  assert.equal(await report.getByText(plans[0].productName,{exact:true}).count(),0);
  assert.ok(!(new URL(page.url())).searchParams.has('product_name'));
  await snapshots('progress-report');
  await page.goto(base+'/tests/fixtures/planning-manual-refresh.html?view=progress&period=1405%2F08&product_id=P1');
  await page.getByText('گزارش تحلیلی برنامه و تولید · فیلتر پیوند گزارش',{exact:true}).waitFor();
  await page.locator('.production-kpi-scope .scope-controls').waitFor();
  assert.ok(requests.some(value=>value.includes('period=1405%2F08')&&value.includes('product_id=P1')));
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
