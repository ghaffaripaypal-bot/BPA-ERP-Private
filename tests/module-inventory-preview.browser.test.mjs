import '../scripts/browser-test-runtime.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const firstModule = 'ربات پوشر';
const secondModule = 'ربات سوزن';
const routes = [firstModule, secondModule].map(label => ({label,rateIdentity:'route-'+label,title:label,group:'main',parts:[]}));
const issues = ['کسری قطعهٔ اول', 'کسری قطعهٔ دوم'];
const blockedIssue = 'شناسنامهٔ قطعهٔ دیگری در مسیر دوم معتبر نیست.';
const digits = value => String(value).replace(/[۰-۹]/g, digit => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit));

test('ModuleForm updates the inventory under the selected module and shows every shortage', {timeout:80000}, async t => {
  const {chromium} = await import(process.env.BPA_PLAYWRIGHT_MODULE);
  const server = await createServer({
    root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,appType:'spa',logLevel:'error',
    css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,entries:['tests/fixtures/assembly-module-form.html'],include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
    server:{host:'127.0.0.1',port:0,hmr:false,watch:null},
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({headless:true});
  t.after(() => browser.close());
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;

  for (const width of [1440,390]) await t.test(`inventory preview at ${width}px`, async sub => {
    const page = await browser.newPage({viewport:{width,height:900}});
    sub.after(() => page.close());
    const previews = [], writes = [];
    let unblockStale;
    const staleGate = new Promise(resolve => {unblockStale=resolve;});
    await page.route('**/api/**', async route => {
      const request=route.request(), url=new URL(request.url());
      if (url.pathname==='/api/payroll') return route.fulfill({json:{personnel:[{id:'P',fullName:'اپراتور آزمون',department:'مونتاژ',jobTitle:'اپراتور مونتاژ',isActive:1}],shifts:[{id:'S',name:'شیفت',code:'1',startTime:'07:00',endTime:'17:00',isActive:1}]}});
      if (url.searchParams.has('optionsFor')) return route.fulfill({json:{active:true,routes}});
      if (url.pathname==='/api/module-records' && request.method()==='POST') {
        const payload=request.postDataJSON();
        if (payload.action==='preview-inventory') {
          previews.push(payload);
          if (payload.totalCount===9) await staleGate;
          const names=payload.moduleName===firstModule?['قطعهٔ اول','قطعهٔ دوم']:['قطعهٔ مسیر دوم'];
          const inputs=names.map((name,index) => ({name,unit:'عدد',requiredQty:payload.totalCount*(index+2), availableQty:4,shortage:Math.max(0,payload.totalCount*(index+2)-4),reusable:false}));
          const notices=inputs.flatMap((item,index)=>item.shortage?[issues[index]]:[]);
          const preview={inputs,issues:notices,output:payload.moduleName,outputQty:payload.healthyCount,destination:'انبار مونتاژ',operationalRecipeRevisionId:'CURRENT-RECIPE'};
          if (payload.moduleName===secondModule) return route.fulfill({status:422,json:{error:blockedIssue,issues:[blockedIssue],preview:{...preview,operationalRecipeRevisionId:'BLOCKED-RECIPE'}}});
          return route.fulfill({json:{ready:!notices.length,preview}}).catch(error=>{if(payload.totalCount!==9)throw error;});
        }
        writes.push(payload);
        return route.fulfill({status:422,json:{error:'ثبت انجام نشد',issues:[...issues,'واحد قطعهٔ سوم نامعتبر است.']}});
      }
      return route.fulfill({json:{records:[],definitions:[],items:[],products:[],warehouses:[],events:[],policy:{}}});
    });

    await page.goto(`${base}/tests/fixtures/assembly-module-form.html?actor=azizi`);
    const form=page.locator('.module-form');
    await form.getByLabel('محصول',{exact:true}).selectOption('استپلر 60P');
    const modulePicker=form.locator('select[name="moduleName"]');
    await modulePicker.selectOption(firstModule);
    const panel=form.getByRole('region',{name:'پیش‌نمایش اثر ثبت'});
    const total=form.locator('#module-total-count');
    await panel.getByRole('cell',{name:'قطعهٔ اول عدد'}).waitFor({timeout:4500});
    assert.equal(await panel.evaluate(region=>Boolean(region.previousElementSibling?.querySelector('select[name="moduleName"]'))),true);
    assert.match(digits(await panel.innerText()),/مبنای محاسبه: 1 عدد/);
    assert.equal(digits(await total.inputValue()),'0');
    assert.equal(previews[0].totalCount,1);
    assert.equal(previews[0].healthyCount,1);

    await total.fill('5');
    await panel.getByText('کسری قطعهٔ اول',{exact:true}).waitFor();
    await panel.getByText('کسری قطعهٔ دوم',{exact:true}).waitFor();
    assert.match(digits(await panel.innerText()),/مبنای محاسبه: 5 عدد/);
    assert.deepEqual((await panel.locator('tbody tr td:last-child').allTextContents()).map(digits),['6','11']);
    assert.equal(writes.length,0);

    await form.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();
    await page.locator('[data-personnel-id="P"]').click();
    const refreshed=page.waitForResponse(response=>response.url().endsWith('/api/module-records')&&response.request().method()==='POST'&&response.request().postDataJSON().healthyCount===5&&response.request().postDataJSON().action==='preview-inventory');
    await form.locator('#module-healthy-count').fill('5');
    await refreshed;
    await panel.getByRole('row').filter({hasText:'قطعهٔ دوم'}).waitFor();
    await form.getByRole('button',{name:'ثبت نهایی فرم',exact:true}).click();
    const result=form.getByRole('alert').filter({hasText:'واحد قطعهٔ سوم نامعتبر است.'});
    await result.waitFor();
    assert.deepEqual(await result.locator('li').allTextContents(),[...issues,'واحد قطعهٔ سوم نامعتبر است.']);
    assert.equal(writes.length,1);
    assert.equal(writes[0].operationalRecipeRevisionId,'CURRENT-RECIPE');

    const staleRequest=page.waitForRequest(request=>request.url().endsWith('/api/module-records')&&request.method()==='POST'&&request.postDataJSON().totalCount===9);
    await total.fill('9');
    await staleRequest;
    try {
      await modulePicker.selectOption(secondModule);
      await panel.getByRole('row').filter({hasText:'قطعهٔ مسیر دوم'}).waitFor();
      await panel.getByText(blockedIssue,{exact:true}).waitFor();
    } finally {unblockStale();}
    assert.equal(await panel.getByRole('row').filter({hasText:'قطعهٔ اول'}).count(),0);

    await form.getByLabel('نوع سوزن').selectOption('fire');
    const blocked=page.waitForResponse(response=>response.url().endsWith('/api/module-records')&&response.request().method()==='POST'&&response.request().postDataJSON().healthyCount===2&&response.request().postDataJSON().action==='preview-inventory');
    await total.fill('2');
    await form.locator('#module-healthy-count').fill('2');
    assert.equal((await blocked).status(),422);
    await panel.getByRole('row').filter({hasText:'قطعهٔ مسیر دوم'}).waitFor();
    await form.getByRole('button',{name:'ثبت نهایی فرم',exact:true}).click();
    await result.waitFor();
    assert.equal(writes.length,2);
    assert.equal(writes[1].operationalRecipeRevisionId,undefined);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  });
});
