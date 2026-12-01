import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import '../scripts/browser-test-runtime.mjs';
import { startErpAssistantPreview } from './fixtures/erp-assistant-preview-server.mjs';
import { factoryManagerAccountId } from '../app/lib/factory-hr-approval.mjs';
import { factoryManagerRole, factoryManagerScope } from '../app/lib/jk4-access-names.mjs';

const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.BPA_BROWSER_ARTIFACT_ROOT || 'output/erp-assistant-preview';
const entry = '?demo=planner&mode=chat';

async function browserFixture(t, viewport, options, colorScheme='light') {
  const server = await startErpAssistantPreview(options);
  let browser, page;
  t.after(async () => {
    try {
      await page?.context().close();
    } finally {
      try { await browser?.close(); }
      finally { await server.close(); }
    }
  });
  browser = await chromium.launch({ headless:true });
  page = await browser.newPage({viewport,colorScheme});
  const outside=[];
  const errors=[];
  page.on('request', request=>{ if(new URL(request.url()).origin!==server.origin)outside.push(request.url()); });
  page.on('pageerror', error=>errors.push(error.message));
  t.after(()=>{
    assert.deepEqual(outside,[]);
    assert.deepEqual(errors,[]);
  });
  return { server, page, launcher:page.getByRole('button',{name:'دستیار ERP',exact:true}) };
}

async function open(launcher, page) {
  await launcher.click();
  const panel=page.getByRole('dialog',{name:'دستیار ERP',exact:true});
  const question=panel.getByRole('textbox',{name:'پیام',exact:true});
  await question.waitFor();
  assert.equal(await question.evaluate(el=>el===document.activeElement),true);
  assert.equal(await panel.getByRole('group',{name:'نوع گفتگو'}).count(),0);
  const transcript=panel.getByRole('region',{name:'پیام‌های گفتگو',exact:true});
  assert.ok(await transcript.evaluate((element)=>Boolean(element.compareDocumentPosition(element.parentElement.querySelector('form'))&Node.DOCUMENT_POSITION_FOLLOWING)));
  return {panel,question};
}

async function submit(panel,question,text) {
  await question.fill(text);
  await panel.getByRole('button',{name:'ارسال پرسش',exact:true}).click();
}

async function openSources(panel, { latest = false } = {}) {
  const summaries = panel.locator('.erp-assistant-sources:not([open]) > summary');
  await summaries.last().waitFor();
  if (latest) await summaries.last().click();
  else while (await summaries.count()) await summaries.first().click();
}

async function capture(page,name) {
  await page.evaluate(()=>document.fonts.ready.then(()=>undefined));
  await mkdir(output,{recursive:true});
  await page.screenshot({path:join(output,name),fullPage:true});
}

async function panelContrast(panel, selectors) {
  const samples = await panel.evaluate((root, queries) => {
    function luminance(rgb) {
      const weights = [0.2126,0.7152,0.0722];
      return rgb.match(/\d+/g).slice(0,3).reduce((sum,raw,index)=>{
        const value=Number(raw)/255;
        return sum+weights[index]*(value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4);
      },0);
    }
    return queries.map(selector=>{
      const element=root.querySelector(selector);
      let surface=element;
      while(getComputedStyle(surface).backgroundColor==='rgba(0, 0, 0, 0)')surface=surface.parentElement;
      const text=luminance(getComputedStyle(element).color);
      const background=luminance(getComputedStyle(surface).backgroundColor);
      return (Math.max(text,background)+0.05)/(Math.min(text,background)+0.05);
    });
  }, selectors);
  assert.ok(samples.every(value=>value>=4.5),JSON.stringify(samples));
  return Math.min(...samples);
}

