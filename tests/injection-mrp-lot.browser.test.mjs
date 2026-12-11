import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BPA_BROWSER_ORIGIN||'http://127.0.0.1:4185';

async function captureRequestNotesEvidence(page,width,evidence,before){
 await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?correction&notes-demo&mode=injection');
 const row=page.getByRole('row').filter({hasText:'MR-DEMO-PENDING'});
 const approve=row.getByRole('button',{name:'تأیید وزن',exact:true});
 await approve.waitFor();
 if(!before)await row.getByText('مواد این بچ را جدا تحویل دهید.',{exact:false}).waitFor();
 await row.getByText('مواد آزمون',{exact:true}).scrollIntoViewIfNeeded();
 await page.screenshot({animations:'disabled',path:evidence+'/'+(before?'before':'after')+'-requests-'+width+'.png'});
 if(before)return;
 await approve.click();
 const approval=page.getByRole('dialog',{name:'تأیید وزن درخواست مواد'});
 await approval.screenshot({animations:'disabled',path:evidence+'/after-approval-'+width+'.png'});
 await approval.getByRole('button',{name:'بستن',exact:true}).click();
 await page.getByRole('row').filter({hasText:'MR-TEST'}).getByRole('button',{name:'ثبت تحویل',exact:true}).click();
 await page.getByRole('dialog',{name:'تحویل واقعی مواد و رنگ'}).screenshot({animations:'disabled',path:evidence+'/after-delivery-'+width+'.png'});
}

for (const width of [1440,390]) test('warehouse sees saved request notes on the row, before approval, and during delivery at '+width, async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width,height:950}});
  const evidence=process.env.BPA_MATERIAL_NOTES_EVIDENCE;
  const before=Boolean(process.env.BPA_MATERIAL_NOTES_BASELINE);
  if(evidence)await captureRequestNotesEvidence(page,width,evidence,before);
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?correction&notes&mode=injection');
  const pending=page.getByRole('row').filter({hasText:'MR-DEMO-PENDING'});
  const legacy=page.getByRole('row').filter({hasText:'MR-DEMO-LEGACY'});
  const approve=pending.getByRole('button',{name:'تأیید وزن',exact:true});
  await approve.waitFor();
  const visibleNotes=pending.locator('.injection-request-notes');
  await visibleNotes.waitFor({timeout:4000});
  assert.match(await visibleNotes.textContent(),/توضیحات درخواست/);
  const body=visibleNotes.locator('bdi');
  assert.match(await body.textContent(),/توضیح برای انبار\n<b>بستهٔ جداگانه<\/b>\n/);
  assert.equal(await body.locator('b').count(),0,'request text is rendered literally');
  assert.equal(await body.evaluate(node=>getComputedStyle(node).whiteSpace),'pre-wrap');
  assert.equal(await body.evaluate(node=>getComputedStyle(node).overflowWrap),'anywhere');
  assert.ok(await visibleNotes.evaluate(node=>node.getBoundingClientRect().width>=Math.min(160,innerWidth*.43)),'the scrollable table gives the note room to read');
  assert.equal(await legacy.locator('.injection-request-notes').count(),0,'missing note stays absent');
  assert.equal(await pending.getByRole('button',{name:'لغو درخواست',exact:true}).count(),0,'warehouse cannot cancel someone else’s request');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await approve.click();
  const approval=page.getByRole('dialog',{name:'تأیید وزن درخواست مواد'});
  await approval.locator('.injection-request-notes').getByText(/نمونهٔ توضیح برای انبار/).waitFor();
  await approval.getByRole('button',{name:'بستن',exact:true}).click();
  const current=page.getByRole('row').filter({hasText:'MR-TEST'});
  await current.getByRole('button',{name:'ثبت تحویل',exact:true}).click();
  const delivery=page.getByRole('dialog',{name:'تحویل واقعی مواد و رنگ'});
  await delivery.locator('.injection-request-notes').getByText(/نمونهٔ توضیح برای انبار/).waitFor();
  assert.equal((await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST'))).length,0);
 }finally{await browser.close();}
});

