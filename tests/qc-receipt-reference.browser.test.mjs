import assert from 'node:assert/strict';
import test from 'node:test';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';

const {chromium} = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
const invoiceLabel = 'شماره فاکتور/قبض';
const invoiceNumber = '0007-QC';

for (const width of [1440, 390]) {
  test(`QC receipt reference stays optional and reappears in history at ${width}px`, async t => {
    const server = await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']});
    t.after(() => server.close());
    const browser = await chromium.launch({headless:true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport:{width,height:900}});
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const fixture = `${server.url}/tests/fixtures/qc-revision.html`;
    await page.goto(fixture);

    const form = page.locator('.qc-entity-workspace form.warehouse-form');
    const invoice = form.getByRole('textbox',{name:invoiceLabel,exact:true});
    for (const section of ['اقلام ورودی','قطعات وارداتی','قطعات تزریقی','حین تولید','محصول نهایی']) {
      await page.getByRole('button',{name:section,exact:true}).click();
      await page.getByRole('heading',{name:section,exact:true}).waitFor();
      await form.waitFor();
      assert.equal(await invoice.count(),1,section);
      assert.equal(await invoice.getAttribute('required'),null,section);
      assert.equal(await invoice.inputValue(),'',section);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true,section);
    }

    await form.getByLabel('محصول',{exact:true}).selectOption('P1');
    await form.getByRole('checkbox',{name:'انتخاب از همه پرسنل'}).check();
    await form.getByRole('combobox',{name:'اپراتور',exact:true}).selectOption('O');
    await form.getByLabel('تعداد کل تولید',{exact:true}).fill('20');
    await form.getByLabel('تعداد کل نمونه',{exact:true}).fill('2');
    await form.getByLabel('ساعت بازرسی 1',{exact:true}).selectOption('08');
    await form.getByLabel('دقیقه بازرسی 1',{exact:true}).selectOption('30');
    await form.getByLabel('پارامتر final1 نوبت 1',{exact:true}).selectOption('pass');
    await form.getByLabel('تعداد نمونه سالم',{exact:true}).fill('2');
    await form.getByLabel('Lot محصول',{exact:true}).fill('TEST-LOT');
    await invoice.fill(invoiceNumber);
    await form.getByRole('button',{name:'ثبت بازرسی',exact:true}).click();
    await page.getByText('بازرسی و نتایج هر نوبت ذخیره شد.',{exact:true}).waitFor();
    const captured = JSON.parse(await page.locator('#captured').textContent());
    assert.deepEqual([captured.action,captured.stage,captured.invoiceNo,captured.lotNumber],['inspect-entity','final',invoiceNumber,'TEST-LOT']);
    assert.equal(await invoice.inputValue(),'');

    await page.goto(`${fixture}?reader=1`);
    await page.getByRole('heading',{name:'مشاهدهٔ فرم و پارامترها'}).waitFor();
    assert.equal(await page.getByRole('textbox',{name:invoiceLabel,exact:true}).count(),0);
    const saved = page.locator('details').filter({hasText:'QC-TEST'});
    await saved.locator('summary').click();
    await saved.getByText(invoiceNumber,{exact:true}).waitFor();
    const old = page.locator('details').filter({hasText:'QC-OLD'});
    await old.locator('summary').click();
    assert.match(await old.textContent(),/OLD-LOT/u);
    assert.equal(await old.getByText(invoiceNumber,{exact:true}).count(),0);

    await page.goto(`${fixture}?trace=1`);
    await page.getByRole('button',{name:'مشاهده و اصلاح',exact:true}).click();
    const traceInvoice=page.getByRole('textbox',{name:invoiceLabel,exact:true});
    await traceInvoice.waitFor();
    assert.equal(await traceInvoice.inputValue(),'0001-TRACE');
    await traceInvoice.fill('0002-TRACE');
    await page.getByRole('button',{name:'ثبت اصلاحیه ردیابی',exact:true}).click();
    await page.getByText('فرم ردیابی ذخیره شد.',{exact:true}).waitFor();
    const revision=JSON.parse(await page.locator('#captured').textContent());
    assert.deepEqual([revision.rootId,revision.expectedRevision,revision.invoiceNo],['TR1',1,'0002-TRACE']);
    assert.equal(await traceInvoice.inputValue(),'0002-TRACE');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);

    await page.goto(`${fixture}?trace=1&reader=1`);
    await page.getByRole('button',{name:'مشاهده',exact:true}).click();
    await traceInvoice.waitFor();
    assert.equal(await traceInvoice.inputValue(),'0001-TRACE');
    assert.equal(await traceInvoice.isEditable(),false);

    await page.goto(`${server.url}/tests/fixtures/warehouse-qc-readiness.html?mode=qc&receiptReference`);
    await page.getByLabel('بچ منتظر کنترل',{exact:true}).selectOption('Q1');
    const releaseForm=page.locator('form.qc-form');
    const releaseInvoice=releaseForm.getByRole('textbox',{name:invoiceLabel,exact:true});
    await releaseInvoice.fill('0003-RELEASE');
    assert.equal(await releaseInvoice.getAttribute('required'),null);
    await releaseForm.getByLabel('ساعت بازرسی 1',{exact:true}).selectOption('08');
    await releaseForm.getByLabel('دقیقه بازرسی 1',{exact:true}).selectOption('30');
    await releaseForm.getByLabel(/تعداد نمونه/).fill('2');
    await releaseForm.getByRole('button',{name:'ثبت نهایی کنترل کیفیت',exact:true}).click();
    await page.getByText('نتیجه QC ثبت و وضعیت بچ به‌روزرسانی شد.',{exact:true}).waitFor();
    const releasePayload=JSON.parse(await page.locator('body').getAttribute('data-post'));
    assert.deepEqual([releasePayload.action,releasePayload.sourceReleaseId,releasePayload.invoiceNo],['inspect-release','Q1','0003-RELEASE']);
    const releaseHistory=page.getByRole('row').filter({hasText:'QC-RELEASE-1'});
    await releaseHistory.getByText('مشاهده',{exact:true}).click();
    await releaseHistory.getByText('0003-RELEASE',{exact:true}).waitFor();
    assert.match(await releaseHistory.textContent(),/TEST-LOT/u);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    assert.deepEqual(errors,[]);
  });
}