test('global assistant preview serves the same verified content on desktop and mobile', {timeout:90000}, async t=>{
  const desktop = await browserFixture(t, {width:1440,height:990}, {withHistory:true,withGlobalRead:true}, 'dark');
  const mobile = await browserFixture(t, {width:390,height:844}, {withHistory:true,withGlobalRead:true}, 'light');
  const artifacts = process.env.BPA_BROWSER_ARTIFACT_ROOT || 'output/erp-assistant-global-preview';
  await mkdir(artifacts,{recursive:true});
  const result = [];
  for (const [screen,name] of [[desktop,'desktop-dark'],[mobile,'mobile-light']]) {
    const {server,page,launcher} = screen;
    await page.goto(server.origin+'/?demo=stock&mode=chat');
    const {panel,question} = await open(launcher,page);
    const prompt = 'در ERP، ‏10e2ghulu به چه محصولی اشاره می‌کند؟';
    await question.fill(prompt);
    await question.press('Enter');
    assert.equal(await question.inputValue(),'');
    await panel.getByRole('status').getByText('در حال پاسخ دادن…',{exact:true}).waitFor();
    await panel.getByText('۱۰ دوقلو به «تروکار ۱۰ دوقلو» با کد BPD-10 اشاره می‌کند.',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'توقف پاسخ',exact:true}).waitFor({state:'hidden'});
    await question.fill('از فورسپس ۲۳ چقدر فله و محصول نهایی در انبارهای مجاز دارم؟');
    await question.press('Enter');
    await panel.getByText(/فله در انبار بسته‌بندی نمونه، ۱۶ عدد/).waitFor();
    await panel.getByRole('button',{name:'توقف پاسخ',exact:true}).waitFor({state:'hidden'});
    assert.equal(await question.inputValue(),'');
    assert.equal(await panel.getByRole('link',{name:'ماندهٔ فیزیکی انبارهای مجاز',exact:true}).count(),0);
    await panel.locator('.erp-assistant-sources > summary').last().focus();
    await page.keyboard.press('Enter');
    assert.equal(await panel.getByRole('link',{name:'محصولات و ساختار محصول',exact:true}).last().getAttribute('href'),'/?view=bom');
    const source = panel.getByRole('link',{name:'ماندهٔ فیزیکی انبارهای مجاز',exact:true});
    assert.equal(await source.getAttribute('href'),'/?view=warehouse&section=stock');
    result.push(await panel.locator('.erp-assistant-chat-text').allTextContents());
    await page.evaluate(()=>document.fonts.ready.then(()=>undefined));
    assert.equal(await page.evaluate(()=>document.fonts.check('15px BPA-Vazir')),true);
    await page.screenshot({path:join(artifacts,name+'.png'),fullPage:true,animations:'disabled',caret:'hide'});

    if (name==='desktop-dark') {
      await panel.getByRole('button',{name:'نام‌های مستعار',exact:true}).click();
      const aliases=panel.getByRole('region',{name:'مدیریت نام‌های مستعار',exact:true});
      await aliases.getByText('10e2ghulu',{exact:true}).waitFor();
      await aliases.getByRole('textbox',{name:'نام مستعار',exact:true}).fill('فورسپس ویژه');
      await aliases.getByRole('textbox',{name:'کد دقیق رکورد',exact:true}).fill('PA-BF-23');
      await aliases.getByRole('button',{name:'بازبینی ثبت',exact:true}).click();
      const list=aliases.getByRole('list');
      assert.equal(await list.getByText('فورسپس ویژه',{exact:true}).count(),0);
      await aliases.getByRole('button',{name:'تأیید ثبت',exact:true}).click();
      await list.getByText('فورسپس ویژه',{exact:true}).waitFor();
      await aliases.getByRole('button',{name:'حذف نام مستعار فورسپس ویژه',exact:true}).click();
      assert.equal(await list.getByText('فورسپس ویژه',{exact:true}).count(),1);
      await aliases.getByRole('button',{name:'تأیید حذف',exact:true}).click();
      await list.getByText('فورسپس ویژه',{exact:true}).waitFor({state:'hidden'});
      await panel.getByRole('button',{name:'نام‌های مستعار',exact:true}).focus();
      await page.keyboard.press('Escape');
      await aliases.waitFor({state:'hidden'});
      assert.equal(await panel.isVisible(),true);
    }

    await source.click();
    await page.waitForURL(server.origin+'/?view=warehouse&section=stock');
    await page.getByRole('heading',{name:'ماندهٔ انبار',exact:true}).waitFor();
    assert.deepEqual(await page.getByRole('table').getByRole('cell').allTextContents(),[
      'انبار محصول نهایی نمونه','۱۰ عدد','انبار بسته‌بندی نمونه','۱۶ عدد',
    ]);
  }
  assert.deepEqual(result[0],result[1]);
});

