import '../scripts/browser-test-runtime.mjs';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE);
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const profileParent=path.resolve(root,'output/purchase05-receipts/ui/audit-profiles');
test('assigned buyer writes and reopens the exact discrepancy on desktop and mobile', {timeout:120000}, async t=>{
 const server=await createServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),
  css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,hmr:false},optimizeDeps:{entries:['tests/fixtures/purchase-receipt.html']}});
 t.after(()=>server.close());await server.listen();
 const url='http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/purchase-receipt.html';
 const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url+'?mode=discrepancy');
  const first=page.locator('[data-receipt-id=R1] [data-discrepancy-line=LINE-A]');
  const second=page.locator('[data-receipt-id=R2] [data-discrepancy-line=LINE-A]');
  await first.getByText('کم‌دریافتی: ۰.۲ عدد').waitFor();
  await second.getByText('بیش‌دریافتی: ۰.۱ عدد').waitFor();
  assert.match(await second.innerText(),/خرید: ۰\.۳ عدد · این رسید: ۰\.۳ عدد · جمع دریافت تا این رسید: ۰\.۴ عدد/);
  const dialog=page.getByRole('dialog',{name:'توضیحات مغایرت تحویل'});
  const edit=async(row,receiptNo,text,original='')=>{
   await row.getByRole('button',{name:original?'ویرایش توضیحات':'افزودن توضیحات'}).click();
   await dialog.getByText(receiptNo,{exact:false}).waitFor();
   const field=dialog.getByRole('textbox',{name:'توضیحات'});
   assert.equal(await field.inputValue(),original);
   const bounds=await field.boundingBox();
   assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=width);
   await field.fill(text);
   await dialog.getByRole('button',{name:'ثبت توضیحات'}).click();
   await row.getByText(text,{exact:true}).waitFor();
  };
  await edit(first,'RCPT-LOCAL-1','باقی سفارش در راه است.');
  await edit(second,'RCPT-LOCAL-2','مقدار اضافه بررسی شد.');
  await edit(first,'RCPT-LOCAL-1','باقی سفارش پیگیری شد.','باقی سفارش در راه است.');
  assert.deepEqual(await page.evaluate(()=>window.__payloads.map(({receiptId,lineId,revision})=>[receiptId,lineId,revision])),
   [['R1','LINE-A',0],['R2','LINE-A',0],['R1','LINE-A',1]]);
  await page.reload();
  await first.getByText('باقی سفارش پیگیری شد.',{exact:true}).waitFor();
  await second.getByText('مقدار اضافه بررسی شد.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'بستن جزئیات و بازگشت به فهرست'}).click();
  const archived=page.locator('.purchase-archive tbody tr').filter({hasText:'DRK-LOCAL-PUR05'});
  const open=archived.getByRole('button',{name:'مشاهده جزئیات',exact:true});
  if(!await open.isVisible())await archived.getByRole('button',{name:'نمایش جزئیات',exact:true}).click();
  await open.click();
  await first.getByText('باقی سفارش پیگیری شد.',{exact:true}).waitFor();
  await second.getByText('مقدار اضافه بررسی شد.',{exact:true}).waitFor();
  const drawer=page.locator('.detail-drawer');
  assert.ok(await drawer.evaluate(element=>element.scrollWidth<=element.clientWidth+1));
  await page.goto(url+'?mode=discrepancy-other');
  await page.locator('[data-receipt-id=R1]').waitFor();
  assert.equal(await page.locator('[data-discrepancy-line]').count(),0);
  assert.equal(await page.getByText('باقی سفارش پیگیری شد.',{exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  await page.close();
 }
});

test('mixed purchase hides Lot only for the consumables line on desktop and mobile',{timeout:120000},async t=>{
 const server=await createServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),
  css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,hmr:false},optimizeDeps:{entries:['tests/fixtures/purchase-receipt.html']}});
 t.after(()=>server.close());await server.listen();
 const url='http://127.0.0.1:'+server.httpServer.address().port;
 const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.goto(url+'/tests/fixtures/purchase-receipt.html?mode=consumables');
  await page.locator('.purchase-table').getByRole('button',{name:'تحویل انبار',exact:true}).click();
  const guidance=page.getByRole('region',{name:'مراحل درخواست خرید'}).locator('.form-hint');
  const hint=await guidance.textContent();
  assert.match(hint,/دریافت اقلام انبار مصرفی بدون Lot \/ پارت ثبت می‌شود/);
  assert.match(hint,/برای اقلام سایر انبارها، وارد کردن Lot \/ پارت الزامی است/);
  const editor=page.locator('.purchase-receipt-editor');
  assert.equal(await editor.locator('[name=receiptLot_0]').count(),0);
  await editor.locator('[name=receiptLot_1]').waitFor();
  await editor.getByRole('button',{name:'ثبت این دریافت',exact:true}).click();
  await editor.getByRole('alert').getByText(/Lot/).waitFor();
  assert.equal(await page.evaluate(()=>window.__payloads.length),0);
  await editor.locator('[name=receiptLot_1]').fill('RAW-LOT');
  await editor.getByRole('button',{name:'ثبت این دریافت',exact:true}).click();
  await page.waitForFunction(()=>window.__payloads.length===1);
  const lines=await page.evaluate(()=>window.__payloads[0].receiptLines.map(row=>[row.lineId,row.lotNumber,row.quantity]));
  assert.equal(await page.evaluate(()=>Object.hasOwn(window.__payloads[0],'invoiceNo')),false);
  assert.deepEqual(lines,[['LINE-A','',0.3],['legacy:1','RAW-LOT',2]]);
  await page.close();
 }
});
test('actual purchase receipt editor, partial refresh, trace and recovery at 1440 and 390',{timeout:180000},async t=>{
 const out=path.join(root,'output/purchase05-receipts/ui');await mkdir(out,{recursive:true});
 const cacheDir=await mkdtemp(path.join(tmpdir(),'bpa-purchase-receipt-cache-'));
 console.log('creating fixture server');const server=await createServer({root,cacheDir,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,hmr:false,watch:{ignored:candidate=>{const resolved=path.resolve(candidate);return resolved===profileParent||resolved.startsWith(profileParent+path.sep);}}}});
 console.log('fixture server created');t.after(async()=>{await server.close();if(path.dirname(path.resolve(cacheDir))!==path.resolve(tmpdir())||!path.basename(cacheDir).startsWith('bpa-purchase-receipt-cache-'))throw Error('Unsafe cleanup');await rm(cacheDir,{recursive:true,force:true});});await server.listen();console.log('fixture listening');const url='http://127.0.0.1:'+server.httpServer.address().port;
 console.log('launching browser');const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 console.log('browser launched');const page=await browser.newPage({viewport:{width:1440,height:900},timezoneId:'Pacific/Honolulu'}),errors=[];page.on('pageerror',e=>errors.push(e.message));let discard='cancel';page.on('dialog',dialog=>discard==='confirm'?dialog.accept():dialog.dismiss());
 console.log('page created');try{
 const js=s=>page.evaluate(s),wait=(s)=>page.waitForFunction(s,undefined,{timeout:30000});
 const set=async(selector,value)=>{await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);};
 const navigate=async mode=>{console.log('navigate',mode);await page.goto(`${url}/tests/fixtures/purchase-receipt.html?mode=${mode}`,{waitUntil:'commit'});console.log('committed',mode);try{await page.waitForFunction("document.body.innerText.includes('DRK-LOCAL-PUR05')",undefined,{timeout:60000});}catch(e){console.log('BROWSER FAILURE',await page.locator('body').innerText(),errors);throw e;}};
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});await navigate('guard');
  const openEditor=async()=>{await page.locator('.purchase-table').getByRole('button',{name:'تحویل انبار',exact:true}).click();await page.locator('.purchase-receipt-editor').waitFor();};
  await openEditor();await page.locator('.detail-drawer-head button').click();assert.equal(await page.locator('.purchase-receipt-editor').count(),0);assert.equal(await js('window.__confirmations.length'),0);
  await openEditor();await page.locator('[name=receiptQuantity_0]').fill('0.1');await page.locator('[name=receiptLot_0]').fill('UNSAVED-LOT');await wait("document.querySelector('.purchase-receipt-editor').dataset.bpaUnsaved==='true'",'actual dirty hook');
  for(const close of ['escape','backdrop','button','editor-cancel']){
   const before=await js('window.__confirmations.length');
   if(close==='escape')await page.keyboard.press('Escape');
   else if(close==='backdrop')await js("document.querySelector('.detail-drawer-backdrop').click()");
   else if(close==='button')await page.locator('.detail-drawer-head button').click();
   else await page.getByRole('button',{name:'انصراف از دریافت',exact:true}).click();
   assert.equal(await page.locator('.purchase-receipt-editor').count(),1,close+' cancellation must retain actual form');
   assert.equal(await page.locator('[name=receiptQuantity_0]').inputValue(),'0.1');assert.equal(await page.locator('[name=receiptLot_0]').inputValue(),'UNSAVED-LOT');assert.equal(await js('window.__confirmations.length'),before+1);assert.equal(await js('document.body.dataset.posts'),'0');
  }
  await page.locator('.purchase-receipt-editor').screenshot({path:path.join(out,'round1',`draft-preserved-${width}.png`)});
  discard='confirm';await page.keyboard.press('Escape');await page.locator('.detail-drawer').waitFor({state:'detached'});assert.equal(await js('document.body.dataset.posts'),'0');discard='cancel';
  await openEditor();assert.equal(await page.locator('[name=receiptQuantity_0]').inputValue(),'0.3');assert.equal(await page.locator('[name=receiptLot_0]').inputValue(),'');await page.locator('[name=receiptQuantity_0]').fill('0.2');await page.locator('[name=receiptLot_0]').fill('DISCARD-EDITOR-ONLY');discard='confirm';await page.getByRole('button',{name:'انصراف از دریافت',exact:true}).click();await page.locator('.purchase-receipt-editor').waitFor({state:'detached'});assert.equal(await page.locator('.detail-drawer').count(),1);assert.equal(await js('document.body.dataset.posts'),'0');discard='cancel';const pristineAfterDiscard=await js('window.__confirmations.length');await page.locator('.detail-drawer-head button').click();assert.equal(await js('window.__confirmations.length'),pristineAfterDiscard);
  await navigate('guard-failure');await openEditor();await page.locator('[name=receiptQuantity_0]').fill('0.1');await page.locator('[name=receiptQuantity_1]').fill('0');await page.locator('[name=receiptLot_0]').fill('FAILED-LOT');await page.locator('.purchase-receipt-editor button[type=submit]').click();await wait("document.body.innerText.includes('دریافت آزمایشی رد شد')",'rejected commit');
  assert.equal(await page.locator('[name=receiptQuantity_0]').inputValue(),'0.1');assert.equal(await page.locator('[name=receiptLot_0]').inputValue(),'FAILED-LOT');assert.equal(await js("document.querySelector('.purchase-receipt-editor').dataset.bpaUnsaved"),'true');assert.equal(await js('window.__savedReceipts.length'),0);
  await page.locator('.purchase-receipt-editor').screenshot({path:path.join(out,'round1',`failed-draft-${width}.png`)});await page.locator('[name=receiptQuantity_0]').focus();await page.keyboard.press('Escape');assert.equal(await page.locator('.purchase-receipt-editor').count(),1);assert.equal(await js('document.body.dataset.posts'),'1');discard='confirm';await page.locator('[name=receiptQuantity_0]').focus();await page.keyboard.press('Escape');await page.locator('.detail-drawer').waitFor({state:'detached'});discard='cancel';
  await navigate('receive');
  await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='تحویل انبار').click()");
  await wait("document.querySelector('[name=receiptQuantity_0]')!==null",'real quantity editor');console.log('editor mounted',width);await page.evaluate(()=>document.fonts.ready);assert.match(await js("getComputedStyle(document.querySelector('.purchase-receipt-editor')).fontFamily"),/BPA-Vazir/);assert.equal(await js("document.fonts.check('14px BPA-Vazir')"),true);await page.locator('.purchase-receipt-editor').screenshot({path:path.join(out,`editor-${width}.png`)});
  const invoice = page.getByRole('textbox',{name:'شماره فاکتور/قبض',exact:true});
  assert.equal(await invoice.count(),1);
  assert.equal(await invoice.getAttribute('required'),null);
  await invoice.fill('00127-A');
  assert.equal(await js("document.querySelector('[name=receiptQuantity_0]').value"),'0.3');
  assert.equal(await js("document.querySelector('[name=receiptQuantity_1]').value"),'2');
  await set('[name=receiptQuantity_0]','0');await set('[name=receiptQuantity_1]','0');
  await js("document.querySelector('.purchase-receipt-editor button[type=submit]').click()");await wait("document.querySelector('.purchase-receipt-editor [role=alert]')!==null",'all-zero rejection');assert.equal(await js('document.body.dataset.posts'),'0');
  await set('[name=receiptQuantity_0]','0.1');await js("document.querySelector('.purchase-receipt-editor button[type=submit]').click()");await wait("document.querySelector('.purchase-receipt-editor [role=alert]').textContent.includes('Lot')",'required positive lot');assert.equal(await js('document.body.dataset.posts'),'0');
  await set('[name=receiptLot_0]','LOT-FIRST');await js("document.querySelector('.purchase-receipt-editor button[type=submit]').click()");
  await wait("document.querySelector('.purchase-receipt-trace')?.textContent.includes('MOV-1-0')",'immutable first receipt');console.log('first receipt',width);assert.deepEqual(await js('window.__savedReceipts'),[{dirty:'false'}]);assert.equal(await js("document.querySelector('[data-receipt-id=R1]').textContent.includes('۱۱:۳۰:۰۰')"),true);await page.locator('[data-receipt-id=R1]').screenshot({path:path.join(out,`first-receipt-${width}.png`)});
  assert.deepEqual(await js('window.__payloads[0].receiptLines'),[{lineId:'LINE-A',quantity:.1,lotNumber:'LOT-FIRST'},{lineId:'legacy:1',quantity:0,lotNumber:''}]);
  assert.equal(await js('window.__payloads[0].invoiceNo'),'00127-A');
  await page.locator('[data-receipt-id=R1]').getByText('00127-A',{exact:true}).waitFor();
  assert.match(await page.locator('[data-receipt-id=R1]').textContent(), /شماره فاکتور\/قبض 00127-A/u);
  assert.equal(await js("document.body.innerText.includes('دریافت بخشی')"),true);
  await page.getByRole('button',{name:'اعلام تحویل‌نشدن مانده'}).click();
  await wait("window.__lastReported?.id==='LOCAL-P'",'explicit report without a new receipt');
  assert.equal(await js('document.body.dataset.posts'),'1');
  await js("[...document.querySelectorAll('button')].find(b=>b.textContent==='فهرست قدیمی').click()");assert.equal(await js("document.querySelector('.purchase-receipt-trace').textContent.includes('MOV-1-0')"),true);
  await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='دریافت مانده').click()");await wait("document.querySelector('[name=receiptQuantity_0]')?.value==='0.2'",'exact remaining prefill');
  assert.equal(await invoice.inputValue(),'');
  await invoice.fill('۰۰۲۳/ب');
  await set('[name=receiptQuantity_0]','0.4');await wait("document.querySelector('.purchase-receipt-editor').textContent.includes('مازاد این دریافت: ۰.۲')",'visible exact overage');
  await set('[name=receiptQuantity_0]','-0.2');await set('[name=receiptLot_0]','LOT-SECOND');await set('[name=receiptLot_1]','LOT-B');await js("document.querySelector('.purchase-receipt-editor button[type=submit]').click()");await wait("document.querySelector('.purchase-receipt-editor [role=alert]')!==null",'negative rejection');assert.equal(await js('document.body.dataset.posts'),'1');
  await set('[name=receiptQuantity_0]','0.2');await js("document.querySelector('.purchase-receipt-editor button[type=submit]').click()");await wait("document.querySelector('.purchase-receipt-trace')?.textContent.includes('MOV-2-1')",'full receipt');console.log('full receipt',width);await page.locator('[data-receipt-id=R2]').screenshot({path:path.join(out,`full-receipt-${width}.png`)});
  assert.equal(await js('document.body.dataset.posts'),'2');assert.equal(await js("document.querySelector('.purchase-detail').textContent.includes('تحویل انبار')"),true);assert.equal(await js("document.querySelector('.purchase-receipt-editor')===null"),true);
  assert.equal(await js('window.__payloads[1].invoiceNo'),'۰۰۲۳/ب');
  await page.locator('[data-receipt-id=R1]').getByText('00127-A',{exact:true}).waitFor();
  await page.locator('[data-receipt-id=R2]').getByText('۰۰۲۳/ب',{exact:true}).waitFor();
  assert.equal(await js("document.querySelector('.purchase-receipt-trace').textContent.includes('PHYS-1-0')"),true);
  await page.screenshot({path:path.join(out,`receipt-${width}.png`),fullPage:true});
  assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);
  await page.emulateMedia({media:'print'});assert.equal(await js("[...document.querySelectorAll('.operation-feedback')].every(row=>getComputedStyle(row).display==='none')"),true);assert.equal(await js("getComputedStyle(document.querySelector('.purchase-receipt-trace')).display!=='none'"),true);await page.locator('.purchase-receipt-trace').screenshot({path:path.join(out,`print-trace-${width}.png`)});await page.emulateMedia({media:'screen'});
  const confirmsBeforeSavedClose=await js('window.__confirmations.length');await page.locator('.detail-drawer-head button').click();assert.equal(await js('window.__confirmations.length'),confirmsBeforeSavedClose);
  await navigate('legacy');await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='مشاهده جزئیات').click()");await wait("document.body.innerText.includes('فاقد پیوند')",'honest legacy');assert.equal(await js("document.querySelectorAll('.purchase-receipt-trace article').length"),0);
  await navigate('invalid');await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='تحویل انبار').click()");await wait("document.body.innerText.includes('قابل خواندن نیستند')",'malformed guard');assert.equal(await js("document.querySelector('.purchase-receipt-editor')===null"),true);assert.equal(await js('document.body.dataset.posts'),'0');
  await navigate('recovery');await wait("document.querySelector('.operation-recovery button.primary')!==null",'pending operation');await js("document.querySelector('.operation-recovery button.primary').click()");await wait("document.querySelector('.purchase-receipt-trace [data-receipt-id=R1][data-selected=true]')!==null",'exact recovered original receipt');
  assert.equal(await js("document.querySelector('.purchase-receipt-trace [data-receipt-id=R2]').dataset.selected"),'false');
  await page.locator('[data-receipt-id=R1]').screenshot({path:path.join(out,`recovered-receipt-${width}.png`)});
  await navigate('trace&purchaseMovementId=MOV-1-0');await wait("document.querySelector('[data-receipt-id=R1][data-selected=true]')!==null",'exact movement deep link');
  await page.locator('[data-receipt-id=R1]').getByText('00127-A',{exact:true}).waitFor();
  await page.locator('[data-receipt-id=R2]').getByText('۰۰۲۳/ب',{exact:true}).waitFor();
 }
 }catch(error){console.log('BROWSER ASSERTION',String(error),'ERRORS',errors,'BODY',await page.locator('body').innerText());throw error;}
 assert.deepEqual(errors,[]);
});
