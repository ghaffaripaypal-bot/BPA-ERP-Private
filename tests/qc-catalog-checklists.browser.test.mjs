import assert from 'node:assert/strict';
import test from 'node:test';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import {makeQcCatalogChecklistFixture} from './helpers/qc-catalog-checklist-fixture.mjs';

const {chromium} = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
const fixturePage = '/tests/fixtures/qc-incoming-navigation.html?view=qc-inspections&qc=';
const activateLabel = 'فعال‌سازی قالب‌های تطبیق کاتالوگ';
const invoiceLabel = 'شماره فاکتور/قبض';
const form = page => page.locator('.qc-entity-workspace form.warehouse-form');
const picker = page => form(page).getByRole('combobox',{name:'قطعه',exact:true});
const criteria = page => form(page).locator('.qc-criteria-table tbody tr');

async function choosePart(page, code, id) {
  await picker(page).click();
  const pickerDialog = page.getByRole('dialog',{name:'قطعه',exact:true});
  await pickerDialog.getByPlaceholder('جست‌وجوی عنوان، کد یا گروه…').fill(code);
  await pickerDialog.getByRole('option',{name:new RegExp('^'+code+' - ')}).click();
  await pickerDialog.waitFor({state:'hidden'});
  const changes = page.getByRole('button',{name:'تغییر انتخاب بدون ذخیره',exact:true});
  if (await changes.isVisible()) await changes.click();
  assert.equal(await picker(page).inputValue(),id,code);
  await criteria(page).first().waitFor();
}

async function submitInspection(page, {stage, invoice, code, catalogItemId, status}) {
  await choosePart(page,code,catalogItemId);
  const fields = form(page);
  assert.equal(await criteria(page).count(),1);
  assert.match(await criteria(page).innerText(),/نتیجه بازرسی/u);
  if (stage==='imported') {
    await fields.getByRole('combobox',{name:'تأمین‌کننده',exact:true}).selectOption({label:'تأمین‌کننده آزمایشی'});
  } else {
    await fields.getByRole('combobox',{name:'اپراتور',exact:true}).selectOption('QC-CATALOG-OP');
    await fields.locator('[name=sourceMachine]').selectOption('QC-MACHINE');
    await fields.locator('[name=sourceMold]').selectOption('QC-MOLD');
    await fields.locator('[name=sourceMaterial]').selectOption('QC-MATERIAL');
  }
  await fields.getByLabel(stage==='imported'?'تعداد کل ورودی':'تعداد کل تولید',{exact:true}).fill('30');
  await fields.getByLabel('تعداد کل نمونه',{exact:true}).fill('2');
  await fields.getByLabel('تعداد نمونه سالم',{exact:true}).fill(status==='pass'?'2':'1');
  await fields.getByLabel('تعداد نمونه مردود',{exact:true}).fill(status==='pass'?'0':'1');
  await fields.getByLabel('ساعت بازرسی 1',{exact:true}).selectOption('09');
  await fields.getByLabel('دقیقه بازرسی 1',{exact:true}).selectOption('15');
  await criteria(page).locator('select').selectOption(status);
  await fields.getByLabel(invoiceLabel,{exact:true}).fill(invoice);

  const pending = page.waitForResponse(response=>response.url().endsWith('/api/qc-inspections') &&
    response.request().method()==='POST' && response.request().postDataJSON().action==='inspect-entity');
  await fields.getByRole('button',{name:'ثبت بازرسی',exact:true}).click();
  const response = await pending;
  const body = await response.json();
  assert.equal(response.status(),201,body.error);
  const matches = body.inspections.filter(row=>row.invoiceNo===invoice);
  assert.equal(matches.length,1);
  const [inspection] = matches;
  assert.equal(response.request().postDataJSON().stage,stage);
  assert.deepEqual([inspection.stage,inspection.templateId,inspection.results.length,inspection.results[0].status],
    [stage==='imported'?'incoming':stage,'QCT-CARD7-'+code,1,status]);
  await page.getByText('بازرسی و نتایج هر نوبت ذخیره شد.',{exact:true}).waitFor();
  await verifyHistory(page,inspection.invoiceNo,inspection.inspectionNo,status);

  const original = response.request();
  const retried = await page.evaluate(async ({payload,key})=>{
    const retry = await fetch('/api/qc-inspections',{method:'POST',
      headers:{'Content-Type':'application/json','Idempotency-Key':key},body:payload});
    const result = await retry.json();
    return {status:retry.status,replayed:result.replayed,
      inspections:result.inspections?.map(({id,invoiceNo})=>({id,invoiceNo})),error:result.error};
  }, {payload:original.postData(),key:original.headers()['idempotency-key']});
  assert.equal(retried.status,200,retried.error);
  assert.equal(retried.replayed,true);
  assert.deepEqual(retried.inspections.filter(row=>row.invoiceNo===invoice),[{id:inspection.id,invoiceNo:invoice}]);
  return inspection;
}

async function verifyHistory(page, invoice, inspectionNo, status) {
  const saved = page.locator('.qc-entity-workspace details').filter({hasText:inspectionNo});
  await saved.locator('summary').click();
  await saved.getByText(invoice,{exact:true}).waitFor();
  assert.equal(await saved.locator('tbody tr').count(),1);
  const storedResult = saved.locator('tbody td').getByText(status,{exact:true});
  await storedResult.scrollIntoViewIfNeeded();
  await storedResult.waitFor();
}

async function checkFormWidth(page) {
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
}

