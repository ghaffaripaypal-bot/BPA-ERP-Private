import {mkdir} from 'node:fs/promises';import test from 'node:test';import assert from 'node:assert/strict';import {createServer}from'vite';import{fileURLToPath}from'node:url';
const{chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
test('actual WarehouseView pooled cap, Lot, refresh, unknown fallback and stale API409 at desktop/mobile',{timeout:180000},async t=>{
 await mkdir('output/warehouse-netfree-promoted',{recursive:true});
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:'output/warehouse-netfree-promoted/vite-cache',configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/warehouse-netfree.html']},server:{host:'127.0.0.1',port:0,watch:null}});await vite.listen();t.after(()=>vite.close());const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 for(const width of[1440,390]){const p=await browser.newPage({viewport:{width,height:1000}});const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/warehouse-netfree.html');await p.locator('select[name="warehouseId"]').selectOption('A');await p.locator('select[name="itemId"]').selectOption('I1');const q=p.locator('input[name="quantity"]'),help=p.locator('#movement-quantity-help'),submit=q.locator('xpath=ancestor::form').locator('button[type="submit"]');assert.equal(await q.getAttribute('max'),'2');assert.match(await help.innerText(),/فیزیکی.*۳.*رزرو.*۸.*آزاد.*۲.*حداکثر.*۲/);await q.fill('۳');assert.ok(await submit.isDisabled());assert.match(await p.locator('#movement-quantity-error').innerText(),/رزرو/);await q.fill('۱٫۵');assert.ok(await submit.isEnabled());await p.locator('select[name="outboundLotItemId"]').selectOption('I2');assert.equal(await q.getAttribute('max'),'2');assert.match(await help.innerText(),/فیزیکی.*۷.*LOT-B/);await p.screenshot({path:`output/warehouse-netfree-promoted/known-${width}.png`,fullPage:true});
 await p.locator('#refresh-fixture').click();assert.equal(await q.getAttribute('max'),'1');assert.ok(await submit.isDisabled());await q.fill('۰٫۵');await submit.click();await p.getByText('رزرو تازه؛ موجودی آزاد کافی نیست.',{exact:true}).waitFor();assert.equal(await p.evaluate(()=>window.__posts),1);assert.equal(await q.inputValue(),'۰٫۵');await p.locator('#unknown-fixture').click();assert.equal(await q.getAttribute('max'),'7');assert.match(await help.innerText(),/نامشخص.*واحد مرجع/);await q.fill('۸');assert.ok(await submit.isDisabled());await q.fill('۳');assert.ok(await submit.isEnabled());await p.screenshot({path:`output/warehouse-netfree-promoted/unknown-${width}.png`,fullPage:true});await p.reload();await p.locator('select[name="warehouseId"]').selectOption('B');await p.locator('select[name="itemId"]').selectOption('I3');assert.equal(await q.getAttribute('max'),'9');assert.match(await help.innerText(),/LOT-C.*رزرو.*۰.*آزاد.*۹/);assert.deepEqual(errors,[]);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await p.close();}
});

test('coded outbound conflict reloads the same stock once and keeps the entered quantity',{timeout:180000},async t=>{
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:'output/warehouse-netfree-promoted/conflict-vite-cache',configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/warehouse-netfree.html']},server:{host:'127.0.0.1',port:0,watch:null}});
 await vite.listen();
 t.after(()=>vite.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
 t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}});
  await page.addInitScript(()=>{Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.__copiedDiagnostic=value;}}});window.__movementConflict={code:'STOCK_TRANSACTION_CONFLICT',error:'موجودی آزاد یا رزرو انبار هم‌زمان تغییر کرده است؛ ماندهٔ فعلی را بررسی کنید.'};});
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/warehouse-netfree.html');
  await page.locator('select[name="warehouseId"]').selectOption('A');
  await page.locator('select[name="itemId"]').selectOption('I1');
  const quantity=page.locator('input[name="quantity"]'), submit=quantity.locator('xpath=ancestor::form').locator('button[type="submit"]');
  assert.equal(await quantity.getAttribute('max'),'2');
  await quantity.fill('۰٫۵');
  await submit.click();
  await page.getByText(/موجودی انبار تازه شد/).waitFor();
  await page.getByText('bf73771f-1799-4e4e-ac69-88179ca92db0',{exact:true}).waitFor({timeout:2000});
  await page.getByRole('button',{name:'کپی شناسه',exact:true}).click();
  await page.getByRole('button',{name:'کپی شد',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__copiedDiagnostic),'bf73771f-1799-4e4e-ac69-88179ca92db0');
  assert.equal(await quantity.getAttribute('max'),'0.25');
  assert.equal(await quantity.inputValue(),'۰٫۵');
  assert.ok(await submit.isDisabled(),'stale quantity must be compared with the fresh cap');
  assert.deepEqual(await page.evaluate(()=>[window.__posts,window.__stockReads]),[1,1]);
  await page.close();
 }
});
