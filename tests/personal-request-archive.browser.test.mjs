import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';

test('employees open their personal archive under payroll without access to salary or team data on phone and desktop', {timeout: 120000}, async t => {
  const fixture = await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom','react-dom/client','xlsx-js-style','qrcode']});
  t.after(() => fixture.close());
  const {chromium} = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL || 'chrome',headless:true});
  t.after(() => browser.close());

  const base = {id:'sample',kind:'leave',leaveType:'hourly',fromDate:'1405/9/3',toDate:'1405/9/3',
    startTime:'09:00',endTime:'10:00',status:'rejected',reviewedAt:'2026-12-03 08:15:00',rejectionReason:'نمونهٔ دلیل رد'};
  for (const width of [390,1440]) {
    const page = await browser.newPage({viewport:{width,height:900}});
    let reads = 0;
    const user = {id:'LOCAL-ARCHIVE',displayName:'کارمند نمونه',roleTitle:'کارمند تولید',permissions:[{viewId:'dashboard',canView:1}],accessResolved:true};
    const salaryReads = [];
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/auth/me' || url.pathname === '/api/profile') return route.fulfill({json:{user}});
      if (url.pathname === '/api/payroll' && url.searchParams.get('scope') !== 'my-chart-titles') salaryReads.push(url.search);
      return route.fulfill({json:{groups:[],items:[],metrics:[],notifications:[],definitions:[],records:[],warehouses:[],users:[],preferences:{},devices:[]}});
    });
    await page.route('**/api/profile/requests*', route => {
      reads++;
      const earlier = new URL(route.request().url()).searchParams.has('cursor');
      return route.fulfill({json:{linked:true, nextCursor:earlier?null:'cursor',
        rows:earlier?[{...base,id:'old',kind:'overtime',status:'registered',reviewedAt:null}]:
          [base,{...base,id:'approved',kind:'overtime',status:'registered',startTime:'16:00',endTime:'17:30'}]}});
    });
    await page.goto(fixture.url+'/tests/fixtures/planning-manual-refresh.html?view=profile');
    await page.getByRole('heading',{name:'پروفایل کارمند نمونه'}).waitFor();
    assert.equal(await page.locator('.content').getByText(/آرشیو (مرخصی|درخواست)/).count(),0);
    assert.equal(reads,0);
    const menu = page.getByRole('navigation',{name:'منوی اصلی سامانه'});
    const drawer = page.getByRole('button',{name:'باز و بسته کردن منوی اصلی'});
    if (width===390 && await drawer.getAttribute('aria-expanded')==='false') await drawer.click();
    await menu.getByRole('button',{name:'حقوق و دستمزد',exact:true}).click();
    assert.equal(await menu.locator('a[href="/?view=payroll"], a[href="/?view=leave"]').count(),0);
    await menu.getByRole('link',{name:/آرشیو مرخصی و اضافه‌کاری من/}).click();
    const archive = page.getByRole('region',{name:'آرشیو مرخصی و اضافه‌کاری من'});
    await archive.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'),'payroll-requests');
    await archive.getByText('نمونهٔ دلیل رد',{exact:false}).waitFor();
    await archive.getByText('۱۴۰۵/۰۹/۰۳',{exact:true}).first().waitFor();
    await archive.getByText('تأیید نهایی',{exact:false}).waitFor();
    if (process.env.BPA_BROWSER_ARTIFACT_ROOT) {
      await mkdir(process.env.BPA_BROWSER_ARTIFACT_ROOT,{recursive:true});
      await archive.screenshot({path:join(process.env.BPA_BROWSER_ARTIFACT_ROOT,'personal-request-archive-'+width+'.png')});
    }
    assert.ok(await archive.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await archive.getByRole('button',{name:'صفحهٔ بعد'}).click();
    await archive.getByText('ثبت قطعی',{exact:true}).waitFor();
    assert.equal(await archive.getByText('نمونهٔ دلیل رد',{exact:false}).count(),0);
    await archive.getByRole('button',{name:'صفحهٔ قبل'}).click();
    await archive.getByText('نمونهٔ دلیل رد',{exact:false}).waitFor();
    assert.equal(reads,3);
    assert.deepEqual(salaryReads,[]);
    await page.close();
  }
});