for (const width of [1440,390]) test('daily material correction and requested color weight are visible on the real forms at '+width,async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width,height:1000}});
  const root=base+'/tests/fixtures/injection-mrp-lot.html?correction&mode=';
  const table=page.locator('.injection-material-panel .responsive-table');
  await page.goto(root+'request');
  const own=table.getByRole('row').filter({hasText:'MR-DEMO-OWN'});
  const foreign=table.getByRole('row').filter({hasText:'MR-DEMO-FOREIGN'});
  await table.getByRole('button',{name:'ویرایش',exact:true}).waitFor();
  assert.equal(await foreign.getByRole('button').count(),0);
  assert.equal(await table.getByRole('row').filter({hasText:'MR-OLD'}).getByRole('button').count(),0);
  const evidence=process.env.BPA_MATERIAL_EVIDENCE;
  if(evidence&&width===1440)await table.screenshot({path:evidence+'/04-after-request-actions.png'});
  const materialForm=page.locator('.injection-material-panel form.warehouse-form:visible');
  await materialForm.locator('[name=notes]').fill('پیش‌نویس درخواست تازه');
  await own.getByRole('button',{name:'ویرایش',exact:true}).click();
  await page.getByRole('heading',{name:/ویرایش درخواست MR-DEMO-OWN/}).waitFor();
  assert.equal(await materialForm.locator('[name=requestedKg]').inputValue(),'۵');
  assert.equal(await materialForm.locator('[name=colorWeightGrams]').inputValue(),'۱۲۵٫۵');
  await materialForm.locator('[name=moldCode]').selectOption({index:1});
  await materialForm.locator('[name=requestedKg]').fill('۱۰');
  await materialForm.locator('[name=notes]').fill('اصلاح آزمایشی');
  if(evidence&&width===1440)await materialForm.screenshot({path:evidence+'/05-after-request-editor.png'});
  await materialForm.getByRole('button',{name:'ذخیره اصلاحات',exact:true}).click();
  await page.getByRole('status').filter({hasText:'MR-DEMO-OWN اصلاح شد.'}).waitFor();
  assert.equal(await materialForm.locator('[name=notes]').inputValue(),'پیش‌نویس درخواست تازه');
  const edited=await page.evaluate(()=>window.__warehouseCalls.find(call=>call.payload?.action==='edit-request').payload);
  assert.equal(edited.requestedKg,'10');
  assert.equal(edited.colorWeightGrams,'125.5');
  assert.equal(edited.notes,'اصلاح آزمایشی');
  assert.equal(edited.requestRevision,'initial');
  await own.getByRole('button',{name:'لغو درخواست',exact:true}).click();
  const cancel=page.getByRole('dialog',{name:'لغو درخواست مواد'});
  await cancel.getByLabel('علت لغو').fill('درخواست تکراری آزمایشی');
  await cancel.getByRole('button',{name:'لغو درخواست',exact:true}).click();
  await own.getByText('درخواست لغوشده',{exact:true}).waitFor();
  assert.equal(await own.getByRole('button').count(),0);
  const cancelled=await page.evaluate(()=>window.__warehouseCalls.find(call=>call.payload?.action==='cancel-request').payload);
  assert.equal(cancelled.requestRevision,'second');
  assert.equal(cancelled.reason,'درخواست تکراری آزمایشی');
  if(evidence&&width===1440)await table.screenshot({path:evidence+'/06-after-cancelled-request.png'});

  await page.goto(root+'injection');
  const current=table.getByRole('row').filter({hasText:'MR-TEST'});
  await current.getByText('وزن رنگ درخواستی: ۱۲۵٫۵ گرم',{exact:true}).waitFor();
  assert.equal(await current.getByText('۲٫۵۱٪',{exact:true}).count(),1);
  const legacy=table.getByRole('row').filter({hasText:'MR-DEMO-LEGACY'});
  assert.equal(await legacy.getByText('وزن رنگ درخواستی: ثبت نشده',{exact:true}).count(),1);
  assert.equal(await legacy.getByText('۳٪',{exact:true}).count(),1);
  if(evidence&&width===1440)await table.screenshot({path:evidence+'/07-after-request-color.png'});
  await current.getByRole('button',{name:'ثبت تحویل',exact:true}).click();
  const delivery=page.getByRole('dialog',{name:'تحویل واقعی مواد و رنگ'});
  await delivery.getByText('وزن رنگ درخواستی: ۱۲۵٫۵ گرم · ۲٫۵۱٪',{exact:true}).waitFor();
  assert.equal(await delivery.getByLabel('رنگ تحویلی (گرم)',{exact:true}).inputValue(),'');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(evidence)await delivery.screenshot({path:evidence+'/08-after-delivery-color-'+width+'.png'});
 }finally{await browser.close();}
});
await mkdir(new URL('../output/warehouse-qc-20261022/',import.meta.url),{recursive:true});
for(const width of [1440,390])test('actual page delivery, scoped MRP and exact selected LOT '+width,async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?mode=injection');
  await page.getByText('رنگ تحویلی: نامشخص',{exact:true}).first().waitFor();
  await page.getByRole('button',{name:'ثبت تحویل',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'تحویل واقعی مواد و رنگ'});
  await dialog.getByLabel('مواد تحویلی (کیلوگرم)',{exact:true}).fill('2.5');
  await dialog.getByLabel('رنگ تحویلی (گرم)',{exact:true}).fill('125');
  assert.equal(await dialog.locator('select[name="colorItemId"]').inputValue(),'');
  await dialog.getByRole('button',{name:'ثبت تحویل واقعی',exact:true}).click();
  assert.equal((await page.evaluate(()=>window.__warehouseCalls.filter(c=>c.method==='POST'))).length,0,'color must select actual stock before submission');
  await dialog.getByLabel('موجودی واقعی رنگ / Lot',{exact:true}).selectOption('color');
  await dialog.getByLabel('نرم‌کننده تحویلی (گرم)',{exact:true}).fill('75');
  const softeners=dialog.getByLabel('موجودی واقعی نرم‌کننده / Lot',{exact:true});
  assert.deepEqual(await softeners.locator('option').evaluateAll(options=>options.map(o=>o.value)),['','softener']);
  await softeners.selectOption('softener');
  await dialog.getByRole('button',{name:'ثبت تحویل واقعی',exact:true}).click();
  await dialog.getByText('قطع ارتباط آزمایشی پس از ثبت؛ دوباره تلاش کنید.',{exact:true}).waitFor();
  assert.equal(await dialog.getByLabel('مواد تحویلی (کیلوگرم)',{exact:true}).isDisabled(),true);
  await dialog.getByRole('button',{name:'تلاش مجدد همان تحویل',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  const deliveries=await page.evaluate(()=>window.__warehouseCalls.filter(c=>c.method==='POST'));
  assert.equal(deliveries.length,2);assert.equal(deliveries[0].key,deliveries[1].key);assert.ok(deliveries[0].key);assert.deepEqual(deliveries[0].payload,deliveries[1].payload);assert.equal(deliveries[0].payload.deliveredColorGrams,'125');assert.equal(deliveries[0].payload.colorItemId,'color');
  assert.equal(deliveries[0].payload.deliveredSoftenerGrams,'75');assert.equal(deliveries[0].payload.softenerItemId,'softener');
  await page.getByText(/نرم‌کننده تحویلی:.*۷۵.*گرم.*S1/).waitFor();
  await page.getByText(/رنگ تحویلی:.*۱۲۵.*گرم/).waitFor();assert.equal(await page.getByText('رنگ تحویلی: نامشخص',{exact:true}).count(),1);
  await page.screenshot({path:fileURLToPath(new URL('../output/warehouse-qc-20261022/injection-delivery-'+width+'.png',import.meta.url)),fullPage:true});
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?mode=mrp');
  await page.getByText('دریافت آزمایشی ناموفق؛ تلاش مجدد کنید.',{exact:false}).waitFor();
  await page.getByRole('button',{name:'تلاش مجدد دریافت کسری مواد',exact:true}).click();
  await page.getByRole('heading',{name:'کسری مواد و پیشنهاد خرید',exact:true}).waitFor();
  await page.getByText('نامشخص کسری',{exact:true}).last().waitFor();
  const mrpCalls=await page.evaluate(()=>window.__warehouseCalls.map(c=>c.url));assert.ok(mrpCalls.every(u=>u==='/api/material-needs'),JSON.stringify(mrpCalls));
  await page.getByText('این حساب فقط موجودی انبارهای مجاز خود را می‌بیند',{exact:false}).waitFor();
  await page.screenshot({path:fileURLToPath(new URL('../output/warehouse-qc-20261022/mrp-'+width+'.png',import.meta.url)),fullPage:true});
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?mode=lot');
  await page.locator('select[name="warehouseId"]').selectOption('raw');
  await page.locator('select[name="itemId"]').selectOption('stock-a');
  const lot=page.locator('.warehouse-movement-form select[name="outboundLotItemId"]');assert.equal(await lot.isDisabled(),false);
  assert.equal(await lot.locator('option').filter({hasText:'LOT-MISSING'}).count(),0);
  await page.locator('input[name="quantity"]').fill('4');
  await lot.selectOption('stock-b');assert.equal(await page.locator('select[name="itemId"]').inputValue(),'stock-b');
  await page.locator('.warehouse-movement-form button[type="submit"]').click();
  await page.getByText(/با نام درخواست‌کننده، تحویل‌دهنده و انباردار ثبت شد/).waitFor();
  const movements=await page.evaluate(()=>window.__warehouseCalls.filter(c=>c.method==='POST'));assert.equal(movements.length,1);assert.equal(movements[0].payload.itemId,'stock-b');assert.equal(movements[0].payload.lotNumber,'LOT-B');assert.equal(movements[0].payload.quantity,4);
  await page.screenshot({path:fileURLToPath(new URL('../output/warehouse-qc-20261022/selected-lot-'+width+'.png',import.meta.url)),fullPage:true});assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

for (const width of [1440, 390]) test('injection request restores kg drafts in grams and posts computed color inputs at '+width, async () => {
  const browser = await chromium.launch({headless:true, channel:'msedge'});
  try {
    const page = await browser.newPage({viewport:{width,height:1000}});
    await page.addInitScript(() => {
      const key = 'bpa-form-draft-v1:injection-operator-fixture:injection%3Amaterial-request%3Anew';
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded','1');
      localStorage.setItem(key, JSON.stringify({version:1,updatedAt:Date.now(),fields:{},native:{requestedKg:{value:'۵'},colorWeightKg:{value:'۰٫۲'},colorPercent:{value:'۹۹'}}}));
    });
    await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?mode=request');
    const grams = page.getByLabel('وزن رنگ (گرم)', {exact:true});
    const percent = page.getByLabel('درصد نسبت به وزن مادهٔ درخواستی', {exact:true});
    await page.getByText('۴٪', {exact:true}).waitFor();
    assert.equal(await grams.inputValue(), '۲۰۰');
    await page.locator('[name=requestedKg]').fill('۱۰');
    await page.getByText('۲٪', {exact:true}).waitFor();
    await grams.fill('۱۲۵٫۵');
    await page.getByText('۱٫۲۵۵٪', {exact:true}).waitFor();
    await page.reload();
    await page.getByText('۱٫۲۵۵٪', {exact:true}).waitFor();
    assert.equal(await grams.inputValue(), '۱۲۵٫۵');
    assert.deepEqual(await page.locator('[name=colorType] option').allTextContents(), ['بدون رنگ','پیگمنت','مستربچ','نرم‌کننده']);
    await page.locator('[name=colorType]').selectOption('نرم‌کننده');
    await page.locator('[name=moldCode]').selectOption({index:1});
    await page.locator('[name=materialItemId]').selectOption('material');
    await page.getByRole('button',{name:'ارسال درخواست به انبار'}).click();
    await page.waitForFunction(() => window.__warehouseCalls.some(call=>call.method==='POST'));
    const payload = await page.evaluate(() => window.__warehouseCalls.find(call=>call.method==='POST').payload);
    assert.equal(payload.colorType, 'نرم‌کننده');
    assert.equal(payload.colorWeightGrams, '125.5');
    assert.equal(payload.requestedKg, '10');
    assert.equal('colorWeightKg' in payload || 'colorPercent' in payload, false);
    await page.waitForFunction(() => document.querySelector('output[aria-label="درصد نسبت به وزن مادهٔ درخواستی"]').textContent==='—');
    assert.equal(await percent.textContent(), '—');
    assert.equal(await grams.inputValue(), '');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth), true);
  } finally { await browser.close(); }
});

test('daily injection request retries a lost reply using the same key and hides counted stock',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?mode=request&request-retry');
  const form=page.locator('.injection-material-panel form.warehouse-form:visible');
  await form.locator('[name=moldCode]').selectOption({index:1});
  const material=form.locator('[name=materialItemId]');
  assert.equal(await material.locator('option[value=counted-item]').count(),0);
  await material.selectOption('material');
  await form.locator('[name=requestedKg]').fill('۵');
  const submit=form.getByRole('button',{name:'ارسال درخواست به انبار'});
  await submit.click();
  await page.getByText('پاسخ آزمایشی پس از ثبت نرسید.',{exact:true}).waitFor();
  await page.getByRole('region',{name:'نتیجهٔ ثبت قبلی درخواست مواد'}).waitFor();
  await submit.click();
  await page.waitForFunction(()=>document.querySelector('[name=requestedKg]')?.value==='');
  const submitted=await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.payload?.action==='create'));
  assert.equal(submitted.length,2);
  assert.match(submitted[0].key,/^[0-9a-f-]{36}$/);
  assert.equal(submitted[1].key,submitted[0].key);
  assert.deepEqual(submitted[1].payload,submitted[0].payload);
 }finally{await browser.close();}
});

