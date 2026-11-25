import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const script = `
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { FormDraftProvider } from '/app/components/FormDraft';
import { UserAdminView } from '/app/components/workspaces/UserAdminView';
const access=new URL(location.href).searchParams.get('access');
const roles = ['admin','admin:roles','admin:users'].map(viewId => ({viewId,canView:1,canEdit:1}));
roles.push({viewId:'org-chart',canView:access === 'denied' ? 0 : 1,canEdit:access === 'edit' ? 1 : 0});
const current = {id:'owner-fixture',displayName:'مالک آزمایشی',roleTitle:'ممیز جامع سامانه',username:'fixture',isActive:1,permissions:roles};
const accounts = [current,
  {id:'purchaser-fixture',displayName:'همکار چندسمتی',roleTitle:'کارمند اداری',username:'purchaser',isActive:1},
  {id:'unassigned-fixture',displayName:'همکار بدون سمت',roleTitle:'کارمند اداری',username:'unassigned',isActive:0}];
createRoot(document.querySelector('#root')).render(createElement(FormDraftProvider,{userId:current.id},
 createElement(UserAdminView,{currentUser:current,users:accounts,onChanged(){},onSessionChanged(){},
   onOpenOrgChart(){history.pushState({},'', '/?view=org-chart');}
 })));
`;

test('Roles shows chart assignments independently and preserves the existing chart authority', { timeout: 90000 }, async t => {
  const playwrightModule = process.env.BPA_PLAYWRIGHT_MODULE || pathToFileURL(process.env.USERPROFILE +
    '/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href;
  const { chromium } = await import(playwrightModule);
  const vite = await createServer({ root, configFile: false, logLevel: 'error',
    plugins: [{ name: 'roles-chart-fixture', resolveId(id) { if (id === '/roles-chart-fixture.js') return id; },
      load(id) { if (id === '/roles-chart-fixture.js') return script; } }],
    optimizeDeps: { noDiscovery: true, include: ['react','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime'] },
    server: { host: '127.0.0.1', port: 0, hmr: false } });
  await vite.listen();
  t.after(() => vite.close());
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  let titleRequests = 0;
  let mutations = 0;
  page.on('request', request => { if (request.method() !== 'GET') mutations++; });
  await page.route(url => url.origin === origin && url.pathname === '/', route => route.fulfill({
    contentType:'text/html',body:'<html lang="fa" dir="rtl"><div id="root"></div><script type="module" src="/roles-chart-fixture.js"></script></html>'
  }));
  await page.route('**/api/admin/roles', route => route.fulfill({ json: { roles:['ممیز جامع سامانه','کارمند اداری'],permissions:[] } }));
  await page.route('**/api/admin/access?*', route => route.fulfill({ json: { roleTitle:'ممیز جامع سامانه',rows:[],baseline:[],revision:'fixture' } }));
  await page.route('**/api/admin/users?*', route => route.fulfill({ json: { passwordPolicy:{minLength:6} } }));
  await page.route('**/api/payroll?scope=account-chart-titles', route => {
    titleRequests++;
    return route.fulfill({ json:{ titles: { 'owner-fixture':['معاونت تولید'],
      'purchaser-fixture':['مسئول خرید','مسئول اداری و منابع انسانی'], 'unassigned-fixture':[] } } });
  });
  await page.goto(origin+'/?access=edit');
  await page.getByRole('row',{name:/مالک آزمایشی ممیز جامع سامانه معاونت تولید/}).waitFor();
  await page.getByRole('row',{name:/همکار چندسمتی کارمند اداری مسئول خرید، مسئول اداری و منابع انسانی/}).waitFor();
  await page.getByRole('row',{name:/همکار بدون سمت کارمند اداری سمتی در چارت ثبت نشده/}).waitFor();
  await page.getByRole('button',{name:'ویرایش چارت سازمانی',exact:true}).click();
  assert.equal(new URL(page.url()).searchParams.get('view'),'org-chart');

  await page.setViewportSize({ width: 1365, height: 900 });
  await page.goto(origin+'/?access=read');
  await page.getByRole('button',{name:'مشاهده چارت سازمانی',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'ویرایش چارت سازمانی',exact:true}).count(),0);
  await page.getByRole('row',{name:/مالک آزمایشی ممیز جامع سامانه معاونت تولید/}).waitFor();
  const requestsBeforeDenied = titleRequests;
  await page.goto(origin+'/?access=denied');
  await page.getByRole('heading',{name:'تعریف نقش و سطح دسترسی',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'حساب‌ها و سمت‌های سازمانی'}).count(),0);
  assert.equal(await page.getByRole('button',{name:/ویرایش چارت سازمانی|مشاهده چارت سازمانی/}).count(),0);
  assert.equal(titleRequests,requestsBeforeDenied);
  assert.equal(mutations,0);
});
