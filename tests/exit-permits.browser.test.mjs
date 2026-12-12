import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { setup } from './helpers/production-supply-db.mjs';
import { permissionAllows, resolveAccess } from '../app/lib/access-policy.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

async function startFixture(t) {
  let origin = process.env.BPA_FIXTURE_ORIGIN;
  if (!origin) {
    const server = await createServer({
      root,
      configFile: path.join(root, 'tests/fixtures/operation-vite.config.mjs'),
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0 },
    });
    t.after(() => server.close());
    await server.listen();
    origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  }
  const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
  const channel = process.env.BPA_BROWSER_CHANNEL;
  const browser = await chromium.launch({
    ...(channel ? { channel } : {}),
    headless: true,
  });
  t.after(() => browser.close());
  return { origin, browser };
}

test('exit permit list, overdue report, mandatory return date form, gate exit/return actions, print sheet, and base definitions work on desktop and mobile', async (t) => {
  const { origin, browser } = await startFixture(t);

  for (const viewport of [
    { width: 1440, height: 900, isMobile: false },
    { width: 390, height: 844, isMobile: true },
  ]) {
    const page = await browser.newPage({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.isMobile,
    });
    try {
      // The requested stock row changed lot. Do not silently select any other row.
      await page.goto(`${origin}/tests/fixtures/exit-permits.html?view=exit-permits&role=keeper`);
      await page.getByRole('button', { name: /EP-1405-0004/ }).click();
      const lots = page.getByLabel(/انتخاب Lot برای تروکار/);
      const approval = page.getByRole('button', { name: 'تأیید انبار و ارسال به نگهبانی' });
      await lots.waitFor();
      assert.deepEqual(await lots.evaluate(el => [...el.options].map(o => o.value)), ['', 'reserved', 'alternative']);
      assert.equal(await lots.inputValue(), '');
      const displayedLots = page.locator('.ep-detail td small bdi[dir="ltr"]');
      assert.deepEqual(await displayedLots.allTextContents(), ['TR10-1405-09A', 'CAL-042']);
      assert.equal(await displayedLots.evaluateAll(nodes => nodes.every(node =>
        node.getBoundingClientRect().width > 0 && node.parentElement.scrollWidth <= node.parentElement.clientWidth + 1
      )), true);
      assert.equal(await approval.isDisabled(), true);
      assert.equal(await lots.locator('option[value="reserved"]').isDisabled(), true);
      const legacy = page.getByLabel(/انتخاب Lot برای گیج/);
      assert.equal(await legacy.inputValue(), 'item-2');
      assert.equal(await legacy.locator('option[value="different-identity"]').count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await lots.selectOption('alternative');
      assert.deepEqual(await displayedLots.allTextContents(), ['FREE', 'CAL-042']);
      assert.equal(await approval.isEnabled(), true);
      await approval.click();
      await page.getByText('عملیات با موفقیت ثبت شد.').waitFor();
      assert.deepEqual(await page.evaluate(() => window.approvedItems.map(row => row.inventoryItemId)), ['alternative', 'item-2']);

      // 1) List + Overdue report
      await page.goto(`${origin}/tests/fixtures/exit-permits.html?view=exit-permits&role=owner`, {
        waitUntil: 'domcontentloaded',
      });
      await page.getByRole('heading', { name: 'مجوز خروج کالا' }).waitFor();
      await page.getByText('EP-1405-0001').waitFor();
      if (viewport.isMobile) {
        const fits = await page.evaluate(() => {
          const el = document.querySelector('.ep-workspace');
          const r = el?.getBoundingClientRect();
          return (
            document.documentElement.scrollWidth <= window.innerWidth + 1 &&
            Boolean(r && r.width <= window.innerWidth + 1)
          );
        });
        assert.equal(fits, true, 'mobile list view must not overflow or clip horizontally');
      }

      // Switch to Open & Overdue report tab
      await page.getByRole('tab', { name: /گزارش مجوزهای باز و دیرکرد/ }).click();
      await page.getByRole('heading', { name: /گزارش مجوزهای باز و دیرکرد/ }).waitFor();
      await page.getByText('۶ روز دیرکرد').waitFor();

      // 2) Create form: verify return date switches between optional (محصول) and mandatory (امانی/تعمیر)
      await page.getByRole('tab', { name: 'ثبت مجوز خروج جدید' }).click();
      await page.getByRole('heading', { name: /ثبت مجوز خروج جدید/ }).waitFor();
      const typeSelect = page.getByLabel('نوع خروج');
      assert.equal(await page.getByText(/اگر همین محموله را با حوالهٔ استریل/).isVisible(), true);
      await typeSelect.selectOption('EXITTYPE-PRODUCT');
      await page.getByText('تاریخ برگشت (اختیاری)').waitFor();
      await typeSelect.selectOption('EXITTYPE-LOAN');
      await page.getByText('تاریخ برگشت (اجباری)').waitFor();
      await page.getByText(/نوع خروج «امانی» نیازمند برگشت است/).waitFor();
      await typeSelect.selectOption('EXITTYPE-REPAIR');
      await page.getByText(/نوع خروج «تعمیر» نیازمند برگشت است/).waitFor();

      // 3) Detail view with 6-step chain + gate exit & printable sheet with 4 approvals
      await page.getByRole('tab', { name: /فهرست مجوزها/ }).click();
      await page.getByRole('button', { name: /EP-1405-0003/ }).click();
      await page.getByRole('list', { name: 'زنجیرهٔ تأیید مجوز خروج' }).waitFor();
      assert.equal(await page.getByText(/اگر همین محموله را با حوالهٔ استریل/).isVisible(), true);
      await page.getByRole('button', { name: 'ثبت خروج واقعی و کسر موجودی انبار' }).click();
      await page.getByText('عملیات با موفقیت ثبت شد.').waitFor();

      // 4) Printable sheet with 4 approval boxes
      await page.getByRole('button', { name: 'نمای قابل چاپ مجوز' }).click();
      await page.getByRole('article', { name: 'نسخهٔ قابل چاپ مجوز خروج' }).waitFor();
      await page.getByText('۱. تأیید انباردار (موجودی و Lot)').waitFor();
      await page.getByText('۲. تأیید نگهبانی (کنترل بار و گیرنده)').waitFor();
      await page.getByText('۳. امضای نهایی مدیریت (صدور مجوز)').waitFor();
      await page.getByText('۴. خروج واقعی در درب (نگهبانی)').waitFor();

      await page.goto(`${origin}/tests/fixtures/sterile-lot.html`);
      await page.getByRole('heading', { name: 'حواله خروج جدید' }).waitFor();
      assert.equal(await page.getByText(/اگر خروج همین محموله را در نگهبانی/).isVisible(), true);

      // 5) Base definitions -> Exit permit types management
      await page.goto(
        `${origin}/tests/fixtures/exit-permits.html?view=master-definitions&category=exit_permit_type&role=owner`,
        { waitUntil: 'domcontentloaded' }
      );
      await page.getByRole('heading', { name: 'افزودن نوع مجوز خروج جدید' }).waitFor();
      await page.getByText('تاریخ برگشت اجباری').first().waitFor();
      await page.getByLabel('کد یکتا (لاتین)').fill('SAMPLE');
      await page.getByLabel('عنوان فارسی').fill('نمونه آزمایشگاهی');
      await page.getByRole('button', { name: 'افزودن نوع خروج' }).click();
      await page.getByText('نمونه آزمایشگاهی').waitFor();
      if (viewport.isMobile) {
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
          true,
          'mobile master definitions view must not overflow horizontally'
        );
      }
    } finally {
      await page.close();
    }
  }
});

