import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
const baseGroup = 'تعاریف پایه';
const payrollGroup = 'حقوق و دستمزد';
const shift = {id:'S',code:'S',name:'شیفت نمونه',startTime:'07:00',endTime:'17:00',breakMinutes:30,isActive:1};

test('base definitions keep their routes, permissions and actual desktop/mobile menu context', {timeout:120000}, async t => {
  let origin = process.env.BPA_BROWSER_ORIGIN;
  if (origin && new URL(origin).hostname !== '127.0.0.1') throw Error('Local fixture only');
  if (!origin) {
    const server = await createServer({configFile:fileURLToPath(new URL('./fixtures/chat-discussion-vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0}});
    await server.listen();
    origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    t.after(() => server.close());
  }
  const browser = await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(() => browser.close());
  for (const width of [1440,390]) {
    const page = await browser.newPage({viewport:{width,height:900}});
    const extra = ['payroll','leave','org-chart','shift-definitions','admin','admin:system-owner'];
    let grants = extra;
    let accountId='TEST-NAV';
    const payrollRequests = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const permissions = ['dashboard','profile',...grants].map(viewId => ({viewId,canView:1,canEdit:Number(viewId==='bom')}));
      const user = {id:accountId,displayName:accountId==='TEST-NAV'?'نمونه':'مالک آزمون',roleTitle:'نقش آزمون',permissions,accessResolved:true};
      if (url.pathname === '/api/auth/me' || url.pathname === '/api/profile') return route.fulfill({json:{user}});
      if (url.pathname === '/api/payroll') {
        const scope = url.searchParams.get('scope');
        payrollRequests.push(scope);
        if (scope === 'shifts') return route.fulfill({json:{shifts:[shift],shiftPermissions:{canRecord:false,canEdit:false,canDelete:false}}});
        if (scope === 'org-chart') return route.fulfill({json:{positions:[],people:[],unassigned:[],permissions:{canEdit:false}}});
      }
      return route.fulfill({json:{groups:[],items:[],metrics:[],notifications:[],definitions:[],records:[],warehouses:[],users:[],preferences:{},devices:[]}});
    });
    const open = view => page.goto(origin+'/tests/fixtures/planning-manual-refresh.html?view='+view);
    const menu = page.getByRole('navigation',{name:'منوی اصلی سامانه'});
    const drawer = page.getByRole('button',{name:'باز و بسته کردن منوی اصلی'});
    const showMenu = async () => { if (width===390 && await drawer.getAttribute('aria-expanded')==='false') await drawer.click(); };
    const item = (group,id) => menu.locator('.nav-group').filter({has:page.getByRole('button',{name:group})}).locator('a[href="/?view='+id+'"]');
    await open('dashboard');
    await page.locator('.role-home-directory > summary').click();
    const directory = page.locator('.audit-route-groups');
    const definitions = directory.locator('details').filter({has:page.locator('summary').filter({hasText:baseGroup})});
    await definitions.locator('summary').click();
    await definitions.getByRole('button',{name:/چارت سازمانی/}).waitFor();
    await definitions.getByRole('button',{name:/تعریف شیفت/}).click();
    await page.getByRole('heading',{name:'تعریف شیفت‌ها',exact:true}).waitFor();
    await page.getByText(shift.name,{exact:true}).waitFor({state:'attached'});
    assert.equal(await page.getByRole('button',{name:'ذخیره شیفت'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'ویرایش',exact:true}).count(),0);
    await showMenu();
    await item(baseGroup,'org-chart').click();
    await page.getByRole('heading',{name:'چارت سازمانی و سِمت‌ها'}).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'),'org-chart');
    await showMenu();
    await menu.getByRole('button',{name:payrollGroup}).click();
    assert.equal(await item(payrollGroup,'shift-definitions').count(),0);
    assert.equal(await item(payrollGroup,'org-chart').count(),0);
    await item(payrollGroup,'payroll').waitFor();
    await item(payrollGroup,'leave').waitFor();
    grants=['shift-definitions'];
    await open('shift-definitions');
    await page.getByRole('heading',{name:'تعریف شیفت‌ها',exact:true}).waitFor();
    await page.locator('.page-context').getByRole('button',{name:baseGroup}).click();
    assert.equal(new URL(page.url()).searchParams.get('view'),'shift-definitions');
    await showMenu();
    await item(baseGroup,'shift-definitions').waitFor();
    assert.equal(await item(baseGroup,'org-chart').count(),0);
    await menu.getByRole('button',{name:payrollGroup}).click();
    await item(payrollGroup,'payroll-requests').waitFor();
    assert.equal(await item(payrollGroup,'payroll').count(),0);
    assert.equal(await item(payrollGroup,'leave').count(),0);
    grants=[];
    const priorShiftReads=payrollRequests.filter(x=>x==='shifts').length;
    await open('shift-definitions');
    await page.getByText('این بخش برای نقش شما مجاز نیست؛ به نمای کلی هدایت شدید.').waitFor();
    assert.equal(payrollRequests.filter(x=>x==='shifts').length,priorShiftReads);
    assert.equal(payrollRequests.includes(null),false,'definitions must never request general payroll data');
    grants=['bom'];
    await open('profile');await page.getByRole('heading',{name:'پروفایل نمونه',exact:true}).waitFor();await showMenu();
    const settings=menu.getByRole('button',{name:'تنظیمات',exact:true});
    if(await settings.getAttribute('aria-expanded')!=='true')await settings.click();
    assert.equal(await item('تنظیمات','bom').count(),0);
    accountId='usr-milad-zamani';
    await open('profile');await page.getByRole('heading',{name:'پروفایل مالک آزمون',exact:true}).waitFor();await showMenu();
    if(await settings.getAttribute('aria-expanded')!=='true')await settings.click();
    const shortcut=item('تنظیمات','bom');
    await shortcut.waitFor();
    assert.match(await shortcut.innerText(),/ویرایش BOM محصولات/);
    await shortcut.click();
    assert.equal(new URL(page.url()).searchParams.get('view'),'bom');
    await page.close();
  }
});
