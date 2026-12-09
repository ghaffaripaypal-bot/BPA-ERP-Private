import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));

test('exit permit list, overdue report, mandatory return date form, gate exit/return actions, print sheet, and base definitions work on desktop and mobile', async (t) => {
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

  for (const viewport of [
    { width: 1440, height: 900, isMobile: false },
    { width: 390, height: 844, isMobile: true },
  ]) {
    const page = await browser.newPage({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.isMobile,
    });
    try {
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
      await page.getByRole('button', { name: 'ثبت خروج واقعی و کسر موجودی انبار' }).click();
      await page.getByText('عملیات با موفقیت ثبت شد.').waitFor();

      // 4) Printable sheet with 4 approval boxes
      await page.getByRole('button', { name: 'نمای قابل چاپ مجوز' }).click();
      await page.getByRole('article', { name: 'نسخهٔ قابل چاپ مجوز خروج' }).waitFor();
      await page.getByText('۱. تأیید انباردار (موجودی و Lot)').waitFor();
      await page.getByText('۲. تأیید نگهبانی (کنترل بار و گیرنده)').waitFor();
      await page.getByText('۳. امضای نهایی مدیریت (صدور مجوز)').waitFor();
      await page.getByText('۴. خروج واقعی در درب (نگهبانی)').waitFor();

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