for(const color of ['light','dark'])for(const width of [1440,390]){
  test('ERP shell readable streaming, sources and error on ' + color + ' at ' + width,{timeout:90000},async t=>{
    let finish;
    const pause=new Promise(resolve=>{finish=resolve;});
    t.after(()=>finish());
    const provider={
      async *respond({question}) {
        if(question.includes('خطا'))throw Error('SYNTHETIC_PRIVATE_ERROR');
        const result=yield {type:'tool',name:'monthly_production_shortages',args:{planCode:'AP-DEMO-09'}};
        const [plan]=result.data.plans;
        assert.equal(plan.complete,false);
        const estimate=plan.reasons.find(reason=>reason.code==='current-bom-estimate');
        assert.ok(estimate);
        yield {type:'delta',text:'برنامهٔ نمونه ' + result.data.totalPlans + ' ردیف دارد. '};
        await pause;
        yield {type:'delta',text:estimate.label};
      },
    };
    const height=width===390?844:950;
    const {server,page,launcher}=await browserFixture(t,{width,height},{provider},color);
    await page.goto(server.origin+'/'+entry);
    if(color==='dark')assert.equal(await page.locator('html').getAttribute('data-bpa-theme'),'dark');
    const {panel,question}=await open(launcher,page);
    await submit(panel,question,'کسری برنامهٔ آزمایشی AP-DEMO-09 چیست؟');
    await panel.getByText('برنامهٔ نمونه 1 ردیف دارد.',{exact:true}).waitFor();
    assert.equal(await panel.getByRole('button',{name:'توقف پاسخ',exact:true}).isVisible(),true);
    const estimate=panel.getByText(/برآوردی بر پایهٔ نسخهٔ فعال محصول است/);
    assert.equal(await estimate.count(),0);
    await openSources(panel, { latest:true });
    const readable=['h2','textarea','.erp-assistant-chat-question','.erp-assistant-chat-text','.erp-assistant-source a','time'];
    const partialContrast=await panelContrast(panel,readable);
    finish();
    await estimate.waitFor();
    const stamp=await panel.locator('time[datetime]').getAttribute('datetime');
    assert.equal(new Date(stamp).toISOString(),stamp);
    const completedContrast=await panelContrast(panel,readable);
    await capture(page,'chat-'+(width===390?'mobile':'desktop')+(color==='dark'?'-dark':'')+'.png');
    if(color==='light'&&width===1440){
      await panel.getByRole('link',{name:'کسری قطعات برنامهٔ تولید',exact:true}).click();
      await page.waitForURL(server.origin+'/?view=plan');
      await page.getByRole('heading',{name:'برنامهٔ تولید',exact:true}).waitFor();
      await page.goto(server.origin+'/'+entry);
      await open(launcher,page);
    }
    await submit(panel,question,'آزمون خطا');
    await panel.getByRole('alert').getByText('دستیار ERP فعلاً پاسخ نمی‌دهد.').waitFor();
    assert.equal(await panel.locator('.erp-assistant-answer').last().locator('time').count(),0);
    assert.equal(await panel.getByText(/SYNTHETIC_PRIVATE_ERROR/).count(),0);
    const errorContrast=await panelContrast(panel,['h2','textarea','[role="alert"]']);
    console.log('Assistant chat '+color+' '+width+' minimum contrast',Math.min(partialContrast,completedContrast,errorContrast).toFixed(2));
  });
}

test('mobile users can stop and resend, and expired actors see no chat entry', {timeout:90000}, async t=>{
  const {server,page,launcher}=await browserFixture(t,{width:390,height:844});
  const result=page.waitForResponse(response=>response.url().endsWith('/api/erp-assistant'));
  await page.goto(server.origin+'/?demo=expired&mode=chat');
  assert.deepEqual(await (await result).json(),{available:false});
  await launcher.waitFor({state:'hidden'});
  await page.goto(server.origin+'/'+entry);
  const {panel,question}=await open(launcher,page);
  await submit(panel,question,'علت توقف تزریق در تاریخ ۱۴۰۵/۰۹/۱۴ چیست؟');
  await panel.getByText(/تعداد ردیف‌های معطل‌مانده/).waitFor();
  await panel.getByRole('button',{name:'توقف پاسخ',exact:true}).click();
  await panel.getByText('دریافت پاسخ متوقف شد.',{exact:true}).waitFor();
  assert.equal(await panel.locator('time').count(),0);
  await panel.getByRole('button',{name:'تلاش دوباره',exact:true}).click();
  await panel.getByText(/قالب فعال و تطبیق‌یافته/).waitFor();
  const nav=page.getByRole('navigation',{name:'دسترسی سریع موبایل',exact:true});
  const boxes=await Promise.all([panel.boundingBox(),nav.boundingBox()]);
  assert.ok(boxes[0].y+boxes[0].height<boxes[1].y);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  assert.equal(await launcher.evaluate(el=>el===document.activeElement),true);
});