// Exercise the actual handlers. Only the session, D1 transport and unrelated workspace data are local fixtures.
function routesFor(db, actor) {
  const mocks = {
    'cloudflare:workers': { env: {} },
    '../../../db': { getD1: () => db },
    '../../../db/runtime-schema': { getRuntimeD1: () => db },
    '../../../db/auth': {
      requireSessionUser: async () => actor(),
      isProductionManager: () => false,
      hasRolePermission: permissionAllows,
      requireRolePermission: async (user, view, action) => {
        if (!permissionAllows(user, view, action)) throw Error('ROLE_PERMISSION_DENIED');
      },
    },
  };
  return Object.fromEntries(['exit-permits', 'sterile-dispatches'].map((name) => {
    const filename = path.join(root, 'app/api', name, 'route.ts');
    const require = createRequire(filename);
    const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const handlers = {};
    new Function('require', 'exports', compiled)((id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id), handlers);
    return ['/api/' + name, handlers];
  }));
}

function session(id, roleTitle, stage) {
  const scopes = [
    { viewId: 'dashboard', canView: 1 },
    { viewId: 'exit-permits', canView: 1, canRecord: Number(!stage), canApprove: Number(stage === 'management') },
    ...(stage ? [{ viewId: 'exit-permits:' + stage, canView: 1 }] : []),
    ...(stage === 'warehouse' ? [{ viewId: 'sterile-dispatch', canView: 1, canRecord: 1 }] : []),
  ];
  return {
    id, roleTitle, username: id, displayName: roleTitle + ' نمونه', accessResolved: true,
    permissions: resolveAccess(roleTitle, scopes, [], id),
  };
}

