import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
async function fixtureApi(){
 const file=new URL('leave-write-scope.test.mjs',import.meta.url);
 let source=fs.readFileSync(file,'utf8').split('\ntest(')[0];
 source=source.replace("const root=new URL('../',import.meta.url)",`const root=new URL(${JSON.stringify(new URL('../',import.meta.url).href)})`).replace("from 'typescript'",'from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 source=source.replace(/from (['"])(\.\.?\/[^'"]+)\1/g,(_,quote,relative)=>'from '+JSON.stringify(new URL(relative,file).href));
 return import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {fixture,api,registeredTeamAbsence};export const sql=()=>db;\n// '+crypto.randomUUID()).toString('base64'));
}
test('FIN17 actual Payroll UI exposes only permitted workforce and self for Azizi and Yazdan, with API-backed registration at 1440/390',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  for(const width of [1440,390])for(const userId of ['usr-azizi','usr-yazdan']){
   const support=await fixtureApi();await support.fixture(userId);const db=support.sql(),page=await browser.newPage({viewport:{width,height:1100}}),writes=[],errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/api/payroll**',async route=>{const r=route.request();if(r.method()==='POST')writes.push(JSON.parse(r.postData()));const response=await support.api[r.method()](new Request(r.url(),{method:r.method(),...(r.method()==='POST'?{body:r.postData()}:{} )}));await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});});
   await page.goto(server.url+'/tests/fixtures/leave-workforce.html');
   const form=page.locator('#payroll-leave-form'),select=form.locator('select[name=personnelId]');await select.waitFor();
   const ids=await select.locator('option').evaluateAll(elements=>elements.map(option=>option.value));
   assert.deepEqual([...ids].sort(),['','SELF','PER-HR-007','PER-HR-008','WORKFORCE','CLEAN-AS','CLEAN-INJ'].sort());assert.equal(await select.inputValue(),'');
   const category=width===1440?'sick':'annual';
   await select.selectOption('WORKFORCE');
   await form.locator('select[name=leaveCategory]').selectOption(category);
   await form.locator('input[name=notes]').fill('ثبت ساختگی رابط تولید');
   const saved=page.waitForResponse(response=>response.url().includes('/api/payroll')&&response.request().method()==='POST');await form.getByRole('button',{name:'ارسال درخواست مرخصی',exact:true}).click();
   const response=await saved;assert.equal(response.status(),200,await response.text());
   const registered=await response.json(),recordId=registered.operationSummary?.id;
   assert.ok(recordId,'registration identifies the new request');
   const original=registered.leaves.find(row=>row.id===recordId);
   assert.equal(original?.canEditRequest,true);
   assert.equal(original.personnelId,'WORKFORCE');
   assert.equal(original.leaveCategory,category);
   assert.equal(original.status,'pending_manager');
   assert.equal(writes.length,1);assert.equal(writes[0].personnelId,'WORKFORCE');assert.equal(db.prepare("SELECT COUNT(*) n FROM personnel_leaves WHERE personnel_id='WORKFORCE' AND status='pending_manager'").get().n,1);
   assert.equal(db.prepare("SELECT COUNT(*) n FROM personnel_leave_allocations a JOIN personnel_leaves l ON l.id=a.leave_id WHERE l.personnel_id='WORKFORCE'").get().n,0);

   const history=page.locator(`tr[data-workbench-record="${recordId}"]`);
   if(width===390)await history.getByRole('button',{name:'نمایش جزئیات',exact:true}).click();
   await history.getByRole('button',{name:'ویرایش درخواست مرخصی',exact:true}).click();
   const editedNote='ویرایش یادداشت درخواست ساختگی';
   await form.locator('input[name=notes]').fill(editedNote);
   const savedEdit=page.waitForResponse(result=>result.url().includes('/api/payroll')&&result.request().method()==='POST');
   await form.getByRole('button',{name:'ذخیرهٔ ویرایش درخواست',exact:true}).click();
   const editResponse=await savedEdit;assert.equal(editResponse.status(),200,await editResponse.text());
   const updated=(await editResponse.json()).leaves.find(row=>row.id===recordId);
   assert.equal(updated?.notes,editedNote);
   assert.equal(updated.leaveCategory,category);
   assert.equal(updated.status,'pending_manager');
   assert.equal(updated.canEditRequest,true);
   await history.getByText(editedNote,{exact:true}).waitFor({state:'attached'});
   assert.equal(writes.length,2);
   assert.equal(writes[1].action,'edit-leave-request');
   assert.equal(writes[1].id,recordId);
   assert.equal(writes[1].expectedRevision,original.revision);
   assert.equal(Object.hasOwn(writes[1],'leaveCategory'),false);
   const persisted=db.prepare('SELECT id,personnel_id,created_by_user_id,leave_category,status,notes FROM personnel_leaves WHERE id=?').get(recordId);
   assert.deepEqual({...persisted},{id:recordId,personnel_id:'WORKFORCE',created_by_user_id:userId,leave_category:category,status:'pending_manager',notes:editedNote});
   assert.equal(db.prepare('SELECT COUNT(*) n FROM personnel_leave_allocations WHERE leave_id=?').get(recordId).n,0);
   assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();db.close();
  }
 }finally{await browser.close();await server.close();}
});

test('a direct supervisor corrects a team absence from the actual history dialog',{timeout:60000},async t=>{
 const server=await startPushFixtureServer({stableRun:true});
 t.after(()=>server.close());
 const browser=await chromium.launch({channel:'msedge',headless:true});
 t.after(()=>browser.close());
 const support=await fixtureApi(),{row}=await support.registeredTeamAbsence(),db=support.sql();
 t.after(()=>db.close());
 const page=await browser.newPage({viewport:{width:1440,height:1100}});
 await page.route('**/api/payroll**',async route=>{
  const req=route.request(),method=req.method();
  const response=await support.api[method](new Request(req.url(),{method,...(method==='POST'?{body:req.postData()}:{} )}));
  await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
 });
 await page.goto(server.url+'/tests/fixtures/leave-workforce.html');
 await page.getByRole('tab',{name:'ثبت غیبت',exact:true}).click();
 const history=page.locator(`[data-workbench-record="${row.id}"]`);
 await history.getByRole('button',{name:'اصلاح به مرخصی',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'اصلاح غیبت به مرخصی'});
 await dialog.locator('select[name="leaveCategory"]').selectOption({label:'استعلاجی'},{timeout:5000});
 await dialog.locator('textarea[name="reason"]').fill('دلیل آزمایشی اصلاح غیبت');
 await dialog.getByRole('button',{name:'ارسال برای تأیید مرخصی',exact:true}).click();
 await page.getByText('درخواست اصلاح‌شده برای تأیید نهایی مدیریت ارسال شد.',{exact:true}).waitFor();
 const updated=db.prepare('SELECT leave_category,leave_date,status FROM personnel_leaves WHERE id=?').get(row.id);
 assert.deepEqual({...updated},{leave_category:'sick',leave_date:'1405/09/07',status:'pending_manager'});
});