test('one chronological private history, keyboard, attachments and ERP revocation on mobile', {timeout:90000}, async t=>{
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAFElEQVR42mNkaGhgYGBgYmBgQFAAEtQBBul0G8oAAAAASUVORK5CYII=','base64');
  const documentName='یادداشت نمونه.txt';
  const documentBytes=Buffer.from('متن نمونه برای پیوست');
  const legacyPrompt='پرسش از گفت‌وگوی قدیمی';
  const legacyAnswer='پاسخ ذخیره‌شدهٔ گفت‌وگوی قدیمی';
  let seenPhoto;
  const provider={
    async *respond({allowGeneral,tools,image,question,beforeModelRequest}) {
      await beforeModelRequest();
      if(question===legacyPrompt){
        yield {type:'delta',text:legacyAnswer};
        return;
      }
      if(image){
        assert.equal(allowGeneral,true);
        if(image.contentType==='image/png'){
          assert.deepEqual(Buffer.from(image.bytes),png);
          seenPhoto=true;
          yield {type:'delta',text:'تصویر آزمایشی دریافت شد.'};
        }else{
          assert.equal(image.contentType,'text/plain');
          assert.equal(image.filename,documentName);
          assert.deepEqual(Buffer.from(image.bytes),documentBytes);
          yield {type:'delta',text:'فایل آزمایشی دریافت شد.'};
        }
        return;
      }
      assert.ok(tools.some(tool=>tool.name==='monthly_production_shortages'));
      const result=yield {type:'tool',name:'monthly_production_shortages',args:{planCode:'AP-DEMO-09'}};
      assert.equal(result.data.totalPlans,1);
      yield {type:'delta',text:'کسری برنامهٔ نمونه یک ردیف بررسی‌نشده دارد.'};
    },
  };
  const {server,page,launcher}=await browserFixture(t,{width:390,height:844},{provider,withHistory:true},'dark');
  await page.goto(server.origin+'/'+entry);
  const {panel,question}=await open(launcher,page);
  const answer='کسری برنامهٔ نمونه یک ردیف بررسی‌نشده دارد.';
  const monthlyPrompt='کسری برنامهٔ آزمایشی AP-DEMO-09 چیست؟';
  await question.press('Enter');
  await panel.getByRole('alert').getByText('پیام خود را بنویسید یا یک فایل اضافه کنید.').waitFor();
  await question.fill('سطر اول');
  await question.press('Shift+Enter');
  assert.equal(await question.inputValue(),'سطر اول\n');
  await question.fill(monthlyPrompt);
  await question.evaluate(input=>input.dispatchEvent(new KeyboardEvent('keydown',{
    key:'Enter', isComposing:true, bubbles:true, cancelable:true,
  })));
  assert.equal(await question.inputValue(),monthlyPrompt);
  const erpRequest=page.waitForRequest(request=>request.method()==='POST'&&request.url().endsWith('/api/erp-assistant'));
  await question.press('Enter');
  assert.equal(await question.inputValue(),'');
  const original=(await erpRequest).postDataJSON();
  assert.equal(original.mode,'auto');
  await panel.getByText(answer,{exact:true}).waitFor();
  await panel.getByRole('button',{name:'توقف پاسخ',exact:true}).waitFor({state:'hidden'});
  const history='/api/erp-assistant/history';
  const monthly=(await (await page.request.get(server.origin+history)).json()).turns;
  assert.equal(monthly.length,1);
  assert.equal(monthly[0].answer,answer);
  assert.equal(monthly[0].sources[0].href,'/?view=plan');
  const direct=await page.request.post(server.origin+'/api/erp-assistant',{
    data:original,headers:{Origin:server.origin},
  });
  assert.equal(direct.status(),200);
  assert.match(await direct.text(),/یک ردیف بررسی‌نشده/);
  assert.equal(await panel.getByLabel('گفت‌وگوها').count(),0);
  assert.equal(await panel.getByRole('button',{name:'افزودن فایل',exact:true}).isVisible(),true);
  await panel.getByLabel('انتخاب فایل').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:png});
  assert.equal(seenPhoto,undefined);
  const sentPhoto=page.waitForRequest(request=>request.method()==='POST'&&request.url().endsWith('/api/erp-assistant/image'));
  const sentQuestion=page.waitForRequest(request=>request.method()==='POST'&&request.url().endsWith('/api/erp-assistant'));
  await panel.getByRole('button',{name:'ارسال پرسش',exact:true}).click();
  assert.equal(await panel.getByLabel('انتخاب فایل').evaluate(input=>input.files.length),0);
  const key=(await sentPhoto).headers()['idempotency-key'];
  const payload=(await sentQuestion).postDataJSON();
  assert.equal(payload.requestId,key);
  assert.equal(payload.imageId,key);
  assert.equal(payload.conversationId,'default');
  assert.equal(payload.mode,'auto');
  await panel.getByText('تصویر آزمایشی دریافت شد.',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'توقف پاسخ',exact:true}).waitFor({state:'hidden'});
  assert.equal(seenPhoto,true);
  const photoLink=await panel.getByRole('link',{name:'مشاهدهٔ تصویر',exact:true}).getAttribute('href');
  const own=await page.request.get(server.origin+photoLink);
  assert.equal(own.status(),200);
  assert.deepEqual(await own.body(),png);
  await capture(page,'chat-image-mobile-dark.png');

  await panel.getByLabel('انتخاب فایل').setInputFiles({name:documentName,mimeType:'text/plain',buffer:documentBytes});
  await question.press('Enter');
  await panel.getByText('فایل آزمایشی دریافت شد.',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'توقف پاسخ',exact:true}).waitFor({state:'hidden'});
  const documentLink=await panel.getByRole('link',{name:documentName,exact:true}).getAttribute('href');
  const document=await page.request.get(server.origin+documentLink);
  assert.equal(document.status(),200);
  assert.deepEqual(await document.body(),documentBytes);

  const legacy=await page.request.post(server.origin+'/api/erp-assistant',{
    data:{question:legacyPrompt,mode:'chat',conversationId:randomUUID(),requestId:randomUUID()},headers:{Origin:server.origin},
  });
  assert.equal(legacy.status(),200);
  assert.match(await legacy.text(),/پاسخ ذخیره‌شده/);
  server.revokeMonthly();
  await page.reload();
  await open(launcher,page);
  await panel.getByText('پاسخ با دسترسی فعلی قابل مشاهده نیست.',{exact:true}).waitFor();
  assert.equal(await panel.getByText(answer,{exact:true}).count(),0);
  const revoked=await page.request.post(server.origin+'/api/erp-assistant',{
    data:original,headers:{Origin:server.origin},
  });
  assert.equal(revoked.status(),403);
  assert.equal((await revoked.json()).error.code,'ACCESS_DENIED');
  await panel.getByText(legacyAnswer,{exact:true}).waitFor();
  assert.deepEqual(await panel.locator('.erp-assistant-chat-question > p').allTextContents(),[
    monthlyPrompt,'تصویر را توضیح بده.','این فایل را بررسی کن.',legacyPrompt,
  ]);
  await page.setViewportSize({width:390,height:568});
  await panel.getByRole('textbox',{name:'پیام',exact:true}).focus();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});

  await page.goto(server.origin+'/?demo=limited&mode=chat');
  assert.equal((await page.request.get(server.origin+photoLink)).status(),404);
  assert.equal((await page.request.get(server.origin+documentLink)).status(),404);
  assert.deepEqual((await (await page.request.get(server.origin+history)).json()).turns,[]);
});

