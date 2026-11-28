import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import test from 'node:test';
import { startPushFixtureServer } from './fixtures/push-vite-server.mjs';

const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
const widths = [1440, 390];
const dependencyEntries = ['react', 'react-dom/client', 'react/jsx-dev-runtime', 'react/jsx-runtime', 'xlsx-js-style', 'qrcode'];

async function sample(page, selectors) {
  return page.evaluate(selectors => {
    const channels = value => [...value.matchAll(/[\d.]+/g)].map(match => Number(match[0]));
    const luminance = rgb => rgb.slice(0, 3).reduce((sum, channel, index) => {
      const value = channel / 255;
      const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      return sum + [0.2126, 0.7152, 0.0722][index] * linear;
    }, 0);
    const over = ([r, g, b, opacity = 1], under) => [r, g, b].map((value, index) => value * opacity + under[index] * (1 - opacity));
    return selectors.map(selector => {
      const element = document.querySelector(selector);
      if (!element?.getClientRects().length) return { selector, error: 'missing or hidden element' };
      const layers = [];
      for (let node = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        const fill = channels(style.backgroundColor);
        if (style.backgroundImage !== 'none') return { selector, error: 'background image needs its own contrast check' };
        layers.push(fill);
        if (fill.length === 3 || fill[3] === 1) break;
      }
      const background = layers.reduceRight((under, fill) => over(fill, under), [255, 255, 255]);
      const color = getComputedStyle(element).color;
      const bg = luminance(background);
      const fg = luminance(over(channels(color), background));
      return { selector, color, background, luminance: bg, ratio: (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05) };
    });
  }, selectors);
}

function check(samples, dark, accented = []) {
  return samples.flatMap(({ selector, error, ratio, luminance, color, background }) => {
    if (error) return [`${selector}: ${error}`];
    const failures = [];
    if (ratio < 4.5) failures.push(`${selector}: ${ratio.toFixed(2)}:1 (${color} on ${background.join(',')})`);
    if (dark && !accented.includes(selector) && luminance >= 0.2) failures.push(`${selector}: light surface (luminance ${luminance.toFixed(3)})`);
    return failures;
  });
}

async function saveEvidence(name, samples, target) {
  const output = process.env.BPA_BROWSER_ARTIFACT_ROOT;
  if (!output) return;
  await mkdir(output, { recursive: true });
  await writeFile(`${output}/${name}.json`, JSON.stringify(samples, null, 2));
  if (target) await target.screenshot({ path: `${output}/${name}.png`, timeout: 12_000 });
}

async function setTheme(page, theme) {
  await page.evaluate(theme => { document.documentElement.dataset.bpaTheme = theme; }, theme);
  await page.waitForFunction(() => {
    const style = getComputedStyle(document.body);
    const ink = style.getPropertyValue('--ink').trim();
    const color = ink.match(/[\da-f]{2}/gi)?.map(channel => parseInt(channel, 16));
    return color?.length === 3 && style.color === `rgb(${color.join(', ')})`;
  });
}

const settledStyles = '*{transition:none!important;animation:none!important}';

