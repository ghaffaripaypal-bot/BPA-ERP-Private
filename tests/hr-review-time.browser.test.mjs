import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');

test('factory manager adjusts hours before a separate final decision on leave and overtime', {timeout:120000},async t=>{
  const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','xlsx-js-style','qrcode']});
  const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(async()=>{await browser.close();await server.close();});
  for(const [kind,path] of [['leave','leave-write.html?actor=reviewer'],['work','personnel-work-edit.html?finalReview']]){
    for(const width of [1440,390]){
      const page=await browser.newPage({viewport:{width,height:950}});
      await page.goto(server.url+'/tests/fixtures/'+path,{waitUntil:'commit'});
      const row=page.locator('tr[data-workbench-record="'+(kind==='leave'?'L-TEAM':'W1')+'"]');
      await row.waitFor();
      const edit=row.getByRole('button',{name:'اصلاح ساعت',exact:true});
      const details=row.getByRole('button',{name:'نمایش جزئیات'});
      if(await details.isVisible()&&!await edit.isVisible())await details.click();
      await edit.click();
      const form=row.getByRole('form',{name:'اصلاح ساعت درخواست'});
      const save=form.getByRole('button',{name:'ذخیره ساعت',exact:true});
      assert.equal(await save.isEnabled(),false);
      await form.getByLabel('ساعت پایان اصلاح‌شده',{exact:true}).selectOption('15');
      await save.click();await form.getByRole('alert').waitFor();
      await form.getByLabel('ساعت پایان اصلاح‌شده',{exact:true}).selectOption('19');
      if(process.env.BPA_HR_REVIEW_SCREENSHOTS){
        await row.screenshot({path:join(process.env.BPA_HR_REVIEW_SCREENSHOTS,kind+'-review-'+width+'.png')});
      }
      await save.click();await form.waitFor({state:'detached'});
      const decision=row.getByRole('button',{name:kind==='leave'?'تأیید نهایی':'تأیید',exact:true});
      await decision.click();
      if(kind==='leave')await page.getByRole('dialog').getByRole('button',{name:'تأیید درخواست',exact:true}).click();
      await edit.waitFor({state:'detached'});
      const writes=await page.evaluate(()=>window.__leaveWrites||window.__workWrites);
      assert.deepEqual(writes.map(r=>r.action),['adjust-'+kind+'-time','approve-'+kind]);
      assert.equal(writes[0].endTime,'19:00');assert.notEqual(writes[0].expectedRevision,writes[1].expectedRevision);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
      await page.close();
    }
  }
});