for (const width of [1440,390]) {
  test(`owner activates catalog QC, inspector records and reader reopens real inspections at ${width}px`,async t=>{
    const fixture = await makeQcCatalogChecklistFixture();
    let server, browser;
    t.after(async()=>{
      try { await browser?.close(); }
      finally {
        try { await server?.close(); }
        finally { fixture.close(); }
      }
    });
    server = await startPushFixtureServer({stableRun:true,
      dependencyEntries:['react','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','xlsx-js-style','qrcode']});
    browser = await chromium.launch({headless:true});
    let requests = Promise.resolve();
    const errors = [];
    async function open(role,section) {
      const page = await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(15000);
      page.on('pageerror',error=>{
        if (error.message==='WebSocket closed without opened.' && error.stack?.includes('/@vite/client')) return;
        errors.push(error.message);
      });
      await page.route('**/*',async routed=>{
        const request = routed.request();
        const url = new URL(request.url());
        if (url.origin!==server.url) return routed.abort();
        if (!url.pathname.startsWith('/api/')) return routed.continue();
        const work = requests.then(async()=>{
          const actor = fixture.setUser(role);
          if (url.pathname==='/api/qc-inspections') {
            const method = request.method();
            const handler = method==='POST'?fixture.POST:fixture.GET;
            const result = await handler(new Request(url,{method,headers:request.headers(),
              ...(method==='POST'?{body:request.postData()}:{} )}));
            return routed.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:await result.text()});
          }
          if (url.pathname==='/api/auth/me') {
            return routed.fulfill({json:{user:actor}});
          }
          const data = {'/api/appearance':{preferences:{theme:'light',backgroundKey:''}},
            '/api/notifications':{notifications:[]}};
          return routed.fulfill({json:data[url.pathname]||{}});
        });
        requests = work.catch(error=>{errors.push(error.message);});
        return work;
      });
      await page.goto(server.url+fixturePage+section);
      await page.locator('.app-shell').waitFor();
      return page;
    }

    const owner = await open('owner','definitions');
    const activate = owner.getByRole('button',{name:activateLabel,exact:true});
    await activate.click();
    const dialog = owner.getByRole('dialog',{name:activateLabel,exact:true});
    const installPending = owner.waitForResponse(response=>response.url().endsWith('/api/qc-inspections') &&
      response.request().method()==='POST' && response.request().postDataJSON().action==='install-catalog-checklists');
    await dialog.getByRole('button',{name:'تأیید و فعال‌سازی',exact:true}).click();
    const installed = await installPending;
    const installedBody = await installed.json();
    assert.equal(installed.status(),201,installedBody.error);
    assert.equal(installedBody.entityId,'qc-catalog-card7');
    await owner.getByText('قالب‌های تطبیق کاتالوگ فعال شدند.',{exact:true}).waitFor();
    assert.equal(await activate.count(),0);
    await owner.close();

    const cases = [
      {stage:'imported',code:'EC012',status:'pass'},
      {stage:'injection',code:'EJ003',status:'fail'},
    ];
    for (const entry of cases) {
      const page = await open('inspector',entry.stage);
      if (entry.stage==='imported') {
        const old = page.locator('.qc-entity-workspace details').filter({hasText:'QC-OLD-ET004'});
        await old.locator('summary').click();
        await old.getByText('0009-OLD',{exact:true}).waitFor();
        assert.match(await old.locator('summary').innerText(),/OLD-LOT/u);
        assert.equal(await old.locator('tbody tr').count(),1);
        const code = 'ET004';
        await choosePart(page,code,fixture.catalogId(code));
        const merged = await criteria(page).allTextContents();
        assert.equal(merged.length,6);
        for (const text of ['مطابق نمونه شاهد','صاف‌بودن شفت','17.60 cm ±0.2','1.64mm± 0.1','2.95 mm ± 0.2','مونتاژ تیغ روی شفت'])
          assert.ok(merged.some(row=>row.includes(text)),text);
        assert.equal(await picker(page).locator('option[value^="source:"]').filter({hasText:'ET004'}).count(),0);
        await page.close();
      } else {
        for (const [code,count,criterion] of [
          ['ET011',4,'خالی‌بودن جای حفره‌های پین'],['ET027',5,'حرکت روان مغزی درون شیر'],
          ['ES010',4,'مونتاژ صحیح با پوشر و اسلایدر'],['ES016',5,'نحوه صحیح جاگذاری قطعات'],
        ]) {
          await choosePart(page,code,fixture.catalogId(code));
          assert.equal(await criteria(page).count(),count,code);
          assert.match((await criteria(page).allTextContents()).join('\n'),new RegExp(criterion));
        }
        assert.equal(await picker(page).locator('option').filter({hasText:/ES060|f78d1827/u}).count(),0);
        await page.close();
      }
      const inspector = await open('inspector',entry.stage);
      const invoice = `000-${entry.code}-${width}`;
      const record = await submitInspection(inspector,{...entry,invoice,catalogItemId:fixture.catalogId(entry.code)});
      await checkFormWidth(inspector);
      await inspector.close();
      const reader = await open('reader',entry.stage);
      await reader.getByRole('heading',{name:'مشاهدهٔ فرم و پارامترها'}).waitFor();
      assert.equal(await reader.getByRole('button',{name:'ثبت بازرسی',exact:true}).count(),0);
      await verifyHistory(reader,invoice,record.inspectionNo,entry.status);
      await checkFormWidth(reader);
      await reader.close();
    }
    assert.deepEqual(errors,[]);
  });
}
