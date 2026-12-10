import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import test from 'node:test';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const qcViews=['قطعات تزریقی','قطعات وارداتی','حین تولید','محصول نهایی',
  'شناسایی ردیابی محصول','تعیین تکلیف بچ','تعریف و تأیید قالب‌ها'];
const permission=(viewId)=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1});
const inspector={
  id:'QC-NAV-FIXTURE',displayName:'کارشناس QC آزمایشی',roleTitle:'مسئول QC',
  accessResolved:true,permissions:['dashboard','qc-inspections'].map(permission),
};
const auditor={
  ...inspector,id:'QC-AUDIT-FIXTURE',displayName:'ممیز آزمایشی',roleTitle:'ممیز جامع سامانه',
  permissions:['dashboard','qc-inspections','admin','admin:system-owner'].map(permission),
};

test('standalone incoming QC is absent from the real menus and old links at both viewport widths',{timeout:90000},async t=>{
  const server=await startPushFixtureServer({
    dependencyEntries:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','xlsx-js-style','qrcode'],
  });
  t.after(()=>server.close());
  const browser=await chromium.launch({headless:true});
  t.after(()=>browser.close());
  const fixture=server.url+'/tests/fixtures/qc-incoming-navigation.html';
  const previewDir=process.env.BPA_QC_NAV_PREVIEW_DIR;
  if(previewDir)await mkdir(previewDir,{recursive:true});

  async function open(width,user,query){
    const page=await browser.newPage({viewport:{width,height:900}});
    page.setDefaultTimeout(15000);
    const historyReads=[];
    const errors=new Set();
    page.on('pageerror',error=>errors.add(error.message));
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==server.url)return route.abort();
      if(!url.pathname.startsWith('/api/'))return route.continue();
      if(url.pathname==='/api/qc-inspections'){
        if(url.searchParams.get('history')==='1'){
          historyReads.push(url.searchParams.get('stage'));
          return route.fulfill({json:{inspections:[]}});
        }
        return route.fulfill({json:{
          templates:[],releases:[],inspections:[],moduleSources:[],personnel:[],
          permissions:{canInspect:true,canManage:user===auditor},
          lookups:{catalog:[],stock:[],products:[],modules:[],parts:[],definitions:[]},
        }});
      }
      const responses={
        '/api/auth/me':{user},
        '/api/appearance':{preferences:{theme:'light',backgroundKey:''}},
        '/api/push':{enabled:false,subscriptions:[]},
        '/api/notifications':{notifications:[]},
      };
      return route.fulfill({json:responses[url.pathname]||{}});
    });
    await page.goto(fixture+query);
    await page.locator('.app-shell').waitFor();
    return {page,historyReads,errors};
  }

  for(const width of [1440,390]){
    const {page,historyReads,errors}=await open(width,inspector,'?view=qc-inspections&qc=incoming');
    try{
      if(width===390){
        await page.getByRole('button',{name:'باز و بسته کردن منوی اصلی'}).click();
        await page.waitForFunction(()=>{
          const drawer=document.querySelector('.sidebar.open');
          if(!drawer)return false;
          const style=getComputedStyle(drawer);
          return style.visibility==='visible'&&style.opacity==='1'&&new DOMMatrixReadOnly(style.transform).m41===0;
        });
      }
      const menu=page.getByRole('navigation',{name:'منوی اصلی سامانه'});
      const group=menu.locator('.nav-group.active-group');
      await group.getByRole('link',{name:'حین تولید',exact:true}).waitFor();
      assert.equal(await menu.getByRole('link',{name:'اقلام ورودی',exact:true}).count(),0);
      assert.equal(await menu.locator('a[href*="qc=incoming"]').count(),0);
      for(const name of qcViews)assert.equal(await group.getByRole('link',{name,exact:true}).count(),1,name);
      await page.getByRole('heading',{name:'حین تولید',exact:true}).waitFor();
      assert.equal(await group.getByRole('link',{name:'حین تولید',exact:true}).getAttribute('aria-current'),'page');
      assert.notEqual(await menu.evaluate(element=>getComputedStyle(element.closest('.sidebar')).backgroundColor),'rgba(0, 0, 0, 0)');
      if(previewDir)await page.screenshot({path:`${previewDir}/qc-menu-${width}.png`,animations:'disabled'});

      await group.getByRole('link',{name:'قطعات وارداتی',exact:true}).click();
      await page.getByRole('heading',{name:'قطعات وارداتی',exact:true}).waitFor();
      const invoice=page.getByRole('textbox',{name:'شماره فاکتور/قبض',exact:true});
      await invoice.waitFor();
      assert.equal(await invoice.getAttribute('required'),null);
      if(previewDir){
        await invoice.scrollIntoViewIfNeeded();
        if(width===390)await invoice.evaluate(element=>{
          const bottomNav=document.querySelector('.mobile-nav').getBoundingClientRect();
          const overlap=element.getBoundingClientRect().bottom-(bottomNav.top-16);
          if(overlap>0)window.scrollBy({top:overlap,behavior:'instant'});
        });
        await page.screenshot({path:`${previewDir}/qc-imported-${width}.png`,animations:'disabled'});
      }
      await page.goBack();
      await page.getByRole('heading',{name:'حین تولید',exact:true}).waitFor();
      assert.ok(historyReads.includes('in_process'));
      assert.ok(historyReads.includes('imported'));
      assert.ok(!historyReads.includes('incoming'));
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual([...errors],[]);
    }finally{
      await page.close();
    }
  }

  const {page,errors}=await open(1440,auditor,'?view=dashboard');
  try{
    await page.getByText('فهرست کامل مسیرهای ممیزی',{exact:true}).click();
    const routes=page.getByRole('region',{name:'همهٔ فرم‌ها و مسیرهای قابل بررسی'});
    await routes.getByRole('button',{name:'تعیین تکلیف بچ',exact:true}).waitFor();
    assert.equal(await routes.getByRole('button',{name:'اقلام ورودی',exact:true}).count(),0);
    for(const name of qcViews)assert.equal(await routes.getByRole('button',{name,exact:true}).count(),1,name);
    assert.deepEqual([...errors],[]);
  }finally{
    await page.close();
  }
});
