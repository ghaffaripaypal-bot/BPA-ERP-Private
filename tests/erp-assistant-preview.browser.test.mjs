import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import '../scripts/browser-test-runtime.mjs';
import { startErpAssistantPreview } from './fixtures/erp-assistant-preview-server.mjs';

const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.BPA_BROWSER_ARTIFACT_ROOT || 'output/erp-assistant-preview';

async function fixture(t, demo, viewport, colorScheme = 'light') {
  const server = await startErpAssistantPreview();
  t.after(()=>server.close());
  const browser = await chromium.launch({ headless:true });
  t.after(()=>browser.close());
  const page = await browser.newPage({ viewport, colorScheme });
  const errors = [];
  const outside = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (new URL(request.url()).origin !== server.origin) outside.push(request.url()); });
  t.after(() => {
    assert.deepEqual(errors, []);
    assert.deepEqual(outside, []);
  });
  assert.equal((await page.goto(server.origin + '/?demo=' + demo)).status(), 200);
  const launcher = page.getByRole('button', { name:'دستیار ERP', exact:true });
  await launcher.click();
  const panel = page.getByRole('dialog', { name:'دستیار ERP' });
  await panel.waitFor();
  return { page, launcher, panel, server };
}

async function capture(page, filename) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await mkdir(output,{recursive:true});
  await page.screenshot({path:join(output,filename),fullPage:true});
}

async function contrast(panel) {
  return panel.evaluate(root => {
    const selectors = [
      'h2','[aria-pressed="true"]','input','[type="submit"]','h3','.erp-assistant-source a','time',
    ];
    function luminance(color) {
      const weights = [0.2126, 0.7152, 0.0722];
      return color.match(/\d+/g).slice(0,3).reduce((sum,value,index) => {
        const channel = Number(value) / 255;
        return sum + weights[index] * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
      },0);
    }
    return selectors.map(selector => {
      const element = root.querySelector(selector);
      let background = element;
      while (getComputedStyle(background).backgroundColor === 'rgba(0, 0, 0, 0)') {
        background = background.parentElement;
      }
      const text = luminance(getComputedStyle(element).color);
      const surface = luminance(getComputedStyle(background).backgroundColor);
      return (Math.max(text,surface) + 0.05) / (Math.min(text,surface) + 0.05);
    });
  });
}

const submit = panel => panel.getByRole('button',{name:'خواندن اطلاعات',exact:true}).click();
async function weekly(panel) {
  await panel.getByRole('button',{name:'علت توقف تزریق',exact:true}).click();
  await panel.getByRole('textbox',{name:'تاریخ هفته',exact:true}).fill('۱۴۰۵/۰۹/۱۴');
  await submit(panel);
}
async function monthly(panel) {
  await panel.getByRole('button',{name:'کسری برنامهٔ تولید',exact:true}).click();
  await panel.getByRole('textbox',{name:'کد برنامه',exact:true}).fill('AP-DEMO-09');
  await submit(panel);
}

test('desktop planner receives actual held and shortage results, source links and read timestamp', {timeout:90000},async t=>{
  const {page,panel,launcher,server}=await fixture(t,'planner',{width:1440,height:950});
  const date=panel.getByRole('textbox',{name:'تاریخ هفته',exact:true});
  assert.equal(await date.evaluate(el=>el===document.activeElement),true);
  assert.equal(await panel.evaluate(el=>getComputedStyle(el).direction),'rtl');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const element of [launcher,date,panel.getByRole('heading',{name:'دستیار ERP'})]) {
    const font = await element.evaluate(el => {
      const style = getComputedStyle(el);
      return {family:style.fontFamily,weight:style.fontWeight,loaded:document.fonts.check('400 15px "BPA-Vazir"','دستیار')};
    });
    assert.match(font.family,/^"?BPA-Vazir/);
    assert.equal(font.weight,'400');
    assert.equal(font.loaded,true);
  }
  assert.equal((await page.request.get(server.origin+'/package.json')).status(),404);
  const origin=server.origin;
  const weeklyResponse=page.waitForResponse(res=>res.url()===origin+'/__erp-assistant-preview/run');
  await weekly(panel);
  const week=await weeklyResponse;
  assert.equal(week.status(),200);
  assert.equal((await week.json()).tool,'injection_weekly_holds');
  await panel.getByRole('heading',{name:'قطعهٔ نمونه',exact:true}).waitFor();
  await panel.getByText('قالب فعال و تطبیق‌یافته برای این قطعه موجود نیست.',{exact:true}).waitFor();
  const weeklySource=panel.getByRole('link',{name:'پیشنهاد هفتگی تزریق',exact:true});
  assert.equal(await weeklySource.getAttribute('href'),'/?view=material-needs&planning=suggestion');
  const stamp=await panel.locator('time[datetime]').getAttribute('datetime');
  assert.equal(new Date(stamp).toISOString(),stamp);
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  assert.equal(await launcher.evaluate(el=>el===document.activeElement),true);
  await launcher.click();

  const monthlyResponse=page.waitForResponse(res=>res.url()===origin+'/__erp-assistant-preview/run');
  await monthly(panel);
  const plan=await monthlyResponse;
  assert.equal(plan.status(),200);
  const report=await plan.json();
  assert.equal(report.tool,'monthly_production_shortages');
  assert.equal(report.data.plans[0].complete,false);
  assert.ok(report.data.plans[0].reasons.some(reason=>reason.code==='current-bom-estimate'));
  await panel.getByText('AP-DEMO-09',{exact:true}).waitFor();
  await panel.getByText(/برآوردی بر پایهٔ نسخهٔ فعال محصول است/).first().waitFor();
  const link=panel.getByRole('link',{name:'کسری قطعات برنامهٔ تولید',exact:true});
  assert.equal(await link.getAttribute('href'),'/?view=plan');
  const lightContrast = await contrast(panel);
  assert.ok(lightContrast.every(ratio=>ratio>=4.5),JSON.stringify(lightContrast));
  console.log('Assistant light minimum contrast',Math.min(...lightContrast).toFixed(2));
  await capture(page,'desktop.png');
  await link.click();
  await page.waitForURL(origin+'/?view=plan');
  await page.getByRole('heading',{name:'برنامهٔ تولید',exact:true}).waitFor();
});