test('lost final frame recovers from saved history and an unchanged retry replays once', {timeout:90000}, async t=>{
  const questions=[];
  const provider={
    async *respond({allowGeneral,question,beforeModelRequest}) {
      assert.equal(allowGeneral,true);
      await beforeModelRequest();
      questions.push(question);
      if(question==='آزمون خطای قطعی')throw Error('SYNTHETIC_DEFINITE_ERROR');
      yield {type:'delta',text:'پاسخ ثبت‌شدهٔ نمونه برای '+question};
    },
  };
  const {server,page,launcher}=await browserFixture(t,{width:1440,height:950},{provider,withHistory:true});
  const posts=[];
  const truncated=new Set();
  let holdHistory=false;
  let resumeHistory;
  const pausedHistory=new Promise(resolve=>{resumeHistory=resolve;});
  t.after(()=>resumeHistory());
  await page.route(url=>url.pathname==='/api/erp-assistant/history',async route=>{
    if(holdHistory)await pausedHistory;
    await route.continue().catch(()=>undefined);
  });
  await page.route(url=>url.pathname==='/api/erp-assistant',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    const payload=route.request().postDataJSON();
    posts.push(payload);
    if(payload.question==='آزمون خطای قطعی'||truncated.has(payload.requestId))return route.continue();
    const response=await route.fetch();
    const content=await response.text();
    assert.match(content,/"type":"done"/);
    truncated.add(payload.requestId);
    const body=content.split('\n').filter(line=>!line.includes('"type":"done"')).join('\n');
    await route.fulfill({response,body});
  });
  await page.goto(server.origin+'/'+entry);
  const initial=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/erp-assistant/history');
  const {panel}=await open(launcher,page);
  await initial;
  const message=panel.getByRole('textbox',{name:'پیام',exact:true});
  const saved=panel.getByRole('region',{name:'پیام‌های گفتگو',exact:true}).locator('article.erp-assistant-answer');
  const first='پیام با دریافت سابقه';
  await submit(panel,message,first);
  await saved.getByText('پاسخ ثبت‌شدهٔ نمونه برای '+first,{exact:true}).waitFor();
  assert.equal(await message.inputValue(),'');
  assert.equal(await panel.getByRole('alert').count(),0);
  assert.deepEqual(questions,[first]);

  holdHistory=true;
  const second='پیام با تلاش دوباره';
  await submit(panel,message,second);
  assert.equal(await message.inputValue(),'');
  await panel.getByText(second,{exact:true}).waitFor();
  await message.fill('پیش‌نویس پیام بعدی');
  await panel.getByRole('alert').getByText('ارتباط با ERP پیش از پایان پاسخ قطع شد. دوباره تلاش کنید.').waitFor();
  await panel.getByRole('button',{name:'تلاش دوباره',exact:true}).click();
  await panel.getByText('پاسخ ثبت‌شدهٔ نمونه برای '+second,{exact:true}).waitFor();
  await panel.getByRole('button',{name:'توقف پاسخ',exact:true}).waitFor({state:'hidden'});
  holdHistory=false;
  resumeHistory();
  await saved.getByText('پاسخ ثبت‌شدهٔ نمونه برای '+second,{exact:true}).waitFor();
  assert.equal(await message.inputValue(),'پیش‌نویس پیام بعدی');
  assert.equal(await panel.getByText('پاسخ ثبت‌شدهٔ نمونه برای '+second,{exact:true}).count(),1);
  assert.deepEqual(questions,[first,second]);
  assert.equal(posts.filter(post=>post.question===second).length,2);
  assert.equal(posts[1].requestId,posts[2].requestId);
  assert.notEqual(posts[0].requestId,posts[1].requestId);
  assert.ok(posts.every(post=>post.mode==='auto'));

  const failure='آزمون خطای قطعی';
  await submit(panel,message,failure);
  const latest=panel.locator('.erp-assistant-answer').last();
  await latest.getByRole('alert').getByText('دستیار ERP فعلاً پاسخ نمی‌دهد.').waitFor();
  await latest.getByRole('button',{name:'تلاش دوباره',exact:true}).click();
  await latest.getByRole('alert').getByText('دستیار ERP فعلاً پاسخ نمی‌دهد.').waitFor();
  const failed=posts.filter(post=>post.question===failure);
  assert.equal(failed.length,2);
  assert.notEqual(failed[0].requestId,failed[1].requestId);
  assert.deepEqual(questions,[first,second,failure,failure]);
  assert.equal(await panel.getByText(failure,{exact:true}).count(),1);
  const history=await (await page.request.get(server.origin+'/api/erp-assistant/history')).json();
  assert.deepEqual(history.turns.map(turn=>turn.status),['complete','complete','failed','failed']);
});

