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

test('recorders and assigned reviewers edit requests and decide reasoned amendments independently', {timeout:140000},async t=>{
  const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','xlsx-js-style','qrcode']});
  const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(async()=>{await browser.close();await server.close();});
  const rows=[
    {kind:'leave',noun:'مرخصی',record:'L-SELF',pending:'L-TEAM',proposal:'LEAVE-AMEND-1',revision:2,url:(role)=>'leave-write.html?actor=amend-'+role},
    {kind:'overtime',noun:'اضافه‌کاری',record:'W1',pending:'W2',proposal:'WORK-AMEND-1',revision:2,url:(role)=>'personnel-work-edit.html?amend='+role},
  ];
  for(const [index,width] of [1440,390].entries())for(const {kind,noun,record,pending,proposal,revision,url} of rows){
    const page=await browser.newPage({viewport:{width,height:950}});
    page.setDefaultTimeout(10000);
    const open=role=>page.goto(server.url+'/tests/fixtures/'+url(role),{waitUntil:'commit'});
    const original=page.locator(`tr[data-workbench-record="${record}"]`);
    const inReview=page.locator(`tr[data-workbench-record="${pending}"]`);
    const editPending=inReview.getByRole('button',{name:'ویرایش درخواست '+noun,exact:true});
    const requestAmendment=original.getByRole('button',{name:'درخواست اصلاح '+noun,exact:true});
    const expand=async row=>{
      const details=row.getByRole('button',{name:'نمایش جزئیات'});
      if(await details.isVisible())await details.click();
    };
    const fields=kind==='leave'?page.locator('#payroll-leave-form'):page.getByRole('dialog',{name:'ویرایش کارکرد'});
    const notes=fields.locator('[name=notes]');
    const endHour=fields.getByLabel(kind==='leave'?'ساعت پایان مرخصی':'ساعت پایان کارکرد',{exact:true});
    const writes=()=>page.evaluate(()=>window.__leaveWrites||window.__workWrites);
    await open('recorder');await inReview.waitFor();await expand(inReview);await editPending.click();
    await notes.fill('ویرایش درخواست منتظر تأیید');
    await fields.getByRole('button',{name:'ذخیرهٔ ویرایش درخواست',exact:true}).click();
    await inReview.getByText('ویرایش درخواست منتظر تأیید',{exact:true}).waitFor();
    assert.equal((await writes())[0].action,'edit-'+kind+'-request');
    assert.equal('personnelId' in (await writes())[0],false);
    assert.equal('leaveCategory' in (await writes())[0],false);
    await expand(original);await requestAmendment.click();
    await endHour.selectOption('19');
    const submit=fields.getByRole('button',{name:'ارسال اصلاحیه برای تأیید',exact:true});
    await submit.click();
    assert.equal((await writes()).length,1,'original cannot be replaced without a reason');
    await fields.getByLabel('دلیل اصلاح',{exact:true}).fill('خطا');
    await submit.click();
    await original.getByText('اصلاحیه در انتظار تأیید سرپرست',{exact:true}).waitFor();
    assert.match(await original.locator('[data-label="ساعت"]').textContent(),/18:00|۱۸:۰۰/);
    const readback=original.getByRole('group',{name:'جزئیات اصلاحیه'});
    const effective=readback.getByText(/^ثبت فعلی/),proposed=readback.getByText(/^پیشنهاد/);
    await effective.waitFor();await proposed.waitFor();
    assert.match(await effective.textContent(),/۱۸:۰۰|18:00/,`${kind} ${width} current hours`);
    assert.match(await proposed.textContent(),/۱۹:۰۰|19:00/,`${kind} ${width} proposed hours`);
    assert.equal((await writes())[1].reason,'خطا');
    assert.equal(await original.getByRole('button',{name:/تأیید.*اصلاحیه|درخواست اصلاح/,includeHidden:true}).count(),0);
    await open('reviewer');await inReview.waitFor();await expand(inReview);
    await editPending.waitFor();
    await expand(original);
    await original.getByText('اصلاحیه در انتظار تأیید نهایی',{exact:true}).waitFor();
    const reject=index===0;
    await original.getByRole('button',{name:reject?'رد اصلاحیه':'تأیید نهایی اصلاحیه',exact:true}).click();
    const decision=page.getByRole('dialog',{name:reject?'رد اصلاحیه':'تأیید اصلاحیه',exact:true});
    if(reject)await decision.getByLabel('دلیل رد').fill('دلیل آزمایشی رد اصلاحیه');
    await decision.getByRole('button',{name:reject?'رد اصلاحیه':'تأیید اصلاحیه',exact:true}).click();
    await original.getByText(reject?'اصلاحیه رد شد':'اصلاحیه تأیید شد',{exact:true}).waitFor();
    const [post]=await writes();
    assert.equal(post.action,(reject?'reject':'approve')+'-'+kind+'-amendment');
    assert.equal(post.id,record);assert.equal(post.amendmentId,proposal);assert.equal(post.expectedRevision,revision);
    assert.match(await original.locator('[data-label="ساعت"]').textContent(),reject?/18:00|۱۸:۰۰/:/19:00|۱۹:۰۰/);
    await expand(inReview);await editPending.click();
    await notes.fill('ویرایش بازبین تعیین‌شده');
    await fields.getByRole('button',{name:'ذخیرهٔ ویرایش درخواست',exact:true}).click();
    await inReview.getByText('ویرایش بازبین تعیین‌شده',{exact:true}).waitFor();
    assert.equal((await writes())[1].action,'edit-'+kind+'-request');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await open('view');await original.waitFor();await expand(original);
    await original.getByText('اصلاحیه در انتظار تأیید نهایی',{exact:true}).waitFor();
    assert.equal(await original.getByRole('button',{name:/اصلاحیه|ویرایش درخواست/,includeHidden:true}).count(),0);
    await page.close();
  }
});
