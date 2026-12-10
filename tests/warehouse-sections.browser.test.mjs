import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function eventually(read, description) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await read()) return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function evaluate(client, expression) {
  const result = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || "Browser evaluation failed");
  return result.result.value;
}

test("warehouse builds only the active section on desktop and mobile", async t => {
  let browser, context, client;
  const vite = await createViteServer({ root: repositoryRoot, configFile: false,
    cacheDir: path.join(repositoryRoot, "output/browser-remediation-cache/warehouse-sections"),
    css: { postcss: { plugins: [] } },
    optimizeDeps: { noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "qrcode", "xlsx-js-style", "xlsx"] }, appType: "spa", logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  t.after(async () => {
    try {
      await context?.close();
    } finally {
      try { await browser?.close(); }
      finally { await vite.close(); }
    }
  });
  await vite.listen();
  await vite.warmupRequest("/tests/fixtures/warehouse-sections-harness.tsx");
  await vite.waitForRequestsIdle();
  const address = vite.httpServer.address();
  assert.equal(typeof address, "object");
  const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ channel: process.env.BPA_BROWSER_CHANNEL || "chrome", headless: true, timeout: 15_000 });
  context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await context.newPage();
  client = await context.newCDPSession(page);
  await page.goto(`http://127.0.0.1:${address.port}/tests/fixtures/warehouse-sections.html`, { waitUntil: "load", timeout: 15_000 });
  await client.send("Runtime.enable");
  await eventually(() => evaluate(client, `Boolean(document.querySelector('.audit-route-panel .badge'))`), "audit subroute directory");
  assert.equal(await evaluate(client, `document.querySelector('.audit-route-panel .badge').textContent.trim()`), "۴۲ مسیر");
  assert.equal(await evaluate(client, `document.querySelectorAll('.audit-route-panel button').length`), 42, "remaining QC, warehouse, finance including official invoices and expenses, payroll, daily forms and injection plan tabs must be discoverable");
  const qcAuditRoutes = await evaluate(client, `(() => {
    const qcGroup = [...document.querySelectorAll('.audit-route-panel details')]
      .find(group => group.querySelector('summary').firstChild.textContent.trim() === 'کنترل کیفیت');
    return [...qcGroup.querySelectorAll('button')].map(button => {
      button.click();
      return { label: button.firstChild.textContent.trim(), target: document.getElementById('audit-target').textContent };
    });
  })()`);
  assert.equal(qcAuditRoutes.some(({ label, target }) => label === "اقلام ورودی" || target === "qc-inspections:incoming"), false);
  assert.ok(qcAuditRoutes.some(({ label, target }) => label === "تعیین تکلیف بچ" && target === "qc-inspections:release"));
  assert.equal(await evaluate(client, `[...document.querySelectorAll('.audit-route-panel button')].filter(button=>/فاکتور رسمی|گزارش هزینه و دریافت/.test(button.textContent)).length`), 2);
  await evaluate(client, `([...document.querySelectorAll('.audit-route-panel button')].find(button=>button.textContent.includes('تردد دستی و اصلاح'))).click()`);
  assert.equal(await evaluate(client, `document.getElementById('audit-target').textContent`), 'payroll:manual-attendance');
  await evaluate(client, `([...document.querySelectorAll('.audit-route-panel button')].find(button=>button.textContent.includes('قطعات تزریقی'))).click()`);
  assert.equal(await evaluate(client, `document.getElementById('audit-target').textContent`), "qc-inspections:injection");
  await evaluate(client, `([...document.querySelectorAll('.audit-route-panel button')].find(button=>button.textContent.includes('آرشیو برنامه‌های تزریق'))).click()`);
  assert.equal(await evaluate(client, `document.getElementById('audit-target').textContent`), "injection-plan:archive");
  await evaluate(client, `([...document.querySelectorAll('.audit-route-panel button')].find(button=>button.textContent.includes('زمان تعویض قالب'))).click()`);
  assert.equal(await evaluate(client, `document.getElementById('audit-target').textContent`), "injection-plan:changeover");
  await evaluate(client, `([...document.querySelectorAll('.audit-route-panel button')].find(button=>button.textContent.includes('ثبت تزریق روزانه'))).click()`);
  assert.equal(await evaluate(client, `document.getElementById('audit-target').textContent`), "forms:injection");
  await evaluate(client, `([...document.querySelectorAll('.audit-route-panel button')].find(button=>button.textContent.includes('ثبت تولید روزانه'))).click()`);
  assert.equal(await evaluate(client, `document.getElementById('audit-target').textContent`), "forms:production");
  await evaluate(client, `([...document.querySelectorAll('.audit-route-panel button')].find(button=>button.textContent.includes('مغایرت‌گیری'))).click()`);
  assert.equal(await evaluate(client, `document.getElementById('audit-target').textContent`), "finance:reconciliation");
  await evaluate(client, `([...document.querySelectorAll('.audit-route-panel button')].find(button=>button.textContent.includes('کالاها و لیبل‌ها'))).click()`);
  assert.equal(await evaluate(client, `document.getElementById('audit-target').textContent`), "warehouse:catalog");
  await evaluate(client, `([...document.querySelectorAll('.audit-route-panel button')].find(button=>button.textContent.includes('حضور و غیاب'))).click()`);
  assert.equal(await evaluate(client, `document.getElementById('audit-target').textContent`), "payroll:attendance");

  for (const width of [1440, 390]) {
    await client.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    const pageSize = width === 390 ? 20 : 100;
    await eventually(() => evaluate(client, `document.querySelectorAll('.warehouse-stock-table tbody tr').length === ${pageSize}`), "first stock page").catch(async error=>{error.message+=JSON.stringify(await evaluate(client, `({width:innerWidth,stockRows:document.querySelectorAll(".warehouse-stock-table tbody tr").length,body:document.body.innerText.slice(-300)})`));throw error;});
    assert.equal(await evaluate(client, `document.querySelectorAll('.warehouse-workspace table').length`), 1);
    assert.equal(await evaluate(client, `document.querySelector('.warehouse-admin-grid') === null`), true);
    assert.equal(await evaluate(client, `document.querySelector('.warehouse-stock-pagination')?.textContent.includes('۵٬۰۰۰')`), true);
    assert.equal(await evaluate(client, `document.querySelector('.warehouse-stock-pagination button')?.textContent.includes('${width === 390 ? '۲۰' : '۱۰۰'}')`), true);
    assert.equal(await evaluate(client, `document.querySelector('.warehouse-stock-pagination button').getBoundingClientRect().height >= 44`), true);
    await evaluate(client, `document.querySelector('.warehouse-stock-pagination button').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.warehouse-stock-table tbody tr').length === ${pageSize * 2}`), "second stock page");
    if (width === 390) assert.equal(await evaluate(client, `document.querySelector('.warehouse-stock-table').getBoundingClientRect().height < 15000`), true);
    await evaluate(client, `(() => { const node=document.querySelector('input[placeholder="نام کالا، محل قرارگیری، بارکد، Lot یا تأمین‌کننده"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,'قطعه آزمایشی 4999'); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.warehouse-stock-table tbody tr').length === 1 && document.querySelector('.warehouse-stock-table tbody')?.textContent.includes('4999')`), "search across all stock rows");
    await evaluate(client, `document.querySelector('[data-section="history"]').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.warehouse-history tbody tr').length === ${pageSize}`), "first history page");
    assert.equal(await evaluate(client, `document.querySelector('.warehouse-history .badge')?.textContent.includes('۳۲۰')`), true, "history total must exceed the 250-row general response");
    assert.equal(await evaluate(client, `getComputedStyle(document.querySelector('.warehouse-history')).display !== 'none' && document.querySelector('.warehouse-history').getBoundingClientRect().height > 0`), true, "history panel must actually be visible");
    if (width === 390) assert.equal(await evaluate(client, `document.querySelector('.warehouse-history').getBoundingClientRect().height < 15000 && document.documentElement.scrollWidth <= innerWidth + 2`), true);
    const historyButtonHeight=await evaluate(client, `document.querySelector('.warehouse-history .warehouse-stock-pagination button')?.getBoundingClientRect().height`);
    assert.ok(historyButtonHeight >= 44, `history paging button height ${historyButtonHeight}`);
    await evaluate(client, `[...document.querySelectorAll('.warehouse-history .warehouse-stock-pagination button')].find(button=>button.textContent==='صفحهٔ بعد').click()`);
    await eventually(() => evaluate(client, `document.querySelector('.warehouse-history .warehouse-stock-pagination [role=status]')?.textContent.includes('${width === 390 ? '۲۱ تا ۴۰' : '۱۰۱ تا ۲۰۰'}')`), "second history page");
    await evaluate(client, `(() => { const node=document.querySelector('.warehouse-history input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,'قطعه 319'); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.warehouse-history tbody tr').length === 1 && document.querySelector('.warehouse-history tbody')?.textContent.includes('قطعه 319')`), "search beyond the general response's 250 movements");
    await evaluate(client, `(() => { const node=document.querySelector('.warehouse-history input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,''); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.warehouse-history tbody tr').length === ${pageSize}`), "history filter cleared for next viewport");
    assert.equal(await evaluate(client, `document.querySelector('.warehouse-stock-table') === null`), true);
    await evaluate(client, `document.querySelector('[data-section="catalog"]').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.warehouse-catalog-panel tbody tr').length === ${pageSize}`), "first catalog page");
    assert.equal(await evaluate(client, `document.querySelector('.warehouse-catalog-panel').getBoundingClientRect().height < ${width === 390 ? 15000 : 30000}`), true, "catalog page must stay manageable");
    assert.equal(await evaluate(client, `document.querySelector('.warehouse-catalog-panel .warehouse-stock-pagination button').getBoundingClientRect().height >= 44`), true);
    await evaluate(client, `document.querySelector('.warehouse-catalog-panel .warehouse-stock-pagination button').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.warehouse-catalog-panel tbody tr').length === ${pageSize * 2}`), "second catalog page");
    await evaluate(client, `(() => { const node=document.querySelector('.warehouse-catalog-panel input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,'قطعه آزمایشی 4999'); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.warehouse-catalog-panel tbody tr').length === 1 && document.querySelector('.warehouse-catalog-panel tbody')?.textContent.includes('4999')`), "search across all catalog records");
    await evaluate(client, `document.querySelector('[data-section="define"]').click()`);
    await eventually(() => evaluate(client, `document.querySelector('.warehouse-admin-grid') !== null`), "definition panel");
    assert.equal(await evaluate(client, `document.querySelector('.import-panel') === null`), true);
    assert.equal(await evaluate(client, `document.querySelector('.warehouse-stock-table') === null`), true);
    await evaluate(client, `document.querySelector('[data-section="import"]').click()`);
    await eventually(() => evaluate(client, `document.querySelector('.import-panel') !== null`), "import panel");
    assert.equal(await evaluate(client, `document.querySelector('.warehouse-admin-grid > .warehouse-form') === null`), true);
    for (const [section, selector] of [["suggestions", ".warehouse-history"], ["injection", ".injection-material-panel"]]) {
      await evaluate(client, `document.querySelector('[data-section="${section}"]').click()`);
      await eventually(() => evaluate(client, `document.querySelector('${selector}') !== null`), `${section} panel`);
      assert.equal(await evaluate(client, `(() => { const node=document.querySelector('${selector}'); return getComputedStyle(node).display !== 'none'; })()`), true);
      if(section==='suggestions'){
        await page.getByText('QC-0',{exact:true}).waitFor();
        assert.equal(await page.locator('.warehouse-history tbody tr').count(),30);
        assert.equal(await page.getByText('دریافت مستند ۵ از ۸',{exact:true}).count(),30);
        await page.getByRole('button',{name:'نمایش پیشنهادهای بیشتر'}).click();
        await page.getByText('OUT-30',{exact:true}).waitFor();
      }
    }
    if (width === 390) assert.equal(await evaluate(client, `document.documentElement.scrollWidth <= innerWidth + 2`), true);
    await evaluate(client, `document.querySelector('[data-section="stock"]').click()`);
    await eventually(() => evaluate(client, `document.querySelector('.warehouse-stock-table') !== null`), "stock view remounted");
    await evaluate(client, `document.querySelector('[aria-label="حذف فیلتر جست‌وجوی موجودی"]')?.click()`);
    await eventually(() => evaluate(client, `document.querySelector('input[placeholder="نام کالا، محل قرارگیری، بارکد، Lot یا تأمین‌کننده"]')?.value === ''`), "stock URL filter cleared for next viewport");
  }
  await evaluate(client, `document.querySelector('[data-section="daily-history"]').click()`);
  await evaluate(client, `[...document.querySelectorAll('[role=tab]')].find(button=>button.textContent.includes('سوابق ثبت‌ها')).click()`);
  await eventually(() => evaluate(client, `document.querySelector('.workflow-history .badge')?.textContent.includes('۳۲۰')`), "complete daily form history");
  assert.equal(await evaluate(client, `document.querySelectorAll('.workflow-history tbody tr').length`), 20);
  assert.equal(await evaluate(client, `document.querySelector('.workflow-history .warehouse-stock-pagination button').getBoundingClientRect().height >= 44`), true);
  await evaluate(client, `document.querySelector('.workflow-history .warehouse-stock-pagination button').click()`);
  await eventually(() => evaluate(client, `document.querySelectorAll('.workflow-history tbody tr').length === 40`), "second daily history group");
  await evaluate(client, `(() => { const node=document.querySelector('.workflow-history-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,'قطعه آزمایشی 319'); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await eventually(() => evaluate(client, `document.querySelectorAll('.workflow-history tbody tr').length === 1 && document.querySelector('.workflow-history tbody')?.textContent.includes('ORDER-OLDEST-319')`), "search older than first 200 forms");
  assert.equal(await evaluate(client, `document.documentElement.scrollWidth <= innerWidth + 2`), true);
  await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate(client, `(() => { const node=document.querySelector('.workflow-history-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,''); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await eventually(() => evaluate(client, `document.querySelectorAll('.workflow-history tbody tr').length === 100`), "desktop daily history group");
  for (const width of [1440, 390]) {
    await client.send("Emulation.setDeviceMetricsOverride", {width,height:900,deviceScaleFactor:1,mobile:width<600});
    await evaluate(client, `document.querySelector('[data-section="transfer-history"]').click()`);
    const firstPage = width===390?20:100;
    await eventually(() => evaluate(client, `document.querySelectorAll('.transfer-table tbody tr').length === ${firstPage}`), "first transfer page");
    assert.equal(await evaluate(client, `document.querySelector('.transfer-table .badge')?.textContent.includes('۲۴۰')`), true);
    await evaluate(client, `document.querySelector('[data-focus-transfer]').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.transfer-table tbody tr').length === 1 && document.querySelector('#transfer-TR-239')?.classList.contains('notification-target-row')`), "notification target outside first 200 transfers");
    assert.equal(await evaluate(client, `document.activeElement?.id === 'transfer-TR-239'`), true);
    assert.equal(await evaluate(client, `document.documentElement.scrollWidth <= innerWidth + 2`), true);
    await evaluate(client, `(() => { const node=document.querySelector('.transfer-table input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,''); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.transfer-table tbody tr').length === ${firstPage}`), "full transfer list after clearing focus");
    await eventually(() => evaluate(client, `document.querySelectorAll('.quality-release-table tbody tr').length === ${firstPage}`), "first quality release page");
    await evaluate(client, `document.querySelector('[data-focus-release]').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.quality-release-table tbody tr').length === 1 && document.querySelector('#release-REL-299')?.classList.contains('notification-target-row')`), "old quality release from notification");
    assert.equal(await evaluate(client, `document.activeElement?.id === 'release-REL-299'`), true);
    assert.equal(await evaluate(client, `document.documentElement.scrollWidth <= innerWidth + 2`), true);
    await evaluate(client, `(() => { const node=document.querySelector('.quality-release-table input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,''); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.quality-release-table tbody tr').length === ${firstPage}`), "full quality release list after clearing focus");
    await evaluate(client, `document.querySelector('[data-section="stock"]').click()`);
  }
  for (const width of [1440,390]) {
    await client.send("Emulation.setDeviceMetricsOverride", {width,height:900,deviceScaleFactor:1,mobile:width<600});
    await evaluate(client, `document.querySelector('[data-section="cleanroom-history"]').click()`);
    const firstPage=width===390?20:100;
    await eventually(() => evaluate(client, `document.querySelectorAll('.cleanroom-request-card').length === ${firstPage}`), "first cleanroom request group");
    assert.equal(await evaluate(client, `document.querySelectorAll('.cleanroom-requests-view article:last-child tbody tr').length`), firstPage);
    assert.equal(await evaluate(client, `document.querySelector('.cleanroom-requests-view article:last-child .badge')?.textContent.includes('۵۴۰')`), true);
    await evaluate(client, `document.querySelector('[data-focus-cleanroom]').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.cleanroom-request-card').length === 1 && document.querySelector('#cleanroom-request-CRQ-319')?.open`), "old cleanroom request from notification");
    assert.equal(await evaluate(client, `document.activeElement === document.querySelector('#cleanroom-request-CRQ-319 summary')`), true);
    assert.equal(await evaluate(client, `document.documentElement.scrollWidth <= innerWidth + 2`), true);
    await evaluate(client, `(() => { const node=document.querySelector('.cleanroom-filters input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,''); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.cleanroom-request-card').length === ${firstPage}`), "full cleanroom list after clearing focus");
    await evaluate(client, `(() => { const node=document.querySelector('.cleanroom-requests-view article:last-child input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,'رویداد 539'); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.cleanroom-requests-view article:last-child tbody tr').length === 1 && document.querySelector('.cleanroom-requests-view article:last-child tbody')?.textContent.includes('رویداد 539')`), "cleanroom event beyond former 500-row cap");
    await evaluate(client, `document.querySelector('[data-section="stock"]').click()`);
  }
});
