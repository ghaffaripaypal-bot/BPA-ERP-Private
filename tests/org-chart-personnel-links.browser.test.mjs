import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');

test('owner explicitly connects or corrects a personnel file in both charts, while chart editors do not fetch personal links',async t=>{
  const fixture=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom','react-dom/client']});
  t.after(()=>fixture.close());
  const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
  t.after(()=>browser.close());

  for(const width of [390,1440]){
    const page=await browser.newPage({viewport:{width,height:900}});
    const accounts=[
      {id:'self',name:'مالک آزمایشی',personnelId:null},{id:'other',name:'هم‌نام',personnelId:'taken'},
      {id:'unlinked',name:'هم‌نام',personnelId:null},{id:'manager',name:'مدیر کارخانه',personnelId:'protected'},
    ];
    const people=[
      ['outside','فرد بدون سمت','12'],['second','همکار دیگر','13'],['stale','همکار دیگر','14'],
      ['taken','فرد متصل','15'],['protected','مدیر کارخانه','16'],['archived','پرونده قدیمی','17'],
    ];
    let owner=true, reads=0, conflict=false;
    const writes=[];
    await page.route('**/api/payroll?scope=org-chart',route=>{
      assert.equal(route.request().method(),'GET');
      return route.fulfill({json:{permissions:{canEdit:true},canPublishChart:owner,
        publishedChart:width===390?{revision:'read',sourceHash:'fixture',positions:[]}:null,
        accounts:[],positions:[],people:[],unassigned:[]}});
    });
    await page.route('**/api/org-chart/personnel-links',route=>{
      if(route.request().method()==='GET'){
        reads++;
        return route.fulfill({json:{accounts,people:people.map(([id,fullName,personnelNo])=>({id,fullName,personnelNo,
          isActive:id!=='archived',accountId:accounts.find(account=>account.personnelId===id)?.id||null})),
          reserved:{accountId:'manager',personnelId:'protected'}}});
      }
      assert.equal(route.request().method(),'PUT');
      const mutation=route.request().postDataJSON();writes.push(mutation);
      if(conflict){
        accounts[0].personnelId='stale';
        return route.fulfill({status:409,json:{error:'اتصال هم‌زمان اصلاح شد.'}});
      }
      accounts.find(account=>account.id===mutation.accountId).personnelId=mutation.personnelId;
      return route.fulfill({json:{ok:true}});
    });
    await page.goto(fixture.url+'/tests/fixtures/org-chart-workspace.html');
    await page.addStyleTag({url:fixture.url+'/app/theme-tokens.css?direct'});
    await page.addStyleTag({url:fixture.url+'/app/globals.css?direct'});
    const summary=page.getByText('اتصال حساب به پروندهٔ پرسنلی',{exact:true});
    await summary.waitFor();assert.equal(reads,0);
    await summary.click();
    const accountField=page.getByLabel('حساب کاربری',{exact:true});
    const personField=page.getByLabel('پروندهٔ پرسنلی',{exact:true});
    await accountField.selectOption('self');
    assert.equal(await personField.getAttribute('data-searchable-select'),'true');
    assert.equal(await accountField.getAttribute('data-searchable-select'),'true');
    assert.equal(await personField.inputValue(),'');
    const attach=page.getByRole('button',{name:'ثبت اتصال',exact:true});
    assert.equal(await attach.isDisabled(),true);
    assert.deepEqual(await personField.locator('option').evaluateAll(options=>options.map(option=>option.value)),['','outside','second','stale']);
    await personField.selectOption('outside');
    if(process.env.BPA_CHART_LINK_SCREENSHOTS){
      await page.locator('.personnel-link-panel').screenshot({path:join(process.env.BPA_CHART_LINK_SCREENSHOTS,'chart-personnel-link-'+width+'.png')});
    }
    await attach.click();
    await page.getByText('اتصال فعلی · فرد بدون سمت · 12',{exact:true}).waitFor();
    assert.deepEqual(writes[0],{accountId:'self',personnelId:'outside',expectedPersonnelId:null});
    await personField.selectOption('second');
    conflict=true;
    await page.getByRole('button',{name:'ثبت تغییر اتصال',exact:true}).click();
    await page.getByText('اتصال فعلی · همکار دیگر · 14',{exact:true}).waitFor();
    await page.getByRole('alert').getByText('اتصال هم‌زمان اصلاح شد.').waitFor();
    assert.equal(await personField.inputValue(),'');
    conflict=false;
    await personField.selectOption('second');
    await page.getByRole('button',{name:'ثبت تغییر اتصال',exact:true}).click();
    await page.getByText('اتصال فعلی · همکار دیگر · 13',{exact:true}).waitFor();
    assert.deepEqual(writes.at(-1),{accountId:'self',personnelId:'second',expectedPersonnelId:'stale'});
    await accountField.selectOption('manager');
    assert.equal(await personField.count(),0);
    assert.equal(await page.getByRole('button',{name:'ثبت تغییر اتصال',exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    accounts.find(account=>account.id==='manager').personnelId=null;
    await summary.click();
    await summary.click();
    await accountField.selectOption('manager');
    assert.deepEqual(await personField.locator('option').evaluateAll(options=>options.map(option=>option.value)),['','protected']);
    assert.equal(await personField.inputValue(),'');
    await personField.selectOption('protected');
    await attach.click();
    await page.getByText('اتصال فعلی · مدیر کارخانه · 16 (اتصال ثابت مدیر کارخانه)',{exact:true}).waitFor();
    assert.deepEqual(writes.at(-1),{accountId:'manager',personnelId:'protected',expectedPersonnelId:null});
    const previousReads=reads;
    owner=false;
    await page.reload();
    await (width===390?page.getByRole('heading',{name:'چارت سازمانی مصوب'}):page.getByRole('heading',{name:'درخت سِمت‌ها'})).waitFor();
    assert.equal(await summary.count(),0);
    assert.equal(reads,previousReads);
    await page.close();
  }
});
