import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import '../scripts/browser-test-runtime.mjs';
import { startErpAssistantPreview } from './fixtures/erp-assistant-preview-server.mjs';

const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.BPA_BROWSER_ARTIFACT_ROOT || 'output/erp-assistant-mobile-layout';
const lastRowCode = 'AP-DEMO-09-R8';
const unverifiedText = 'این جمله از مدل می‌آید و در گزارش سامانه ثبت نشده است.';
let server, browser;

test.before(async () => {
  const provider = {
    async *respond() {
      const report = yield { type: 'tool', name: 'monthly_production_shortages', args: { planCode: 'AP-DEMO-09' } };
      assert.equal(report.data.plans.length,8);
      yield { type: 'delta', text: unverifiedText };
    },
  };
  server = await startErpAssistantPreview({provider,withHistory:true,seed:({sql})=>{
    // Populate a complete report in the authorized SQLite fixture. The assistant
    // builds the long answer from these rows, while provider text is discarded.
    const add = sql.prepare(`INSERT INTO production_plans(id,plan_code,plan_batch_code,plan_month,product_name,product_id,target_count,start_date,due_date,created_by_user_id,created_by_name)
      SELECT ?,?,plan_batch_code,plan_month,?,product_id,target_count,start_date,due_date,created_by_user_id,created_by_name FROM production_plans WHERE id='PLAN'`);
    for(let i=2;i<=8;i++) {
      const name = `تروکار ۱۰ دوقلو، برنامهٔ نمونهٔ بسته‌بندی و کنترل کیفیت برای ردیف ${i} در نوبت پایانی گزارش تولید ماهانهٔ آزمایشی`;
      add.run('PLAN-LAYOUT-'+i,'AP-DEMO-09-R'+i,name);
    }
  }});
  browser = await chromium.launch({headless:true});
  await mkdir(output,{recursive:true});
});

test.after(async () => {
  await browser?.close();
  await server?.close();
});

for (const [width,height,colorScheme] of [[320,610,'light'],[390,844,'dark'],[574,1280,'light'],[1440,950,'dark']]) {
  test(`assistant docking and focus at ${width}×${height} ${colorScheme}`,{timeout:60000},async t => {
    const page = await browser.newPage({viewport:{width,height},colorScheme});
    t.after(()=>page.close());
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(server.origin+'/?demo=planner&mode=chat');
    if(width===574) {
      await page.evaluate(()=>{
        document.getElementById('root').classList.add('app-shell');
        const nav=document.querySelector('.assistant-preview-mobile');
        nav.classList.add('mobile-nav');
        nav.style.minHeight='88px';
      });
    }
    const launcher = page.getByRole('button',{name:'دستیار ERP',exact:true});
    await launcher.click();
    const panel = page.getByRole('dialog',{name:'دستیار ERP',exact:true});
    const close = panel.getByRole('button',{name:'بستن دستیار',exact:true});
    const composer = panel.getByRole('textbox',{name:'پیام',exact:true});
    const content = panel.getByRole('region',{name:'پیام‌های گفتگو',exact:true});
    const editor = panel.locator('form');
    await composer.waitFor();
    assert.equal(await panel.evaluate(el=>getComputedStyle(el).direction),'rtl');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);

    if(width>760) {
      assert.equal(await launcher.isVisible(),true);
      const panelBox=await panel.boundingBox(),launcherBox=await launcher.boundingBox();
      assert.ok(panelBox.y+panelBox.height<launcherBox.y);
      assert.ok(panelBox.width>=680&&panelBox.height>=620,`desktop workspace is ${panelBox.width}×${panelBox.height}`);
    } else {
      const nav = page.getByRole('navigation',{name:'دسترسی سریع موبایل',exact:true});
      const panelBox=await panel.boundingBox(),navBox=await nav.boundingBox();
      const gap=navBox.y-panelBox.y-panelBox.height;
      await page.screenshot({path:join(output,`assistant-${width}-open-${colorScheme}.png`)});
      assert.ok(gap>=4&&gap<=12,`sheet/navigation gap is ${gap}px`);
      assert.ok(panelBox.y<=16,`mobile workspace starts at ${panelBox.y}px`);
      assert.equal(await launcher.isVisible(),false);
      assert.ok((await close.boundingBox()).height>=44);
      if(width===574) {
        await nav.evaluate(el=>{el.style.minHeight='104px';});
        await page.waitForFunction(()=>{
          const nav=document.querySelector('.mobile-nav');
          const panel=document.querySelector('.erp-assistant-panel');
          return Math.abs(nav.getBoundingClientRect().top-panel.getBoundingClientRect().bottom-8)<1;
        });
      }
    }

    await composer.click();
    assert.equal(await composer.evaluate(el=>el===document.activeElement),true);
    const prompt = 'کسری برنامهٔ آزمایشی AP-DEMO-09 را برای نمای ' + width + ' شرح بده.';
    await composer.fill(prompt);
    await panel.getByRole('button',{name:'ارسال پرسش',exact:true}).click();
    const savedAnswer = content.getByRole('article').filter({has:page.getByText(prompt,{exact:true})});
    const answerText = savedAnswer.locator('.erp-assistant-chat-text');
    await answerText.getByText(new RegExp(lastRowCode)).waitFor();
    assert.doesNotMatch(await answerText.innerText(),new RegExp(unverifiedText));
    await page.waitForFunction(()=>document.querySelector('.erp-assistant-transcript').scrollHeight>document.querySelector('.erp-assistant-transcript').clientHeight);
    await content.evaluate(el=>{el.scrollTop=0;});
    const box=await content.boundingBox();
    const before=await editor.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.wheel(0,Math.ceil(box.height));
    await page.waitForFunction(()=>document.querySelector('.erp-assistant-transcript').scrollTop>0);
    assert.equal((await editor.boundingBox()).y,before.y);
    assert.equal(await page.evaluate(()=>scrollY),0);
    await close.waitFor();
    await page.screenshot({path:join(output,`assistant-${width}-conversation-${colorScheme}.png`)});

    if(width===390) {
      await composer.click();
      await page.evaluate(()=>{
        const viewport=window.visualViewport;
        Object.defineProperties(viewport,{height:{configurable:true,value:380},offsetTop:{configurable:true,value:35}});
        viewport.dispatchEvent(new Event('resize'));
      });
      await page.waitForFunction(()=>{
        const rect=document.querySelector('.erp-assistant-panel').getBoundingClientRect();
        const input=document.querySelector('.erp-assistant-form textarea').getBoundingClientRect();
        const send=document.querySelector('.erp-assistant-form [type="submit"]').getBoundingClientRect();
        return rect.top>=visualViewport.offsetTop && rect.bottom<=visualViewport.offsetTop+visualViewport.height
          && input.top>=rect.top && send.bottom<=rect.bottom;
      });
      assert.equal(await composer.evaluate(el=>el===document.activeElement),true);
      await page.screenshot({path:join(output,'assistant-390-keyboard-simulated.png')});
    }
    await close.click();
    await panel.waitFor({state:'hidden'});
    await launcher.waitFor();
    assert.equal(await launcher.evaluate(el=>el===document.activeElement),true);
    assert.deepEqual(errors,[]);
  });
}