test('purchase detail keeps the real history readable on desktop and mobile after switching themes', { timeout: 65_000 }, async () => {
  const server = await startPushFixtureServer({ dependencyEntries, stableRun: true });
  let browser;
  const failures = [];
  try {
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
    for (const width of widths) {
      const page = await browser.newPage({ viewport: { width, height: 820 }, reducedMotion: 'reduce' });
      try {
        await page.goto(`${server.url}/tests/fixtures/purchase-print.html?dark`, { waitUntil: 'domcontentloaded' });
        await page.locator('.purchase-table button.small-action').first().click();
        await page.addStyleTag({ content: settledStyles });
        const drawer = page.getByRole('dialog', { name: 'درخواست خرید DRK-PRINT-123456' });
        const history = drawer.locator('.purchase-history-list');
        assert.equal(await history.getByRole('heading').textContent(), 'تاریخچه کامل درخواست');
        assert.equal(await history.locator('b').textContent(), 'همکار آزمایشی');
        const fields = ['b', 'span', 'time'].map(tag => `.purchase-history-list > div > ${tag}`);
        for (const dark of [true, false]) {
          await setTheme(page, dark ? 'dark' : 'light');
          const samples = await sample(page, fields);
          const name = `purchase-${width}-${dark ? 'dark' : 'light'}`;
          failures.push(...check(samples, dark).map(failure => `${name} ${failure}`));
          await saveEvidence(name, samples, dark ? history : undefined);
        }
        await setTheme(page, 'dark');
        await page.emulateMedia({ media: 'print' });
        assert.equal(await history.isVisible(), false, 'purchase history remains excluded from print');
        assert.equal(await drawer.locator('.purchase-print-table tbody tr').count(), 63);
        assert.ok(await drawer.locator('.purchase-print-table').isVisible());
        const [printCell] = await sample(page, ['.purchase-print-table tbody td']);
        assert.ok(printCell.luminance > 0.85 && printCell.ratio >= 4.5, 'print uses readable ink on light paper');
      } finally { await page.close(); }
    }
    assert.deepEqual(failures, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

const fixture = `<!doctype html><html lang="fa" dir="rtl" data-bpa-theme="dark">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <main class="content">
    <section class="panel">
      <div class="action-dialog"><header class="action-dialog-head"><h3>تأیید</h3><button class="action-dialog-close">بستن</button></header></div>
      <div class="select-search-dialog"><footer>راهنمای انتخاب</footer></div>
      <div class="central-item-picker"><button class="central-item-picker-toggle">کالا</button>
        <div class="central-item-picker-menu"><div class="central-item-picker-results"><button class="selected">کالای انتخاب‌شده</button></div></div>
      </div>
      <div class="bom-catalog-picker"><button class="bom-catalog-picker-toggle">قطعهٔ BOM</button>
        <div class="bom-catalog-picker-menu"><div class="bom-catalog-picker-results"><button>قطعهٔ نمونه</button></div></div>
      </div>
      <div class="module-helper-card"><label>نیروی کمکی</label><div class="personnel-picker">
        <button class="personnel-picker-trigger">پرسنل</button>
        <div class="personnel-picker-choices"><div class="personnel-picker-results"><button>همکار نمونه</button></div></div>
      </div></div>
      <form class="module-form"><div class="form-actions"><p>ثبت فرم</p></div></form>
      <div class="dossier-stages"><button class="done"><i>✓</i><b>مرحلهٔ انجام‌شده</b></button><button class="pending"><i>۲</i><b>مرحلهٔ باز</b></button></div>
      <div class="inventory-count-actions"><label>تأیید شمارش</label></div>
      <div class="table-wrap"><table class="mobile-card-table"><tbody><tr class="reconciliation-mismatch">
        <td data-label="نتیجه">مغایرت حقوق</td>
      </tr><tr class="warehouse-keeper-row"><td data-label="مسئول">مسئول نمونه</td></tr></tbody></table></div>
      <div class="qc-trace-group"><div class="qc-trace-field"><label>ردیابی کیفیت</label></div></div>
      <div class="permission-group-head"><button class="permission-group-summary"><span>ح</span><b>گروه دسترسی</b><small>۲ مجوز</small></button></div>
      <nav class="admin-section-tabs"><button class="active"><b>م</b><span>مدیریت</span><small>تنظیمات</small></button></nav>
      <span class="user-avatar">ک</span><label class="backup-file">انتخاب فایل</label>
      <details class="backup-risk-area"><summary>بازیابی از فایل JSON</summary></details>
      <div class="donut"><div><strong>۹۰٪</strong><span>بازده ثبت‌شده</span></div></div>
      <div class="form-error">خطا در ثبت</div><div class="cleanroom-stock-notice">هشدار موجودی</div>
      <div class="role-action-guide"><span>اقدام</span><b>ثبت درخواست</b></div>
      <div class="warehouse-access-summary"><b>دسترسی انبار</b><small>انبارهای مجاز</small></div>
      <div class="api-docs"><code>GET /api/v1</code></div>
      <div class="quick-routes"><button>انتقال بین انبارها</button></div>
      <div class="qc-checklist-head"><b>نتیجه آزمون کیفیت</b><small>چک‌لیست نمونه</small></div>
      <div class="context-strip"><b>مرجع فرم</b></div><div class="qc-source-strip"><b>منبع بازرسی</b></div>
      <div class="panel help-card"><span>i</span><div><b>قاعده ثبت فرم</b></div></div>
      <div class="navigation-notice"><span>i</span>اعلان سامانه</div><a href="#" class="page-context-link current">صفحه فعلی</a>
      <div class="chat-minimal"><div class="chat-attachment-preview"><button>حذف پیوست</button></div></div>
      <div class="data-feedback loading"><div><b>در حال دریافت اطلاعات</b><small>لطفاً صبر کنید</small></div></div>
      <div class="data-feedback error"><div><b>خطا در دریافت</b><small>دوباره تلاش کنید</small></div></div>
      <div class="finance-amounts"><button class="primary finance-receive">ثبت دریافت</button><button class="primary finance-pay">ثبت پرداخت</button></div>
      <div class="workspace-subnav"><button>پیش‌نویس‌ها</button></div><div class="workflow-tabs"><button>فرم‌ها</button></div>
      <div class="qc-result-badge pass">قبول</div><div class="qc-result-badge fail">رد</div>
      <div class="badge green">تأیید شد</div><div class="badge red">رد شد</div>
    </section>
    <section class="planning-workspace"><div class="planning-section-content"><div class="production-preview-warning">هشدار برنامه</div>
      <div class="planning-material-badge ok">موجود</div><div class="planning-material-badge shortage">کسری</div>
    </div></section>
    <section class="daily-reports"><div class="dr-status"><p>وضعیت گزارش</p><small>آخرین ثبت</small></div>
      <span class="dr-score-mean" data-score-color="green">امتیاز مناسب</span>
    </section>
    <section class="production-kpi-scope"><div class="scope-warning">اخطار برنامه</div><span class="scope-surplus-badge">مازاد تولید</span></section>
    <div class="nt-strip"><span class="today"><i>امروز</i></span></div><div class="pill prog">در حال انجام</div>
    <section class="role-home"><div class="role-home-period"><button aria-pressed="true">امروز</button></div><span class="role-home-count">۲</span></section>
    <div class="manager-report-entry"><span>گزارش مدیریت</span></div>
  </main>
</html>`;

test('shared drawers, pickers, cards, tables and status labels use readable surfaces in both themes', { timeout: 45_000 }, async () => {
  const sheets = [
    'theme-tokens.css', 'globals.css', 'release-theme.css', 'appearance.css', 'form-review.css', 'design-system.css',
    'planning-workspace.css', 'daily-work-reports.css', 'tasks.css', 'workbench.css', 'manager-overview.css', 'production-kpi-scope.css',
    'sections/chat-minimal.css',
    'components/finance-review.css',
  ];
  const styles = await Promise.all(sheets.map(file => readFile(new URL(`../app/${file}`, import.meta.url), 'utf8')));
  const selectors = [
    '.action-dialog-head h3', '.action-dialog-close', '.select-search-dialog > footer',
    '.central-item-picker-toggle', '.central-item-picker-results .selected', '.bom-catalog-picker-toggle', '.bom-catalog-picker-results button',
    '.module-helper-card > label', '.personnel-picker-trigger', '.personnel-picker-results button',
    '.dossier-stages .done b', '.dossier-stages .pending b', '.dossier-stages .pending i', '.inventory-count-actions label',
    '.reconciliation-mismatch td', '.qc-trace-field label', '.form-error', '.cleanroom-stock-notice',
    '.permission-group-summary b', '.admin-section-tabs .active span',
    '.admin-section-tabs .active small', '.user-avatar', '.backup-file', '.donut strong', '.donut span',
    '.backup-risk-area > summary', '.warehouse-access-summary small', '.role-action-guide > span',
    '.warehouse-keeper-row td', '.api-docs code', '.quick-routes button', '.qc-checklist-head b', '.qc-checklist-head small',
    '.context-strip b', '.qc-source-strip b', '.navigation-notice span', '.page-context-link.current',
    '.help-card > span', '.chat-attachment-preview button', '.data-feedback.loading small', '.data-feedback.error small',
    '.workspace-subnav button', '.workflow-tabs button',
    '.qc-result-badge.pass', '.qc-result-badge.fail', '.badge.green', '.badge.red',
    '.production-preview-warning', '.planning-material-badge.ok', '.planning-material-badge.shortage',
    '.dr-status p', '.dr-status small', '.dr-score-mean', '.scope-warning', '.scope-surplus-badge', '.nt-strip .today i', '.pill.prog',
    '.role-home-period button', '.role-home-count', '.manager-report-entry',
  ];
  const accented = ['.dossier-stages .done i', '.admin-section-tabs .active b', 'button.finance-receive', 'button.finance-pay'];
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const failures = [];
  try {
    for (const width of widths) {
      const page = await browser.newPage({ viewport: { width, height: 820 }, reducedMotion: 'reduce' });
      try {
        await page.setContent(fixture);
        for (const style of styles) await page.addStyleTag({ content: style.replace(/^@(?:import|source) .+;$/gm, '') });
        await page.addStyleTag({ content: settledStyles });
        const narrow = width === 390;
        const permissionCount = '.permission-group-summary small';
        assert.equal(await page.locator(permissionCount).isVisible(), !narrow);
        const viewportSelectors = narrow ? ['.module-form > .form-actions p'] : [permissionCount];
        for (const dark of [true, false]) {
          await setTheme(page, dark ? 'dark' : 'light');
          const samples = await sample(page, [...selectors, ...viewportSelectors, ...accented]);
          const name = `shared-${width}-${dark ? 'dark' : 'light'}`;
          failures.push(...check(samples, dark, accented).map(failure => `${name} ${failure}`));
          for (const [success, danger] of [['.qc-result-badge.pass', '.qc-result-badge.fail'], ['.badge.green', '.badge.red']]) {
            if (samples.find(row => row.selector === success)?.color === samples.find(row => row.selector === danger)?.color) {
              failures.push(`${name} ${success} and ${danger} must remain distinct`);
            }
          }
          await saveEvidence(name, samples);
        }
      } finally { await page.close(); }
    }
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
});