for (const width of [1440,390]) test('return queue keeps its fields and confirmation usable in RTL at '+width,async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?mode=return&low-stock');
  const queue=page.getByRole('region',{name:'اعلام‌های برگشت مواد'});
  const weight=queue.getByRole('spinbutton',{name:'وزن واقعی برگشت (کیلوگرم)'});
  const unknown=queue.getByRole('checkbox',{name:'برگشت تجمیعی با Lot نامشخص'});
  await queue.getByText(/سند تحویل دارای مانده/).waitFor();
  await queue.getByText('برگشت تجمیعی با Lot نامشخص',{exact:true}).click();
  assert.equal(await unknown.isChecked(),true,'clicking the label switches the checkbox');
  const verify=queue.getByRole('checkbox',{name:/وزن و مادهٔ برگشتی را بررسی کردم/});
  const submit=queue.getByRole('button',{name:'تأیید برگشت به مواد اولیه'});
  await verify.waitFor();
  const evidence=process.env.BPA_INJECTION_RETURN_EVIDENCE;
  if(evidence)await queue.screenshot({path:`${evidence}/return-${width}.png`,animations:'disabled'});
  for (const checkbox of [unknown,verify]) {
   const geometry=await checkbox.evaluate(input=>{
    const box=input.getBoundingClientRect();
    const label=input.labels[0];
    const labelBox=label.getBoundingClientRect();
    const textRange=document.createRange();
    textRange.selectNodeContents(label);
    const rectangles=[...textRange.getClientRects()];
    const textEdge=Math.max(...rectangles.filter(rectangle=>rectangle.right<=box.left+1).map(rectangle=>rectangle.right));
    return {width:box.width,height:box.height,labelHeight:labelBox.height,gap:box.left-textEdge};
   });
   assert.ok(geometry.width>=18&&geometry.width<=26&&geometry.height>=18&&geometry.height<=26,'checkbox has a compact native box');
   assert.ok(geometry.labelHeight>=44,'label provides a 44px touch target');
   assert.ok(geometry.gap>=0&&geometry.gap<=16,'the checkbox sits immediately to the right of its text');
  }
  const weightBox=await weight.boundingBox();
  assert.ok(weightBox.width>140&&weightBox.width<=340,'weight input remains compact');
  const verificationBox=await verify.locator('xpath=..').boundingBox();
  const submitBox=await submit.boundingBox();
  const rowsSeparated=verificationBox.y+verificationBox.height<=submitBox.y;
  const columnsSeparated=submitBox.x+submitBox.width+8<=verificationBox.x;
  assert.ok(rowsSeparated||columnsSeparated,'the confirmation button has space apart from the checkbox label');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const notice=queue.locator('[data-draft-notice]');
  await notice.getByRole('button',{name:'پاک کردن پیش‌نویس'}).waitFor();
  assert.equal(await notice.evaluate(element=>element.scrollWidth<=element.clientWidth),true);
  await submit.click();
  assert.equal((await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST'))).length,0,'native validation stops an unchecked confirmation');
  await verify.focus();
  await page.keyboard.press('Space');
  assert.equal(await verify.isChecked(),true,'focused confirmation responds to Space');
  await weight.fill('۰٫۲۰');
  assert.equal(await verify.isChecked(),false,'editing weight requires another verification');
  await queue.getByLabel('علت اختلاف وزن').waitFor();
  assert.equal((await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST'))).length,0);
 }finally{await browser.close();}
});

test('warehouse approval-only UI selects the exact return delivery and confirms independently',async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?mode=return');
  const queue=page.getByRole('region',{name:'اعلام‌های برگشت مواد'});
  await queue.waitFor();
  await queue.getByLabel('اصل سند تحویل و Lot').selectOption('old');
  await queue.getByLabel('وزن برگشتی و سند تحویل را بررسی کردم.').check();
  await queue.getByRole('button',{name:'تأیید برگشت به مواد اولیه'}).click();
  await page.getByText('برگشت تأیید شد و به انبار مواد اولیه ثبت شد.',{exact:true}).waitFor();
  const posts=await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST'));
  assert.equal(posts.length,1);
  assert.ok(posts[0].key);
  assert.deepEqual(posts[0].payload,{action:'confirm-report-return',reportId:'SYN-REPORT',materialRequestId:'old',returnedKg:.25});
  await queue.waitFor({state:'hidden'});
 }finally{await browser.close();}
});

