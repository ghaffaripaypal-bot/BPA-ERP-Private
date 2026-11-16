import test from'node:test';import assert from'node:assert/strict';import{mkdir}from'node:fs/promises';import{createServer}from'vite';import{fileURLToPath}from'node:url';
const{chromium}=await import('file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
test('warehouse views and inbound choices keep own zero-stock rows without sharing another warehouse balance',{timeout:150000},async t=>{
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/warehouse-scope.html']},server:{host:'127.0.0.1',port:0}});await vite.listen();const server={url:'http://127.0.0.1:'+vite.httpServer.address().port};t.after(()=>vite.close());const b=await chromium.launch({channel:'msedge',headless:true});t.after(()=>b.close());await mkdir('output/assembly49-preview',{recursive:true});
 for(const width of[1440,390]){const p=await b.newPage({viewport:{width,height:1000}}),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(server.url+'/tests/fixtures/warehouse-scope.html',{waitUntil:'commit'});
  await p.locator('[data-section="catalog"]').first().click();await p.getByLabel('انبار فهرست کالا',{exact:true}).waitFor();await p.getByLabel('انبار فهرست کالا',{exact:true}).selectOption('A');
  const rows=p.locator('.warehouse-catalog-panel tbody');await p.getByText('هولدر صفر',{exact:true}).waitFor();assert.ok((await rows.innerText()).includes('ولو آزمایشی'));assert.ok(!(await rows.innerText()).includes('قطعه فقط کلین‌روم'));assert.ok(!(await rows.innerText()).includes('۹۹۹'));
  await p.locator('[data-section="in"]').first().click();await p.locator('select[name="warehouseId"]').selectOption('A');await p.getByRole('button',{name:'انتخاب کالای مرکزی انبار',exact:true}).click();const list=p.getByRole('listbox');assert.ok((await list.innerText()).includes('هولدر صفر'));assert.ok(!(await list.innerText()).includes('قطعه فقط کلین‌روم'));assert.ok(!(await list.innerText()).includes('کالای جدید'));
  await p.getByRole('button',{name:'افزودن کالای جدید از کاتالوگ مرکزی',exact:true}).click();await p.getByRole('button',{name:'انتخاب کالای مرکزی انبار',exact:true}).click();await p.getByRole('listbox').getByText('کالای جدید',{exact:false}).waitFor();assert.deepEqual(errors,[]);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await p.screenshot({path:`output/assembly49-preview/warehouse-${width}.png`});await p.close();
 }
});

test('warehouse settings and the historic PACKING movement only surface their authorized form controls',{timeout:150000},async t=>{
  const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/warehouse-scope.html']},server:{host:'127.0.0.1',port:0,hmr:false,ws:false,watch:{ignored:['**/output/**','**/docs/**','**/.git/**']}}});
  await vite.listen();
  t.after(()=>vite.close());
  const browser=await chromium.launch({channel:'msedge',headless:true});
  t.after(()=>browser.close());
  const p=await browser.newPage();
  const pageErrors=[];
  p.on('pageerror',error=>pageErrors.push(error.message));
  p.on('response',response=>{if(response.status()>=400)pageErrors.push(String(response.status())+' '+new URL(response.url()).pathname);});
  await p.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/warehouse-scope.html?scoped=1',{waitUntil:'commit'});
  await p.locator('#root nav [data-section="define"]').waitFor({timeout:75000}).catch(error=>{
    throw Error(pageErrors.join('\n'),{cause:error});
  });
  const section=s=>p.locator(`nav [data-section="${s}"]`).first().click();
  await section('define');
  const mine=p.getByRole('row').filter({hasText:'مونتاژ آزمایشی'});
  const outside=p.getByRole('row').filter({hasText:'کلین‌روم آزمایشی'});
  assert.equal(await mine.getByRole('button',{name:'انتخاب / ویرایش'}).isEnabled(),true);
  assert.equal(await outside.getByRole('button',{name:'انتخاب / ویرایش'}).isEnabled(),false);
  assert.equal(await mine.getByRole('button',{name:'بایگانی'}).count(),0);
  await section('in');
  const ware=p.locator('select[name="warehouseId"]');
  await ware.locator('option[value="P"]').waitFor({state:'attached'});
  assert.equal(await ware.locator('option[value="B"]').count(),0);
  await section('return');
  await ware.locator('option[value="P"]').waitFor({state:'attached'});
  assert.equal(await ware.locator('option[value="B"]').count(),0);
  await section('access');
  const access=p.locator('.warehouse-access-picker select');
  const addGrant=p.getByRole('button',{name:'افزودن دسترسی'});
  await access.selectOption('A');
  await addGrant.waitFor();
  await access.selectOption('P');
  await addGrant.waitFor();
  const peer=p.getByRole('row').filter({hasText:'همکار آزمایشی'});
  await peer.getByRole('button',{name:'ویرایش',exact:true}).waitFor();
  assert.equal(await peer.getByRole('button',{name:'لغو دسترسی'}).count(),0);
  await access.selectOption('B');
  await addGrant.waitFor({state:'detached'});
});
