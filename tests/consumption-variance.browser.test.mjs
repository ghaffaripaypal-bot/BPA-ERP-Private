import test from 'node:test';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {join} from 'node:path';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const base=(process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4173')+'/tests/fixtures/consumption-variance.html';
for(const width of [1440,390]){
 test(`variance messages follow available orders, output filter and search at ${width}px`,{timeout:45000},async()=>{
  const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
  try{
   const page=await browser.newPage({viewport:{width,height:844}});
   const filter=page.getByLabel('فقط دستورهای دارای خروجی',{exact:true});
   const picker=page.getByRole('combobox',{name:'دستور تولید',exact:true});
   const message=page.locator('.variance-no-output');
   await page.goto(base+'?orders=none');
   await message.waitFor();
   await filter.uncheck();
   assert.equal(await message.getByRole('status').innerText(),'هیچ دستور تولیدی در فهرست نیست.');
   await picker.click();
   await page.getByRole('listbox').getByText('هیچ دستور تولیدی در فهرست نیست.').waitFor();
   await picker.press('Escape');
   await filter.check();
   assert.equal(await message.getByRole('status').innerText(),'هیچ دستور تولیدی در فهرست نیست.');
   await page.goto(base+'?orders=without-output');
   await message.waitFor();
   assert.match(await message.innerText(),/فیلتر.*بردارید/);
   await filter.uncheck();
   assert.match(await message.innerText(),/دستور تولید را انتخاب کنید/);
   assert.doesNotMatch(await message.innerText(),/بردارید/);
   if(process.env.BPA_BROWSER_ARTIFACT_ROOT){
    await page.screenshot({path:join(process.env.BPA_BROWSER_ARTIFACT_ROOT,`variance-unfiltered-${width}.png`),fullPage:true});
   }
   await picker.fill('NO-MATCH');
   const list=page.getByRole('listbox');
   await list.getByText('دستوری با این جستجو وجود ندارد.').waitFor();
   await picker.fill('WO-EMPTY');
   await list.getByRole('option',{name:/WO-EMPTY/}).click();
   await page.locator('.variance-order').waitFor();
   assert.match(await message.innerText(),/این دستور هنوز خروجی ندارد/);
   await filter.check();
   assert.match(await message.innerText(),/خارج از فهرست فیلترشده/);
   assert.equal(new URL(page.url()).searchParams.get('wo'),'EMPTY');
   await picker.click();
   await list.getByText('هیچ دستوری با خروجی قابل قبول یا بسته‌بندی در فهرست نیست.').waitFor();
   await picker.press('Escape');
   await filter.uncheck();
   assert.doesNotMatch(await message.innerText(),/خارج از فهرست فیلترشده|بردارید/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }finally{await browser.close();}
 });
}
test('variance defaults to output and searchable options retain code product date and output; empty selection is useful',{timeout:90000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base);
  await page.locator('.variance-order').waitFor();assert.equal(new URL(page.url()).searchParams.get('wo'),'ACCEPTED');assert.equal(await page.locator('.variance-detail tbody tr').count(),8);
  const outputOnly=page.getByLabel('فقط دستورهای دارای خروجی',{exact:true});assert.equal(await outputOnly.isChecked(),true);
  const combo=page.getByRole('combobox',{name:'دستور تولید',exact:true}),options=page.getByRole('listbox',{name:'دستورهای تولید'}).getByRole('option');await combo.click();assert.equal(await options.count(),2);
  await combo.fill('محصول بسته');assert.equal(await options.count(),1);
  await combo.fill('۱۴۰۵/۰۸/۰۳');assert.match(await options.innerText(),/WO-PACKED.*محصول بسته.*۷/);
  await combo.press('ArrowDown');await combo.press('Enter');await page.waitForURL(/wo=PACKED/);await page.locator('.variance-order').getByText('WO-PACKED',{exact:true}).waitFor();
  await outputOnly.uncheck();await combo.fill('WO-EMPTY');const empty=options;assert.match(await empty.innerText(),/بدون خروجی/);await empty.click();
  await page.waitForURL(/wo=EMPTY/);await page.locator('.variance-no-output').waitFor();assert.equal(await page.locator('.variance-detail').count(),0);assert.match(await page.locator('.variance-no-output').innerText(),/خروجی قابل قبول یا بسته‌بندی/);
  assert.match(await page.getByRole('link',{name:'باز کردن فرم ثبت تولید'}).getAttribute('href'),/view=forms/);
  await page.screenshot({path:`output/reports-apk4/rpt04-empty-${width}.png`,fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.goBack();await page.waitForURL(/wo=PACKED/);await page.locator('.variance-order').getByText('WO-PACKED',{exact:true}).waitFor();
  await page.reload();await page.locator('.variance-order').getByText('WO-PACKED',{exact:true}).waitFor();assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});
test('late order response cannot overwrite a Back or shared-URL selection',{timeout:45000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?wo=EMPTY');await page.locator('.variance-order').waitFor();
  assert.equal(await page.evaluate(()=>window.varianceCalls[0]),'EMPTY');
  await page.getByRole('combobox',{name:'دستور تولید',exact:true}).fill('WO-PACKED');await page.getByRole('listbox',{name:'دستورهای تولید'}).getByRole('option').click();
  await page.evaluate(()=>{history.back();});await page.waitForURL(/wo=EMPTY/);await page.waitForTimeout(250);assert.match(await page.locator('.variance-order').innerText(),/WO-EMPTY/);
 }finally{await browser.close();}
});
test('unknown actual has no numeric variance and shows only permitted document links on desktop and mobile',{timeout:45000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
 try{
  for(const width of [1440,390])for(const role of ['permitted','limited']){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.goto(base+'?sourceDetails='+role);
   const table=page.getByRole('table',{name:'انحراف مصرف',exact:true});
   const row=table.locator('tbody tr').filter({hasText:'PART-0'});
   await row.getByText('مصرف واقعی: نامشخص',{exact:true}).waitFor();
   assert.equal(await row.locator('td[data-label="مصرف استاندارد"]').textContent(),'—');
   assert.equal(await row.locator('td[data-label="مغایرت"]').textContent(),'—');
   assert.equal(await row.locator('td[data-label="درصد"]').textContent(),'—');
   assert.match(await page.locator('.report-kpis').innerText(),/۱ مصرف نامشخص/);
   await page.getByLabel('وضعیت',{exact:true}).selectOption('unknown_actual');
   assert.equal(await table.locator('tbody tr').count(),1);
   const details=row.locator('details');
   assert.equal(await details.getAttribute('open'),null);
   await details.locator('summary').press('Enter');
   await details.getByText('ارتباط ثبت‌های مصرف تأیید نشده است.',{exact:true}).waitFor();
   if(width===1440){
    const metrics=await details.evaluate(node=>({width:node.getBoundingClientRect().width,rootFont:parseFloat(getComputedStyle(document.documentElement).fontSize)}));
    assert.ok(metrics.width>=metrics.rootFont*14);
   }
   assert.equal(await details.getByText('رسید ماژول · برداشت ۱۰۰ عدد',{exact:true}).isVisible(),true);
   if(role==='permitted'){
    assert.equal(await details.getByText('درخواست مواد · برداشت ۱۲ عدد',{exact:true}).isVisible(),true);
    assert.equal(await details.getByText('درخواست مواد · برگشت ۲ عدد',{exact:true}).isVisible(),true);
    const link=details.getByRole('link',{name:'REQ-SYNTHETIC'});
    assert.equal(await link.getAttribute('href'),'/?view=cleanroom-requests&cleanroom=REQ-SYNTHETIC');
    if(width===1440)assert.equal(await link.locator('bdi').evaluate(node=>node.getClientRects().length),1);
   }else{
    assert.equal(await details.getByText('درخواست مواد · جزئیات در دسترس شما نیست',{exact:true}).isVisible(),true);
    assert.equal(await details.getByRole('link').count(),0);
    assert.doesNotMatch(await details.textContent(),/REQ-SYNTHETIC/);
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();
  }
 }finally{await browser.close();}
});
test('a focused combobox reopens on a second click after choosing an option',{timeout:30000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{
  const page=await browser.newPage();await page.goto(base);await page.locator('.variance-order').waitFor();const combo=page.getByRole('combobox',{name:'دستور تولید',exact:true});await combo.click();await page.getByRole('listbox').getByRole('option',{name:/WO-ACCEPTED/}).click();
  assert.equal(await combo.getAttribute('aria-expanded'),'false');assert.equal(await combo.evaluate(e=>e===document.activeElement),true);await combo.click();assert.equal(await combo.getAttribute('aria-expanded'),'true');
 }finally{await browser.close();}
});
test('keyboard active options scroll into the visible long-list viewport',{timeout:30000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?long');await page.locator('.variance-order').waitFor();const combo=page.getByRole('combobox',{name:'دستور تولید',exact:true});await combo.click();await page.waitForFunction(()=>{
   const first=window.varianceOrderSearchResponses?.[0],list=document.querySelector('[role=listbox]');
   if(first&&!first.ok)throw Error('The fixture first order search failed');
   return first?.requestIndex===1&&first.ok&&first.status===200&&first.count===50&&window.varianceOrderSearches.length===1&&list?.getAttribute('aria-busy')==='false'&&list.querySelectorAll('[role=option]').length===first.count;
  });for(let i=0;i<35;i++)await combo.press('ArrowDown');
  const {visible,activeIndex}=await combo.evaluate(input=>{const option=document.getElementById(input.getAttribute('aria-activedescendant')),list=document.querySelector('[role=listbox]');if(!option||!list)return {visible:false,activeIndex:-1};const a=option.getBoundingClientRect(),b=list.getBoundingClientRect();return {visible:a.top>=b.top&&a.bottom<=b.bottom,activeIndex:[...list.querySelectorAll('[role=option]')].indexOf(option)};});assert.equal(activeIndex,34);assert.equal(visible,true);
 }finally{await browser.close();}
});
test('order chooser loads further server pages instead of truncating searchable options',{timeout:30000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?long');await page.locator('.variance-order').waitFor();const combo=page.getByRole('combobox',{name:'دستور تولید',exact:true});await combo.click();const more=page.getByRole('button',{name:'دستورهای بیشتر',exact:true});await more.waitFor({timeout:5000});
  assert.equal(await page.getByRole('listbox').getByRole('option').count(),50);await more.click();await page.waitForFunction(()=>document.querySelectorAll('[role=listbox] [role=option]').length===82);assert.equal(await more.count(),0);
  await combo.fill('WO-LONG-79');await page.getByRole('listbox').getByRole('option',{name:/WO-LONG-79/}).click();await page.waitForURL(/wo=LONG-79/);await page.locator('.variance-order').getByText('WO-LONG-79',{exact:true}).waitFor();
 }finally{await browser.close();}
});
test('keyboard Tab and Enter reach order paging while leaving the chooser and Escape still close it',{timeout:30000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?long');await page.locator('.variance-order').waitFor();const combo=page.getByRole('combobox',{name:'دستور تولید',exact:true}),more=page.getByRole('button',{name:'دستورهای بیشتر',exact:true});
  await combo.click();await more.waitFor();await combo.press('Tab');assert.equal(await combo.getAttribute('aria-expanded'),'true');assert.equal(await more.evaluate(button=>button===document.activeElement),true,await page.evaluate(()=>document.activeElement.outerHTML));
  await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelectorAll('[role=listbox] [role=option]').length===82);assert.equal(await combo.evaluate(input=>input===document.activeElement),true);
  await combo.press('Escape');assert.equal(await combo.getAttribute('aria-expanded'),'false');
  await combo.click();await more.waitFor();await combo.press('Tab');await page.keyboard.press('Escape');assert.equal(await combo.getAttribute('aria-expanded'),'false');assert.equal(await combo.evaluate(input=>input===document.activeElement),true,'Escape from footer returns focus to the combobox');
  await combo.click();await more.waitFor();await combo.press('Tab');await page.keyboard.press('Tab');assert.equal(await combo.getAttribute('aria-expanded'),'false','Tab out of the entire chooser closes it');
  await combo.click();await more.waitFor();await page.getByRole('heading',{name:'انحراف مصرف دستور تولید',exact:true}).click();assert.equal(await combo.getAttribute('aria-expanded'),'false','click-away closes the chooser');
 }finally{await browser.close();}
});
test('keyboard Tab and Enter reach Retry after an actual order-search error',{timeout:30000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?long&searchErrorOnce');await page.locator('.variance-order').waitFor();const combo=page.getByRole('combobox',{name:'دستور تولید',exact:true}),retry=page.getByRole('button',{name:'تلاش دوباره',exact:true});
  await combo.click();await retry.waitFor();await combo.press('Tab');assert.equal(await combo.getAttribute('aria-expanded'),'true');assert.equal(await retry.evaluate(button=>button===document.activeElement),true,await page.evaluate(()=>document.activeElement.outerHTML));
  await page.keyboard.press('Enter');await page.getByRole('button',{name:'دستورهای بیشتر',exact:true}).waitFor();assert.equal(await page.getByRole('listbox').getByRole('option').count(),50);assert.equal(await retry.count(),0);assert.equal(await combo.evaluate(input=>input===document.activeElement),true);assert.equal(await page.evaluate(()=>window.varianceOrderSearches.length),2);
 }finally{await browser.close();}
});