for(const width of [1440,390])test('warehouse can correct return weight with reason '+width,async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?mode=return&low-stock');
  const queue=page.getByRole('region',{name:'اعلام‌های برگشت مواد'});
  await queue.getByText(/وزن اعلام‌شده:.*۰٫۲۵/).waitFor();
  await queue.getByText(/سند تحویل دارای مانده/).waitFor();
  await queue.getByRole('spinbutton',{name:'وزن واقعی برگشت (کیلوگرم)'}).fill('۰٫۲۰');
  await queue.getByLabel('اصل سند تحویل و Lot').selectOption('old');
  await queue.getByLabel('وزن برگشتی و سند تحویل را بررسی کردم.').check();
  const reason=queue.getByLabel('علت اختلاف وزن');
  const submit=queue.getByRole('button',{name:'تأیید برگشت به مواد اولیه'});
  await submit.click();
  assert.equal((await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST'))).length,0);
  await reason.fill('اختلاف پس از توزین');
  await submit.click();
  await queue.waitFor({state:'hidden'});
  const posts=await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST'));
  assert.equal(posts.length,1);
  assert.ok(posts[0].key);
  assert.deepEqual(posts[0].payload,{action:'confirm-report-return',reportId:'SYN-REPORT',materialRequestId:'old',returnedKg:0.2,correctionReason:'اختلاف پس از توزین'});
 }finally{await browser.close();}
});

