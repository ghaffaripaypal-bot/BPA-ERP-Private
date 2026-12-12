import assert from 'node:assert/strict';
import test from 'node:test';
import { access, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { buildModuleContext } from '../app/lib/module-context.mjs';
import { mergeAssemblyContext } from '../app/lib/assembly-flow.mjs';

async function playwrightModule() {
  if (process.env.BPA_PLAYWRIGHT_MODULE) return import(process.env.BPA_PLAYWRIGHT_MODULE);
  try { return await import('playwright'); } catch { /* best-effort: failure is intentionally ignored */ }
  const cache = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  for (const folder of await readdir(cache).catch(() => [])) {
    const file = path.join(cache, folder, 'node_modules', 'playwright', 'index.mjs');
    try { await access(file); return await import(pathToFileURL(file).href); } catch { /* best-effort: failure is intentionally ignored */ }
  }
  return null;
}

function routeChoices(product) {
  const stapler = /استپلر/.test(product), size = /تروکار (5|10|12)/.exec(product)?.[1];
  const family = stapler ? 'stapler' : size === '5' ? 'trocar5' : 'trocar1012';
  const base = [{ family, label: stapler ? 'legacy' : `ماندرن سایز ${size}`, parts: [] }];
  const routes = stapler ? [] : [...base, ...(size === '5' ? [] : ['پیش تولید ولو یک تکه', 'پیش تولید ولو 4 تکه'].map(label => ({ family, label, title: label, group: 'main', parts: [], entityKey: 'trocar:' + label })))];
  if(!stapler&&/دوقلو/.test(product))routes.push({family,label:'بسته بندی سایز '+size+' دوقلو',group:'packaging',parts:[]});
  const flow = { active: true, routes };
  return { ...flow, routes: mergeAssemblyContext(flow, buildModuleContext(base)).map(row=>({...row,rateIdentity:product+row.label})) };
}

test('real ModuleForm keeps size-scoped leaks, canonical valve values and packaging operations at desktop and mobile widths', { timeout: 180_000 }, async t => {
  const playwright = await playwrightModule();
  if (!playwright) return t.skip('Local Playwright is unavailable; no dependency download is performed.');
  const root = fileURLToPath(new URL('../', import.meta.url)), evidence = [], choices = Object.fromEntries(['تروکار 5','تروکار 10','تروکار 12','تروکار 5 دوقلو','تروکار 10 دوقلو','تروکار 12 دوقلو','تروکار 12 اپتیک','استپلر 60P'].map(name => [name, routeChoices(name)]));
  const vite = await createServer({ root, configFile: false, appType: 'spa', logLevel: 'error', optimizeDeps: { entries: ['tests/fixtures/module-regression.html'] }, plugins: [{
    name: 'module-scope-isolated-fixture', enforce: 'pre',
    transform(source, id) {
      if (!id.replaceAll('\\', '/').endsWith('/tests/fixtures/module-regression-harness.tsx')) return null;
      return source.replace('const products = [', 'window.addEventListener("bpa:confirm-form-context",(event:any)=>{event.detail.handled=true;event.detail.complete(true);});\nconst products = [\n{ id:"SCOPE-OPTIC",code:"BPO-12",name:"تروکار 12 اپتیک",family:"تروکار",variant:"اپتیک",isActive:1 },\n{ id:"SCOPE-SINGLE",code:"BPS-5",name:"تروکار 5 سینگل",family:"تروکار",variant:"سینگل",isActive:1 },\n{ id:"SCOPE-5",code:"BPD-5",name:"تروکار 5 دوقلو",family:"تروکار",variant:"دوقلو",isActive:1 },\n{ id:"SCOPE-10",code:"BPD-10",name:"تروکار 10 دوقلو",family:"تروکار",variant:"دوقلو",isActive:1 },')
        .replace('return Response.json({ record });', 'return Response.json({record},{status:201,headers:{"Idempotency-Key":new Headers(init?.headers).get("Idempotency-Key")||"","Idempotency-Status":"committed"}});')
        .replace('const path = String(input);', `const path=String(input);\nif(path.startsWith('/api/module-records?optionsFor='))return Response.json((${JSON.stringify(choices)})[new URL(path,location.origin).searchParams.get('optionsFor')!]||{active:false,routes:[]});\nif(path==='/api/module-records'&&init?.method==='POST'){const body=JSON.parse(String(init.body));if(!body.action)((window as any).__moduleScopePosts||=((window as any).__moduleScopePosts=[])).push(body);}`);
    },
  }], server: { host: '127.0.0.1', port: 0 } });
  let browser;
  t.after(async () => { await browser?.close(); await vite.close(); });
  await vite.listen();
  browser = await playwright.chromium.launch({ executablePath: process.platform === 'win32' && !process.env.BPA_PLAYWRIGHT_MODULE ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined, headless: true });
  const url = `http://127.0.0.1:${vite.httpServer.address().port}/tests/fixtures/module-regression.html`;
  const directory = path.join(root, 'outputs', 'module-scope-browser'); await mkdir(directory, { recursive: true });
  for (const width of [1440, 390]) await t.test(`module scope at ${width}px`, async () => {
    const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const size of [5, 10, 12]) {
      console.error(`MODULE_SCOPE width=${width} size=${size}`);
      const product = `تروکار ${size}`;
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 75_000 });
      await page.locator('[data-personnel-picker="پرسنل"] button:not(:disabled)').waitFor();
      const productChoice=page.getByLabel('محصول',{exact:true});
      await productChoice.locator('option[value="تروکار 5"]').waitFor({state:'attached'});
      const names=await productChoice.locator('option').evaluateAll(rows=>rows.map(row=>row.value).filter(value=>value.startsWith('تروکار')));
      assert.deepEqual(names,['تروکار 10 و 12','تروکار 12 و اپتیکال','تروکار 5','تروکار 10','تروکار 12','تروکار 12 اپتیک']);
      await productChoice.selectOption(product);
      assert.equal(await productChoice.inputValue(),product);
      const mod = page.locator('select[name="moduleName"]');
      await mod.locator('option[value="تست عملکرد 1"]').waitFor({ state: 'attached' });
      assert.equal(await mod.locator('optgroup[label="ماژول‌های بسته‌بندی"] option[value="تست عملکرد 1"]').count(), 1);
      let aliases = [];
      if (size !== 5) {
        for (const [value, title] of [['پیش تولید ولو یک تکه', 'پیش‌تولید ولو یک‌تکه'], ['پیش تولید ولو 4 تکه', 'پیش‌تولید ولو چهارتکه']]) {
          const option = mod.locator(`option[value="${value}"]`); await option.waitFor({ state: 'attached' });
          assert.equal(await option.textContent(), title); await mod.selectOption(value); assert.equal(await mod.inputValue(), value);
          aliases.push({ value, title });
        }
      }
      await mod.selectOption('تست نشتی');
      const leak = page.getByRole('heading', { name: 'آمار مستقل تست نشتی', exact: true }).locator('..');
      await leak.waitFor();
      assert.equal(await leak.locator('input').count(), size === 5 ? 2 : 4);
      assert.equal(await leak.getByLabel('تعداد کل اولتراسونیک', { exact: true }).count(), size === 5 ? 0 : 1);
      assert.equal(await leak.getByLabel('نشتی اولتراسونیک', { exact: true }).count(), size === 5 ? 0 : 1);
      await leak.getByLabel('تعداد کل کانولا', { exact: true }).fill('10');
      await leak.getByLabel('نشتی کانولا', { exact: true }).fill('2');
      if (size !== 5) { await leak.getByLabel('تعداد کل اولتراسونیک', { exact: true }).fill('4'); await leak.getByLabel('نشتی اولتراسونیک', { exact: true }).fill('1'); }
      await page.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click(); await page.locator('[data-personnel-id="PERSON-1"]').click();
      await page.locator('.module-form button[type="submit"]').click();
      await page.waitForFunction(() => (window.__moduleScopePosts || []).some(row => row.moduleName === 'تست نشتی'));
      await page.waitForFunction(() => document.body.innerText.includes('ثبت شد'));
      const submitted = await page.evaluate(() => window.__moduleScopePosts.at(-1));
      assert.deepEqual(submitted.leakTests, [{ part: 'canula', totalCount: 10, leakCount: 2 }, ...(size === 5 ? [] : [{ part: 'ultrasonic', totalCount: 4, leakCount: 1 }])]);
      assert.deepEqual(submitted.defectRows.map(row => row.reason), size === 5 ? ['نشتی کانولا'] : ['نشتی کانولا', 'نشتی اولتراسونیک']);
      assert.equal(submitted.totalCount, size === 5 ? 10 : 14);
      assert.equal(submitted.productName,product);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      evidence.push({ width, size, aliases, submitted });
      await page.screenshot({ path: path.join(directory, `trocar-${size}-${width}.png`), fullPage: true });
    }
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.getByLabel('محصول',{exact:true}).selectOption('تروکار 5');
    const packageProduct=page.getByLabel('محصول بسته‌بندی',{exact:true});
    await packageProduct.selectOption('تروکار 5 دوقلو');
    const packageStage=page.locator('select[name="moduleName"]');
    await packageStage.locator('option[value="بسته بندی سایز 5 دوقلو"]').waitFor({state:'attached'});
    assert.equal(await packageStage.locator('option[value="تست نشتی"]').count(),0);
    await packageStage.selectOption('بسته بندی سایز 5 دوقلو');
    assert.equal(await page.getByLabel('محصول',{exact:true}).inputValue(),'تروکار 5');
    assert.equal(await packageProduct.inputValue(),'تروکار 5 دوقلو');
    await page.locator('#module-total-count').fill('2');
    await page.locator('#module-healthy-count').fill('2');
    await page.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();
    await page.locator('[data-personnel-id="PERSON-1"]').click();
    await page.locator('.module-form button[type="submit"]').click();
    await page.waitForFunction(()=>window.__moduleScopePosts?.some(row=>row.moduleName==='بسته بندی سایز 5 دوقلو'));
    const packingPayload=await page.evaluate(()=>window.__moduleScopePosts.find(row=>row.moduleName==='بسته بندی سایز 5 دوقلو'));
    assert.equal(packingPayload.productName,'تروکار 5 دوقلو');
    await packageProduct.selectOption('');
    await packageStage.locator('option[value="تست نشتی"]').waitFor({state:'attached'});
    assert.equal(await packageStage.locator('option[value="بسته بندی سایز 5 دوقلو"]').count(),0);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('.module-form select:has(option[value="استپلر 60P"])').selectOption('استپلر 60P');
    const control = page.locator('select[name="moduleName"] optgroup[label="ماژول‌های بسته‌بندی"] option[value="کنترل بسته‌بندی"]');
    await control.waitFor({ state: 'attached' }); assert.equal(await control.count(), 1);
    await page.locator('select[name="moduleName"]').selectOption('کنترل بسته‌بندی');
    assert.equal(await page.locator('.module-form').getByText(/این عملیات، تعداد انجام‌شده و نفرـساعت را ثبت می‌کند/).count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    assert.deepEqual(errors, []);
    await page.screenshot({ path: path.join(directory, `stapler-control-${width}.png`), fullPage: true });
    await page.close();
  });
  await writeFile(path.join(directory, 'evidence.json'), JSON.stringify(evidence, null, 2));
});
