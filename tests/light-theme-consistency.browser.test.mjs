import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { startPushFixtureServer } from './fixtures/push-vite-server.mjs';

const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
const cssFiles = [
  'theme-tokens.css', 'globals.css', 'release-theme.css', 'appearance.css',
  'design-system.css', 'planning-workspace.css', 'tasks.css', 'daily-work-reports.css',
  'sections/chat-minimal.css', 'components/variance-order-picker.css',
];
const fixture = `<!doctype html><html lang="fa" dir="rtl" data-bpa-theme="light"><meta name="viewport" content="width=device-width,initial-scale=1">
  <main class="content">
    <section class="panel"><header class="panel-head"><h3>فهرست تولید</h3></header>
      <label>جست‌وجو <input placeholder="نام قطعه"></label>
      <nav class="section-tabs"><button class="active">ثبت جدید</button><button>سوابق</button></nav>
      <nav class="workspace-subnav"><button class="active">برنامه ماهانه</button></nav>
      <nav class="tasks-tabs"><button aria-selected="true">کارهای من</button></nav>
      <div class="table-wrap responsive-table"><table><thead><tr><th>قطعه</th></tr></thead><tbody><tr><td>نمونهٔ محلی</td></tr></tbody></table></div>
      <div class="qc-activity-card selected">کنترل انتخاب‌شده</div>
      <div class="notice form-draft-notice" role="status">پیش‌نویس ذخیره شد</div>
      <div class="notice form-draft-notice" role="alert">خطا در ذخیرهٔ پیش‌نویس</div>
      <div class="badge green">تأیید شد</div><div class="badge red">رد شد</div>
    </section>
    <section class="planning-workspace"><div class="planning-workspace-header">
      <h1>برنامه تولید</h1><nav class="planning-sections"><button aria-current="page">طرح ماهانه</button></nav>
    </div></section>
    <section class="daily-reports"><button class="dr-primary">ارسال گزارش</button></section>
    <section class="chat-page chat-minimal"><nav class="chat-mode-tabs"><button class="active">گفت‌وگو</button></nav></section>
    <div class="calendar-popover"><div class="calendar-days"><button class="selected">۱۲</button></div></div>
  </main>
  <nav class="mobile-nav"><a href="#" class="active"><span>⌂</span><span class="mobile-nav-label">خانه</span></a></nav>
</html>`;

async function inspect(page, checks) {
  const comparisons = await page.evaluate(entries => entries.map(([selector, property, token]) => {
    const element = document.querySelector(selector);
    const probe = document.createElement('div');
    probe.style[property] = `var(${token})`;
    document.body.append(probe);
    const reference = getComputedStyle(probe)[property];
    probe.remove();
    return { selector, property, token, actual: element ? getComputedStyle(element)[property] : null, reference };
  }), checks);
  for (const { selector, property, token, actual, reference } of comparisons) {
    assert.equal(actual, reference, `${selector} ${property} must resolve to ${token}`);
  }
}

test('legacy and current workspace controls share light theme colors at desktop and mobile widths', { timeout: 45_000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const styles = await Promise.all(cssFiles.map(file => readFile(new URL('../app/' + file, import.meta.url), 'utf8')));
  const output = process.env.BPA_BROWSER_ARTIFACT_ROOT || 'output/light-theme';
  await mkdir(output, { recursive: true });
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
      try {
        await page.setContent(fixture);
        for (const style of styles) await page.addStyleTag({ content: style.replace(/^@(?:import|source) .+;$/gm, '') });
        await page.addStyleTag({ content: '*{transition:none!important;animation:none!important}' });
        await inspect(page, [
          ['.panel', 'backgroundColor', '--surface'],
          ['.panel-head h3', 'color', '--ink'],
          ['label input', 'backgroundColor', '--surface'],
          ['label input', 'borderTopColor', '--control'],
          ['.section-tabs .active', 'backgroundColor', '--accent'],
          ['.workspace-subnav .active', 'backgroundColor', '--accent'],
          ['.tasks-tabs button', 'backgroundColor', '--accent'],
          ['.responsive-table th', 'backgroundColor', '--surface-soft'],
          ['.qc-activity-card', 'backgroundColor', '--accent-soft'],
          ['.planning-workspace-header', 'backgroundColor', '--surface'],
          ['.form-draft-notice[role=status]', 'backgroundColor', '--surface-soft'],
          ['.form-draft-notice[role=alert]', 'backgroundColor', '--danger-bg'],
          ['.daily-reports .dr-primary', 'backgroundColor', '--accent'],
          ['.chat-mode-tabs .active', 'backgroundColor', '--accent-soft'],
          ['.calendar-popover', 'backgroundColor', '--surface'],
          ['.calendar-days .selected', 'backgroundColor', '--accent'],
          ...(width === 390 ? [['.mobile-nav .active', 'backgroundColor', '--accent-soft']] : []),
        ]);
        const states = await page.locator('.badge').evaluateAll(elements => elements.map(element => getComputedStyle(element).color));
        assert.notEqual(states[0], states[1], 'approval and rejection must remain distinct');
        assert.equal(await page.locator('main').evaluate(el => getComputedStyle(el).direction), 'rtl');
        assert.equal(await page.getByText('فهرست تولید', { exact: true }).evaluate(el => getComputedStyle(el).fontWeight), '400');
        await page.screenshot({ path: `${output}/controls-${width}.png` });
        await page.evaluate(() => { document.documentElement.dataset.bpaTheme = 'dark'; });
        await inspect(page, [
          ['.panel', 'backgroundColor', '--surface'],
          ['.panel-head h3', 'color', '--ink'],
        ]);
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
});

test('the real manager workspace inherits the same ink and borders as the app shell', { timeout: 90_000 }, async () => {
  const dependencyEntries = ['react', 'react-dom/client', 'react/jsx-dev-runtime', 'react/jsx-runtime', 'xlsx-js-style', 'qrcode'];
  const server = await startPushFixtureServer({ dependencyEntries, stableRun: true });
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      try {
        await page.goto(server.url + '/tests/fixtures/manager-suite.html?view=dashboard', { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'نبض کارخانه', exact: true }).waitFor({ timeout: 45_000 });
        for (const mode of ['light', 'dark']) {
          await page.evaluate(theme => { document.documentElement.dataset.bpaTheme = theme; }, mode);
          await inspect(page, [
            ['.manager-kpi', 'backgroundColor', '--surface'],
            ['.manager-kpi', 'borderLeftColor', '--line'],
            ['.manager-heading h1', 'color', '--ink'],
          ]);
          if (mode === 'light' && process.env.BPA_BROWSER_ARTIFACT_ROOT) {
            await page.evaluate(() => document.fonts.ready);
            await page.screenshot({ path: `${process.env.BPA_BROWSER_ARTIFACT_ROOT}/manager-${width}.png` });
          }
        }
      } finally { await page.close(); }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
