import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.BPA_BROWSER_ORIGIN||'http://127.0.0.1:4185';
if(new URL(origin).hostname!=='127.0.0.1')throw Error('Run only on the local browser fixture');
const output=process.env.BPA_BROWSER_ARTIFACT_ROOT||resolve('output/injection-planning-suggestion');
const week='1405/09/07';
const product='محصول آزمایشی';
const endpoint='/api/injection-weekly-plans';
const documentId='SYN-INJECTION-DRAFT';
const tabName='پیشنهاد هفتگی تزریق';
const part={
  sourceOrderId:'SYN-ORDER-1',sourceCatalogItemId:'SYN-PART-1',orderCode:'SYN-DT-1',partName:'در کانولا آزمایشی',
  machineCode:'120-1',moldCode:'SYN-TM-1',moldName:'قالب آزمایشی',startDate:week,endDate:week,targetCount:240,
  estimatedMinutes:30,setupMinutes:15,materialKg:2.4,materialName:'مادهٔ آزمایشی',colorName:'',expectedBomRevisionId:'SYN-R1',
  expectedShortage:240,requiredCount:410,coveredByPlans:50,cycleSeconds:30,cavities:4,evidenceDate:'1405/09/03',
  options:[{machineCode:'120-1',moldCode:'SYN-TM-1'},{machineCode:'120-2',moldCode:'SYN-TM-1'}],
  coverage:[{warehouseCode:'WH-CLEAN',kind:'raw',quantity:60},{warehouseCode:'WH-ASSEMBLY',kind:'module',quantity:50},
    {warehouseCode:'',kind:'ready',quantity:10}],
};
const second={...part,sourceOrderId:'SYN-ORDER-2',sourceCatalogItemId:'SYN-PART-2',partName:'محافظ آزمایشی',
  orderCode:'SYN-DT-2',machineCode:'60',moldCode:'SYN-TM-2',options:[{machineCode:'60',moldCode:'SYN-TM-2'}]};
const held={orderCode:'SYN-DT-3',partName:'شفت آزمایشی',quantity:100,reason:'زمان سیکل تأیید نشده است.',
  reasonCode:'missing_cycle',coverage:[],requiredCount:100,coveredByPlans:0};

async function setup(width,allowed=true) {
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage({viewport:{width,height:1000}});
    page.setDefaultTimeout(10000);
    const requests=[],writes=[],errors=[];
    let saved=false;
    const permission=(viewId,canRecord=0)=>({viewId,canView:1,canRecord});
    const user={id:'SYN-PLANNER',displayName:'برنامه‌ریز آزمایشی',roleTitle:'برنامه‌ریز',accessResolved:true,
      permissions:[permission('dashboard'),permission('material-needs'),permission('injection-plan',1),
        ...(allowed?[permission('injection-plan:shortage')]:[])]};
    page.on('pageerror',error=>errors.push(error.message));
    await page.clock.setFixedTime(new Date('2026-11-27T06:30:00Z'));
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin)return route.abort('blockedbyclient');
      if(!url.pathname.startsWith('/api/'))return route.continue();
      if(url.pathname==='/api/auth/activity')return route.fulfill({json:{ok:true}});
      if(url.pathname===endpoint&&request.method()==='POST'){
        const key=request.headers()['idempotency-key'];
        writes.push({key,data:request.postDataJSON()});
        if(saved)return route.fulfill({status:409,json:{error:'ارسال تکراری'}});
        saved=true;
        return route.fulfill({status:201,headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'},
          json:{ok:true,documentId,status:'draft',plans:[]}});
      }
      if(request.method()!=='GET'){
        writes.push({url:url.pathname});
        return route.fulfill({status:405,json:{error:'read-only fixture'}});
      }
      if(url.pathname===endpoint&&url.searchParams.has('suggestion')){
        requests.push(url.searchParams);
        return route.fulfill({json:{weekStart:week,weekEnd:'1405/09/13',revision:saved?'SYN-REV-2':'SYN-REV-1',
          days:[{date:week,availableMinutes:540},{date:'1405/09/08',availableMinutes:540}],
          rows:saved?[second]:[part,second],held:[held]}});
      }
      const bodies={
        '/api/auth/me':{user},'/api/production-plans':{plans:[]},'/api/production-orders':{orders:[],executors:[]},
        '/api/appearance':{preferences:{theme:'light',backgroundKey:''}},'/api/notifications':{notifications:[]},
        '/api/warehouses':{items:[],warehouses:[],catalogItems:[],movements:[],accesses:[],permissions:{}},
        '/api/workflow-records':{records:[],personnel:[],criteriaTemplates:[],nextCursor:null},
        '/api/material-needs':{lines:[],supplyOrders:[],actorId:user.id,completeStockScope:true,canCreatePurchase:false},
        '/api/payroll':{payroll:[],months:[]},'/api/push':{enabled:false,subscriptions:[]},
        [endpoint]:{plans:[],nextCursor:null},
      };
      return route.fulfill({json:bodies[url.pathname]||{}});
    });
    const query=new URLSearchParams({view:'material-needs',planningMonth:'1405/09',planningProduct:product,
      ...(!allowed?{planning:'suggestion'}:{})});
    await page.goto(origin+'/tests/fixtures/injection-planning-suggestion.html?'+query);
    await page.getByRole('navigation',{name:'بخش‌های برنامه‌ریزی'}).waitFor();
    return {browser,page,requests,writes,errors};
  } catch(error) {
    await browser.close();
    throw error;
  }
}