test('the unified mobile composer downloads both actual report files from the saved account turn', {timeout:90000}, async t=>{
  let providerCalls=0;
  const provider={
    async *respond({tools,beforeModelRequest}) {
      providerCalls++;
      await beforeModelRequest();
      assert.ok(tools.some(tool=>tool.name==='finished_goods_stock_snapshot'));
      const result=yield {type:'tool',name:'finished_goods_stock_snapshot',args:{product:'۱۰ دوقلو'}};
      assert.equal(result.data.productCode,'BPD-10');
      assert.equal(result.data.dateCounts.missing,1);
      yield {type:'delta',text:'موجودی نمونهٔ تروکار ۱۰ دوقلو ۹ عدد است.'};
    },
  };
  let fixture;
  const {server,page,launcher}=await browserFixture(t,{width:390,height:844},{
    provider,withHistory:true,withFinishedGoods:true,seed:value=>{fixture=value;},
  },'dark');
  await page.goto(server.origin+'/?demo=limited&mode=chat');
  const {panel,question}=await open(launcher,page);
  await submit(panel,question,'Mojoodie 10 e doghuloro excell va pdf kon bede ba tarikh tolidash');
  const group=panel.getByRole('group',{name:'فایل‌های گزارش'});
  for(const [label,extension,magic] of [['دریافت اکسل','xlsx','PK'],['دریافت PDF','pdf','%PDF-']]){
    const response=page.waitForResponse(item=>item.url().includes('/api/erp-assistant/export?')&&item.request().method()==='GET');
    const pending=page.waitForEvent('download');
    void pending.catch(()=>undefined);
    await group.getByRole('link',{name:label,exact:true}).click();
    const received=await response;
    assert.equal(received.status(),200,received.ok()?undefined:await received.text());
    const download=await pending;
    assert.match(download.suggestedFilename(),new RegExp('BPD-10\\.'+extension+'$'));
    assert.equal(await download.failure(),null);
    assert.equal((await readFile(await download.path())).subarray(0,magic.length).toString(),magic);
  }
  await page.reload();
  await open(launcher,page);
  await panel.getByRole('group',{name:'فایل‌های گزارش'}).getByRole('link',{name:'دریافت PDF',exact:true}).waitFor();
  assert.equal(providerCalls,1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await capture(page,'chat-reports-mobile-dark.png');

  await page.evaluate(()=>Object.defineProperty(window,'BpaNativePush',{value:{},configurable:true}));
  const preflight=page.waitForResponse(response=>response.url().includes('/api/erp-assistant/export?')&&response.request().method()==='HEAD');
  const sameOriginDownload=page.waitForEvent('download');
  await group.getByRole('link',{name:'دریافت PDF',exact:true}).click();
  assert.equal((await preflight).status(),204);
  const nativePath=await sameOriginDownload;
  assert.ok(nativePath.url().startsWith(server.origin+'/api/erp-assistant/export?'));
  assert.equal((await readFile(await nativePath.path())).subarray(0,5).toString(),'%PDF-');
  await page.evaluate(()=>Reflect.deleteProperty(window,'BpaNativePush'));

  fixture.sql.exec("UPDATE inventory_items SET current_qty=10 WHERE id='FIN-ITEM'");
  let invalidDownloads=0;
  page.on('download',()=>{invalidDownloads++;});
  const changed=page.waitForResponse(response=>response.url().includes('/api/erp-assistant/export?')&&response.status()===409);
  await group.getByRole('link',{name:'دریافت اکسل',exact:true}).click();
  await changed;
  await group.getByRole('alert').getByText(/گزارش تازه بگیرید/).waitFor();
  assert.equal(invalidDownloads,0);
  assert.equal(await panel.isVisible(),true);
});


test('authorized workspace, operational and sensitive citations survive history while withdrawn membership is redacted', {timeout:90000}, async t=>{
  let fixture;
  const provider={
    async *respond({tools,question}) {
      if (question.includes('پروژه')) {
        assert.ok(tools.find(tool=>tool.name==='workspace_report')?.parameters.properties.resource.enum.includes('projects'));
        const result=yield {type:'tool',name:'workspace_report',args:{resource:'projects'}};
        assert.deepEqual(result.data.rows.map(row=>row.title),['پروژه مجاز نمونه']);
        yield {type:'delta',text:result.data.rows[0].title};
      } else if (question.includes('محصول')) {
        assert.ok(tools.find(tool=>tool.name==='operational_report')?.parameters.properties.resource.enum.includes('products'));
        const productCode=question.includes('ناشناخته')?'BROWSER-NONE-10':'BROWSER-ERP-10';
        const result=yield {type:'tool',name:'operational_report',args:{resource:'products',filters:{productCode}}};
        yield {type:'delta',text:result.data.rows[0]?.name??'ردیفی برای این کد پیدا نشد.'};
      } else if (question.includes('تهران')) {
        assert.ok(tools.find(tool=>tool.name==='sensitive_report')?.parameters.properties.dataset.enum.includes('tehran_payments'));
        const result=yield {type:'tool',name:'sensitive_report',args:{dataset:'tehran_payments',from:'1405/08/01',to:'1405/08/30'}};
        assert.deepEqual(result.data.rows.map(row=>row.credit),[125]);
        yield {type:'delta',text:'یک پرداخت نمونهٔ تهران در این بازه ثبت شده است.'};
      } else {
        assert.ok(tools.find(tool=>tool.name==='sensitive_report')?.parameters.properties.dataset.enum.includes('organization_chat'));
        const result=yield {type:'tool',name:'sensitive_report',args:{
          dataset:'organization_chat',conversationId:'BROWSER-CHAT',from:'2026-11-27T00:00:00Z',to:'2026-11-29T00:00:00Z',
        }};
        assert.equal(result.data.rows.length,1);
        assert.doesNotMatch(JSON.stringify(result),/PRIVATE-HIDDEN|PRIVATE-MESSAGE/);
        yield {type:'delta',text:'یک پیام سازمانی نمونه در دامنهٔ شماست.'};
      }
    },
  };
  const seed=value=>{
    fixture=value;
    const grant=fixture.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES(?,?,?,1)
      ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`);
    for(const scope of ['dashboard','dashboard:tasks','bom','chat']){
      grant.run('ASSISTANT-MATRIX-'+scope,'نقش بدون مجوز برنامه',scope);
    }
    grant.run('ASSISTANT-MATRIX-CHAT-PLANNER','مسئول برنامه‌ریزی','chat');
    fixture.sql.exec("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,description,credit,entry_source,created_by_user_id,created_by_name) VALUES('BROWSER-TEHRAN','','1405/08/02','payment','نمونه',125,'tehran','usr-milad-zamani','نمونه')");
    fixture.sql.exec(`INSERT INTO task_projects(id,title,owner_user_id,created_by_user_id,created_by_name)
      VALUES('BROWSER-PROJECT','پروژه مجاز نمونه','usr-milad-zamani','usr-milad-zamani','نمونه'),
        ('PRIVATE-HIDDEN-PROJECT','PRIVATE-HIDDEN','usr-milad-zamani','usr-milad-zamani','نمونه');
      INSERT INTO task_project_members(project_id,user_id,added_by_user_id)
        VALUES('BROWSER-PROJECT','other','usr-milad-zamani');
      INSERT INTO products(id,code,name) VALUES('BROWSER-REPORT-PRODUCT','BROWSER-ERP-10','محصول مجاز نمونه');
      INSERT INTO conversations(id,type,title,created_by_user_id,created_by_name)
        VALUES('BROWSER-CHAT','group','گفت‌وگوی مجاز نمونه','usr-milad-zamani','نمونه');
      INSERT INTO conversation_members(id,conversation_id,user_id,role,last_read_at)
        VALUES('BROWSER-MEMBER','BROWSER-CHAT','other','member','untouched');
      INSERT INTO conversation_messages(id,conversation_id,sender_user_id,sender_name,body,deleted_at,created_at)
        VALUES('PRIVATE-MESSAGE-ID','BROWSER-CHAT','other','آزمایشی','پیام مجاز نمونه','','2026-11-28 01:02:00'),
          ('PRIVATE-MESSAGE-REMOVED','BROWSER-CHAT','other','آزمایشی','PRIVATE-HIDDEN','2026-11-28 01:04:00','2026-11-28 01:03:00');`);
  };
  const {server,page,launcher}=await browserFixture(t,{width:1440,height:920},{provider,withHistory:true,seed});
  await page.goto(server.origin+'/?demo=limited&mode=chat');
  let {panel,question}=await open(launcher,page);
  const submitWithSource=async (prompt,answer,label,href)=>{
    await submit(panel,question,prompt);
    await panel.getByText(answer,{exact:true}).waitFor();
    await openSources(panel, { latest:true });
    assert.equal(await panel.getByRole('link',{name:label,exact:true}).last().getAttribute('href'),href);
    await question.waitFor();
    await panel.getByRole('button',{name:'توقف پاسخ',exact:true}).waitFor({state:'hidden'});
  };
  await submitWithSource('پروژه‌های مجازم را بگو','پروژه مجاز نمونه','پروژه‌های مجاز','/?view=tasks');
  await submitWithSource('اطلاعات ساختار محصول BROWSER-ERP-10 را بگو','محصول مجاز نمونه','محصولات','/?view=bom');
  await submitWithSource('پیام‌های گفت‌وگوی سازمانی نمونه را بگو','یک پیام سازمانی نمونه در دامنهٔ شماست.','گفت‌وگوی سازمانی','/?view=chat');
  await submitWithSource('ساختار محصول با کد ناشناخته را بخوان','ردیفی برای این کد پیدا نشد.','محصولات','/?view=bom');
  await page.reload();
  ({panel,question}=await open(launcher,page));
  await openSources(panel);
  for(const [label,href] of [['پروژه‌های مجاز','/?view=tasks'],['محصولات','/?view=bom'],['گفت‌وگوی سازمانی','/?view=chat']]) {
    const link=panel.getByRole('link',{name:label,exact:true}).last();
    await link.waitFor();
    assert.equal(await link.getAttribute('href'),href);
  }
  assert.doesNotMatch(await panel.innerText(),/PRIVATE-HIDDEN|PRIVATE-MESSAGE/);
  assert.equal(fixture.sql.prepare("SELECT last_read_at FROM conversation_members WHERE id='BROWSER-MEMBER'").get().last_read_at,'untouched');
  await capture(page,'chat-authorized-reports-desktop-light.png');

  await page.goto(server.origin+'/?demo=planner&mode=chat');
  ({panel,question}=await open(launcher,page));
  await submit(panel,question,'پیام‌های گفت‌وگوی سازمانی نمونه را بگو');
  await panel.getByRole('alert').getByText('مجوز فعلی مشاهدهٔ این اطلاعات کافی نیست.').waitFor();
  assert.equal(await panel.getByRole('link',{name:'گفت‌وگوی سازمانی',exact:true}).count(),0);

  fixture.sql.exec("DELETE FROM conversation_members WHERE id='BROWSER-MEMBER'");
  await page.goto(server.origin+'/?demo=limited&mode=chat');
  ({panel}=await open(launcher,page));
  await openSources(panel);
  await panel.getByRole('link',{name:'پروژه‌های مجاز',exact:true}).waitFor();
  assert.equal(await panel.getByRole('link',{name:'گفت‌وگوی سازمانی',exact:true}).count(),0);
  assert.equal(await panel.getByText('یک پیام سازمانی نمونه در دامنهٔ شماست.',{exact:true}).count(),0);

  fixture.sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)')
    .run(factoryManagerAccountId,'browser-synthetic-manager','مدیر نمونه',factoryManagerRole);
  fixture.sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES(?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1')
    .run('BROWSER-MANAGER-OVERVIEW',factoryManagerRole,factoryManagerScope);
  fixture.sql.prepare("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES(?,'finance:tehran-payments',1,0,0,0,'usr-milad-zamani')")
    .run(factoryManagerAccountId);
  fixture.sql.prepare("INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES('user',?,'finance:tehran-payments','export',1)")
    .run(factoryManagerAccountId);
  fixture.sql.prepare("UPDATE app_sessions SET user_id=? WHERE id='SYN-other'").run(factoryManagerAccountId);
  await page.goto(server.origin+'/?demo=limited&mode=chat');
  ({panel,question}=await open(launcher,page));
  await submitWithSource('پرداخت‌های تهران در آبان را بگو','یک پرداخت نمونهٔ تهران در این بازه ثبت شده است.','پرداخت از تهران','/?view=tehran-payments');
  await page.reload();
  ({panel}=await open(launcher,page));
  await openSources(panel);
  const managerSource=panel.getByRole('link',{name:'پرداخت از تهران',exact:true});
  await managerSource.waitFor();
  assert.equal(await managerSource.getAttribute('href'),'/?view=tehran-payments');
  assert.equal(await panel.getByRole('link',{name:'پروژه‌های مجاز',exact:true}).count(),0);
});