for(const width of [1440,390])test('warehouse confirms known material with unknown supplier Lot without selecting an invoice '+width,async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?mode=return&low-stock');
  const queue=page.getByRole('region',{name:'اعلام‌های برگشت مواد'});
  await queue.getByLabel('برگشت تجمیعی با Lot نامشخص').check();
  assert.equal(await queue.getByLabel('اصل سند تحویل و Lot').count(),0);
  await queue.getByText(/تسویهٔ دفتری/).waitFor();
  await queue.getByLabel('وزن و مادهٔ برگشتی را بررسی کردم؛ Lot نامشخص است.').check();
  await queue.getByRole('button',{name:'تأیید برگشت به مواد اولیه'}).click();
  await queue.waitFor({state:'hidden'});
  const posts=await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST'));
  assert.equal(posts.length,1);
  assert.deepEqual(posts[0].payload,{action:'confirm-report-return',reportId:'SYN-REPORT',returnMode:'unknown-lot',returnedKg:.25});
 }finally{await browser.close();}
});

test('warehouse cannot assign a known Lot after the report used a marked reissue',async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?mode=return&marked');
  const queue=page.getByRole('region',{name:'اعلام‌های برگشت مواد'});
  await queue.getByText(/تحویل این گزارش از برگشتی بدون Lot/).waitFor();
  assert.equal(await queue.getByLabel('اصل سند تحویل و Lot').count(),0);
  await queue.getByLabel('وزن و مادهٔ برگشتی را بررسی کردم؛ Lot نامشخص است.').check();
  await queue.getByRole('button',{name:'تأیید برگشت به مواد اولیه'}).click();
  await queue.waitFor({state:'hidden'});
  const posts=await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST'));
  assert.equal(posts.length,1);
  assert.deepEqual(posts[0].payload,{action:'confirm-report-return',reportId:'SYN-REPORT',returnMode:'unknown-lot',returnedKg:.25});
 }finally{await browser.close();}
});