for(const width of [390,1440])test('real planning workspace previews and saves one edited device draft at '+width,{timeout:90000},async()=>{
  const {browser,page,requests,writes,errors}=await setup(width);
  try {
    await page.getByRole('button',{name:tabName,exact:true}).click();
    const view=page.getByRole('region',{name:tabName});
    await view.getByText(part.partName,{exact:true}).waitFor();
    assert.equal(requests.length,1);
    assert.equal(requests[0].get('suggestion'),week);
    assert.equal(requests[0].get('planningMonth'),'1405/09');
    assert.equal(requests[0].get('planningProduct'),product);
    assert.equal(writes.length,0,'preview must be read-only');
    await view.getByText(held.reason,{exact:true}).waitFor();
    await view.getByText(/۵۴۰ دقیقه/).first().waitFor();
    const previewRow=view.getByRole('article').filter({has:page.getByRole('heading',{name:part.partName,exact:true})});
    await previewRow.getByText('پوشش انبارها و مبنای محاسبه',{exact:true}).click();
    await previewRow.getByText(/کلین‌روم.*۶۰/).waitFor();
    await previewRow.getByText(/مونتاژ.*۵۰/).waitFor();
    await previewRow.getByText(/پوشش تجمیعی کارخانه.*۱۰/).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await mkdir(output,{recursive:true});
    await page.screenshot({path:resolve(output,'suggestion-'+width+'.png'),fullPage:true});
    await view.getByRole('button',{name:'بازبینی پیش‌نویس‌ها',exact:true}).click();
    const first=view.getByRole('group',{name:part.partName});
    await first.getByRole('spinbutton',{name:'تعداد'}).fill('180');
    await first.getByRole('combobox',{name:'دستگاه و قالب'}).selectOption({label:'120-2 · SYN-TM-1'});
    await first.getByRole('combobox',{name:'روز تزریق'}).selectOption('1405/09/08');
    await page.screenshot({path:resolve(output,'suggestion-edit-'+width+'.png'),fullPage:true});
    await view.getByRole('button',{name:'ذخیرهٔ پیش‌نویس دستگاه 120-2',exact:true}).click();
    await view.getByRole('link',{name:/بازکردن پیش‌نویس/}).waitFor();
    assert.equal(await view.getByRole('link',{name:/بازکردن پیش‌نویس/}).getAttribute('href'),
      '/?view=injection-plan&injection=schedule&task='+documentId);
    await view.getByText(second.partName,{exact:true}).waitFor();
    assert.equal(await view.getByText(part.partName,{exact:true}).count(),0);
    assert.ok(requests.length>=2);
    assert.equal(writes.length,1);
    assert.match(writes[0].key,/^[0-9a-f-]{36}$/);
    assert.equal(writes[0].data.action,'create-batch');
    assert.equal(writes[0].data.saveDraft,true);
    assert.equal(writes[0].data.machineCode,'120-2');
    assert.deepEqual(writes[0].data.suggestion,{weekStart:week,revision:'SYN-REV-1',month:'1405/09',product});
    assert.deepEqual(writes[0].data.lines,[{sourceOrderId:part.sourceOrderId,sourceCatalogItemId:part.sourceCatalogItemId,
      expectedBomRevisionId:part.expectedBomRevisionId,expectedShortage:part.expectedShortage,startDate:'1405/09/08',
      endDate:'1405/09/08',moldCode:part.moldCode,targetCount:180,materialName:part.materialName,colorName:part.colorName}]);
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
  }
});

test('material-needs reader cannot open the suggestion bookmark or request its data',{timeout:90000},async()=>{
  const {browser,page,requests,writes}=await setup(390,false);
  try {
    assert.equal(await page.getByRole('button',{name:tabName,exact:true}).count(),0);
    assert.equal(await page.getByRole('region',{name:tabName}).count(),0);
    assert.deepEqual(requests,[]);
    assert.deepEqual(writes,[]);
  } finally {
    await browser.close();
  }
});