test('mobile panel leaves bottom navigation usable and renders exact held results', {timeout:90000}, async t=>{
  const {page,panel}=await fixture(t,'planner',{width:390,height:844});
  await weekly(panel);
  await panel.getByRole('link',{name:'پیشنهاد هفتگی تزریق',exact:true}).waitFor();
  const menu=page.getByRole('navigation',{name:'دسترسی سریع موبایل',exact:true});
  const [dialogBox,menuBox]=await Promise.all([panel.boundingBox(),menu.boundingBox()]);
  assert.ok(dialogBox&&menuBox);
  assert.ok(dialogBox.y+dialogBox.height<menuBox.y);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await capture(page,'mobile.png');
  await panel.getByRole('button',{name:'بستن دستیار',exact:true}).click();
  await panel.waitFor({state:'hidden'});
  await menu.getByRole('link',{name:'نمای کلی',exact:true}).click();
  await page.waitForURL(/view=dashboard$/);
});

test('real fixture denies both tools by role and shows expired-session state without an answer', {timeout:90000},async t=>{
  const {page,panel,launcher,server}=await fixture(t,'limited',{width:390,height:844});
  for(const action of [weekly,monthly]){
    const denied=page.waitForResponse(res=>res.url().endsWith('/__erp-assistant-preview/run'));
    await action(panel);
    assert.equal((await denied).status(),403);
    await panel.getByRole('alert').filter({hasText:'شما مجوز دسترسی به این بخش را ندارید.'}).waitFor();
    assert.equal(await panel.locator('time').count(),0);
  }
  await page.goto(server.origin+'/?demo=expired');
  await launcher.click();
  const denied=page.waitForResponse(res=>res.url().endsWith('/__erp-assistant-preview/run'));
  await weekly(panel);
  assert.equal((await denied).status(),401);
  await panel.getByRole('alert').getByText('نشست فعال سامانه لازم است.').waitFor();
  assert.equal(await panel.locator('time').count(),0);
});

test('dark preview reads by Persian month and keeps the active report readable', {timeout:90000}, async t=>{
  const {page,panel,server}=await fixture(t,'planner',{width:1440,height:950},'dark');
  assert.equal(await page.locator('html').getAttribute('data-bpa-theme'),'dark');
  await panel.getByRole('button',{name:'کسری برنامهٔ تولید',exact:true}).click();
  await panel.getByRole('combobox',{name:'مبنای جست‌وجو',exact:true}).selectOption('month');
  await panel.getByRole('textbox',{name:'ماه برنامه',exact:true}).fill('آذر ۱۴۰۵');
  await submit(panel);
  await panel.getByText('AP-DEMO-09',{exact:true}).waitFor();
  const source=panel.getByRole('link',{name:'کسری قطعات برنامهٔ تولید',exact:true});
  await source.waitFor();
  const href=await source.getAttribute('href');
  const target=new URL(href,server.origin);
  assert.equal(target.searchParams.get('view'),'plan');
  assert.equal(target.searchParams.get('planningMonth'),'1405/09');
  const darkContrast=await contrast(panel);
  assert.ok(darkContrast.every(ratio=>ratio>=4.5),JSON.stringify(darkContrast));
  console.log('Assistant dark minimum contrast',Math.min(...darkContrast).toFixed(2));
  await capture(page,'desktop-dark.png');
});

test('pending calls show status and disconnected requests give a scoped retry message', {timeout:90000},async t=>{
  const {page,panel}=await fixture(t,'planner',{width:390,height:844});
  let release;
  const delay=new Promise(resolve=>{release=resolve;});
  t.after(()=>release());
  await page.route('**/__erp-assistant-preview/run',async route=>{
    await delay;
    await route.abort('internetdisconnected');
  });
  await weekly(panel);
  await panel.getByRole('status').getByText('در حال خواندن اطلاعات').waitFor();
  assert.equal(await panel.getByRole('button',{name:'خواندن اطلاعات',exact:true}).isDisabled(),true);
  release();
  await panel.getByRole('alert').getByText('ارتباط با سامانه برقرار نشد. دوباره تلاش کنید.').waitFor();
  assert.equal(await panel.getByRole('button',{name:'خواندن اطلاعات',exact:true}).isEnabled(),true);
});