for(const width of [390,1440])test('assigned PPA2 request needs no Lot until real delivery at '+width,async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const fixture=base+'/tests/fixtures/injection-mrp-lot.html';
  await page.goto(fixture+'?mode=request&catalog');
  const select=page.getByLabel('ماده و Lot',{exact:true});
  await select.locator('option').filter({hasText:'EW061'}).waitFor({state:'attached'});
  await select.selectOption('catalog:PPA2');
  await page.locator('[name=moldCode]').selectOption({index:1});
  await page.locator('[name=requestedKg]').fill('۵');
  await page.getByRole('button',{name:'ارسال درخواست به انبار'}).click();
  await page.waitForFunction(()=>window.__warehouseCalls.some(call=>call.method==='POST'));
  const requested=await page.evaluate(()=>window.__warehouseCalls.find(call=>call.method==='POST').payload);
  assert.equal(requested.materialCatalogId,'PPA2');
  assert.equal(Object.hasOwn(requested,'materialItemId'),false);

  await page.goto(fixture+'?mode=injection&catalog');
  await page.getByRole('button',{name:'ثبت تحویل',exact:true}).click();
  let dialog=page.getByRole('dialog',{name:'تحویل واقعی مواد و رنگ'});
  await dialog.getByText(/هنوز Lot واقعی با موجودی مثبت/).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'ثبت تحویل واقعی'}).isDisabled(),true);
  assert.equal(await dialog.getByLabel('Lot واقعی ماده',{exact:true}).isDisabled(),true);
  assert.equal(await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST').length),0);

  await page.goto(fixture+'?mode=injection&catalog&with-lot');
  await page.getByRole('button',{name:'ثبت تحویل',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'تحویل واقعی مواد و رنگ'});
  const lots=dialog.getByLabel('Lot واقعی ماده',{exact:true});
  assert.deepEqual(await lots.locator('option').evaluateAll(options=>options.map(option=>option.value)),['','received-real-lot']);
  await lots.selectOption('received-real-lot');
  await dialog.getByLabel('رنگ تحویلی (گرم)',{exact:true}).fill('۰');
  await dialog.getByRole('button',{name:'ثبت تحویل واقعی',exact:true}).click();
  await dialog.getByText('قطع ارتباط آزمایشی پس از ثبت؛ دوباره تلاش کنید.',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'تلاش مجدد همان تحویل',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  const deliveries=await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST'));
  assert.deepEqual(deliveries.map(call=>call.payload.materialItemId),['received-real-lot','received-real-lot']);
  assert.equal(deliveries[0].key,deliveries[1].key);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

test('warehouse settles 40 undelivered kilos and can return the delivered 20 through the same row',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.goto(base+'/tests/fixtures/injection-mrp-lot.html?settlement&mode=injection');
  const row=page.getByRole('row').filter({hasText:'MR-60'});
  await row.getByText('تحویل‌نشده: ۴۰ کیلوگرم').waitFor();
  await row.getByRole('button',{name:'صرف‌نظر از مقدار تحویل‌نشده'}).click();
  const dialog=page.getByRole('dialog',{name:'صرف‌نظر از مقدار تحویل‌نشده'});
  await dialog.getByLabel('علت صرف‌نظر').fill('تغییر قالب');
  await dialog.getByRole('button',{name:'ثبت صرف‌نظر'}).click();
  await row.getByText('صرف‌نظر از مقدار تحویل‌نشده ثبت شد').waitFor();
  const returned=row.getByRole('button',{name:'برگشت مانده'});
  await returned.click();
  await returned.waitFor({state:'hidden'});
  const calls=await page.evaluate(()=>window.__warehouseCalls.filter(call=>call.method==='POST'));
  assert.deepEqual(calls.map(call=>call.payload),[
    {action:'settle-undelivered',id:'partial',undeliveredKg:40,reason:'تغییر قالب'},
    {action:'return-remainder',id:'partial',returnedKg:20},
  ]);
  assert.match(calls[1].key,/^[a-zA-Z0-9-]{16,80}$/);
 }finally{await browser.close();}
});