test('sterile dispatch and gate share one stock issue through real forms and both APIs on desktop and mobile', { timeout: 180000 }, async (t) => {
  const { origin, browser } = await startFixture(t);
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  const requester = session('requester', 'کارمند اداری');
  const keeper = session('keeper', 'انباردار کل', 'warehouse');
  const guard = session('guard', 'نگهبانی', 'security');
  const manager = session('manager', 'مدیر', 'management');
  for (const width of [1440, 390]) {
    const { db, sql } = setup();
    t.after(() => sql.close());
    sql.exec(`
      INSERT INTO warehouses(id, code, name, warehouse_type, keeper_user_id, keeper_name)
      VALUES ('finished', 'WH-FIN', 'انبار محصول نهایی', 'finished', 'keeper', 'انباردار کل نمونه');
      INSERT INTO inventory_catalog(id, code, name, base_unit) VALUES ('sample','SAMPLE','محصول آزمایشی','عدد');
      INSERT INTO inventory_items(id, warehouse_id, catalog_item_id, item_name, unit, current_qty, lot_number)
      VALUES ('sample-lot','finished','sample','محصول آزمایشی','عدد',100,'LOT-A');
      INSERT INTO inventory_movements(id, movement_type, warehouse_id, item_id, item_name, unit, quantity, lot_number,
        movement_date, created_by_user_id, created_by_name)
      VALUES ('initial','in','finished','sample-lot','محصول آزمایشی','عدد',100,'LOT-A','1405/09/01','keeper','انباردار کل نمونه');
    `);
    const stock = () => sql.prepare("SELECT current_qty FROM inventory_items WHERE id='sample-lot'").get().current_qty;
    const errors = [];
    const viewport = { width, height: width === 390 ? 844 : 900 };
    async function openFixture() {
      const page = await browser.newPage({ viewport, isMobile: width === 390 });
      page.setDefaultTimeout(15000);
      page.on('pageerror', (err) => errors.push(err.message));
      let actor;
      const routes = routesFor(db, () => actor);
      await page.route('**/api/**', async (route) => {
        const req = route.request();
        const { pathname } = new URL(req.url());
        if (pathname === '/api/auth/me' || pathname === '/api/profile') return route.fulfill({ json: { user: actor } });
        const response = await routes[pathname][req.method()](new Request(req.url(), {
          method: req.method(), headers: req.headers(), body: req.postData(),
        }));
        const body = await response.text();
        if (!response.ok) t.diagnostic([width, pathname, response.status, body].join(' '));
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body });
      });
      return { page, enter: async (user, view = 'exit-permits') => {
        actor = user;
        await page.goto(origin + '/tests/fixtures/exit-permits.html?sqlite&view=' + view);
      } };
    }

    const { page, enter } = await openFixture();
    const sterile = await openFixture();
    const button = (name) => page.getByRole('button', { name, exact: true });
    const toggle = page.getByRole('button', { name: /EP-/ });
    const saved = page.getByText('عملیات با موفقیت ثبت شد.');
    const capture = async (target, name) => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      assert.equal(await target.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
      await target.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
      if (width === 390) {
        const controls = name === 'gate' ? target.getByRole('button') : target;
        assert.equal(await controls.evaluateAll(nodes => nodes.length > 0 && nodes.every(node => {
          const { left, right, top, bottom } = node.getBoundingClientRect();
          return [top + 2, bottom - 2].every(y => node.contains(document.elementFromPoint((left + right) / 2, y)));
        })), true, name + ' controls must be reachable above the fixed mobile bar');
      }
      if (process.env.BPA_BROWSER_ARTIFACT_ROOT) await (width === 390 ? page : target).screenshot({
        path: path.join(process.env.BPA_BROWSER_ARTIFACT_ROOT, name + '-' + width + '.png'),
      });
    };
    try {
      await enter(requester);
      await page.getByRole('tab', { name: 'ثبت مجوز خروج جدید' }).click();
      await page.getByLabel('نوع خروج').selectOption('EXITTYPE-PRODUCT');
      await page.getByPlaceholder('نام شخص یا شرکت تحویل‌گیرنده').fill('مرکز نمونه');
      await page.getByPlaceholder('شرح کوتاه علت خروج از کارخانه').fill('ارسال برای استریل');
      await page.getByLabel('انبار ردیف 1').selectOption('finished');
      await page.getByLabel('کالا و Lot ردیف 1').selectOption('sample-lot');
      await page.getByLabel('مقدار ردیف 1').fill('20');
      await button('ثبت مجوز خروج و ارسال به انباردار').click();
      await toggle.waitFor();
      for (const [actor, action] of [
        [keeper, 'تأیید انبار و ارسال به نگهبانی'],
        [guard, 'تأیید نگهبانی و ارسال به مدیریت'],
        [manager, 'امضای نهایی و صدور مجوز خروج'],
      ]) {
        await enter(actor);
        await toggle.click();
        await button(action).click();
        await saved.waitFor();
      }
      assert.equal(stock(), 100);
      await enter(guard);
      await toggle.click();
      const ordinary = button('ثبت خروج واقعی و کسر موجودی انبار');
      await ordinary.waitFor();
      await page.locator('.ep-history').waitFor();
      await sterile.enter(keeper, 'sterile-dispatch');
      const form = sterile.page.locator('form.production-plan-form');
      await form.getByLabel('محصول و شماره لات').selectOption('sample-lot');
      await form.getByLabel('تعداد خروج').fill('20');
      await form.getByLabel('ساعت خروج برای استریل').selectOption('09');
      await form.getByLabel('دقیقه خروج برای استریل').selectOption('20');
      await form.getByLabel('مقصد استریل').fill('مرکز نمونه');
      await form.getByLabel('تحویل‌گیرنده').fill('گیرندهٔ آزمایشی');
      await form.getByRole('button', { name: 'ثبت خروج و کسر موجودی' }).click();
      await sterile.page.getByText(/حواله خروج ثبت شد/).waitFor();
      assert.equal(stock(), 80);
      const dispatch = sql.prepare('SELECT id, dispatch_no FROM sterile_dispatches').get();

      // The permit was already open when stock changed. Its stale ordinary submit must fail closed.
      const [stale] = await Promise.all([
        page.waitForResponse(r => r.url().endsWith('/api/exit-permits') && r.request().method() === 'POST'),
        ordinary.click(),
      ]);
      assert.equal(stale.status(), 409);
      assert.equal(stock(), 80);
      await button('بازخوانی مجوز و حواله‌ها').click();
      const select = page.getByLabel('حوالهٔ استریل یا خروج مستقل ردیف 1');
      await select.waitFor();
      assert.equal(await select.inputValue(), '');
      assert.equal(await button('ابتدا نوع خروج را انتخاب کنید').isDisabled(), true);
      await select.selectOption('ordinary');
      assert.equal(await ordinary.isEnabled(), true);
      await select.selectOption('dispatch:' + dispatch.id);
      await toggle.click();
      await toggle.click();
      await page.locator('.ep-history').waitFor();
      assert.equal(stock(), 80);
      assert.equal(await select.inputValue(), '');
      assert.equal(sql.prepare("SELECT COUNT(*) n FROM exit_permit_history WHERE action='gate_exit'").get().n, 0);
      await select.selectOption('dispatch:' + dispatch.id);
      await page.getByLabel(/ساعت خروج واقعی/).fill('11:15');
      await capture(page.locator('.ep-action-box'), 'gate');
      await button('ثبت عبور بدون کسر دوباره').click();
      await saved.waitFor();
      assert.equal(stock(), 80);
      const outbound = sql.prepare("SELECT quantity,reference_no FROM inventory_movements WHERE movement_type='out'").all();
      assert.deepEqual(outbound.map(row => Object.values(row)), [[20, dispatch.dispatch_no]]);
      await enter(manager);
      await toggle.click();
      await page.locator('.ep-history').getByText(dispatch.dispatch_no).waitFor();
      await button('نمای قابل چاپ مجوز').click();
      const print = page.locator('.ep-print-sheet');
      const sheet = await print.innerText();
      for (const value of ['09:20', '11:15', dispatch.dispatch_no, guard.displayName, 'بدون کسر دوباره']) {
        assert.ok(sheet.includes(value), sheet);
      }
      await capture(width === 390 ? print.locator('.ep-gate-references') : print, 'permit');
      await sterile.page.getByRole('button', { name: 'پرونده و مدارک' }).click();
      const events = sterile.page.getByRole('region', { name: 'تاریخچهٔ پرونده' });
      await events.getByText(/عبور از درب بدون کسر دوباره/).waitFor();
      assert.match(await events.innerText(), /EP-.*11:15/s);
      assert.equal(await events.locator('li').count(), 2);
      assert.deepEqual(errors, []);
      t.diagnostic(width + 'px · 100 → 80 → 80 · 1 outbound, 2 events, 09:20 dispatch, 11:15 gate');
    } finally {
      await page.close();
      await sterile.page.close();
    }
  }
});
