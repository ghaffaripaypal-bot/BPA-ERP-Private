import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
async function apiFixture(){
 const file=new URL('finance-petty-counterparty-suggestions.test.mjs',import.meta.url);
 let source=fs.readFileSync(file,'utf8').split('\ntest(')[0];
 source=source.replace("const root=new URL('../',import.meta.url)",`const root=new URL(${JSON.stringify(new URL('../',import.meta.url).href)})`).replace("from 'typescript'",'from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 return import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {setup,api};export const sql=()=>db;\n// '+crypto.randomUUID()).toString('base64'));
}
test('zwv real petty form offers stored name values while arbitrary names save and refresh across reload at desktop and phone',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  for(const width of [1440,390]){
   const fixture=await apiFixture();fixture.setup();const db=fixture.sql(),api=await fixture.api();
   db.exec("UPDATE finance_transactions SET counterparty='علي كاظمي ۱۲',created_at='2020-01-01' WHERE id='T'");
   const page=await browser.newPage({viewport:{width,height:1000}}),writes=[],errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/api/finance**',async route=>{
    const r=route.request();if(new URL(r.url()).pathname!=='/api/finance'){await route.fulfill({json:{counterparties:[],permissions:{canRecord:false,canManage:false}}});return;}
    if(r.method()==='POST')writes.push(JSON.parse(r.postData()));
    const request=new Request(r.url(),{method:r.method(),headers:{'Content-Type':'application/json'},...(r.method()==='POST'?{body:r.postData()}:{} )});const response=await api[r.method()](request);await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
   });
   await page.goto(server.url+'/tests/fixtures/finance-party-suggestions.html');
   const form=page.getByRole('form',{name:'ثبت گردش مالی',exact:true}),party=form.getByLabel('طرف حساب',{exact:true});await party.waitFor();
   const listId=await party.getAttribute('list');assert.ok(listId,'free-text field is linked to stored-name suggestions');
   const options=()=>page.locator('datalist option').evaluateAll(elements=>elements.map(option=>option.value));
   assert.deepEqual(await options(),['علي كاظمي ۱۲']);
   await party.fill('علي كاظمي ۱۲');assert.equal(await party.inputValue(),'علي كاظمي ۱۲');assert.equal(await form.locator('[name=counterpartyId]').count(),0);
   await party.fill('نام آزاد کاملاً جدید');await form.locator('[name=description]').fill('AUTOCOMPLETE TEST');await form.getByRole('radio',{name:'پرداخت',exact:true}).check();await form.locator('[name=credit]').fill('1234');await form.locator('button.primary').click();
   await page.waitForFunction(()=>Array.from(document.querySelectorAll('datalist option')).some(option=>option.value==='نام آزاد کاملاً جدید'));
   assert.equal(writes.length,1);assert.equal(writes[0].counterparty,'نام آزاد کاملاً جدید');assert.equal(writes[0].counterpartyId,undefined);
   assert.equal(db.prepare("SELECT counterparty_id FROM finance_transactions WHERE description='AUTOCOMPLETE TEST'").get().counterparty_id,null);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_counterparties').get().n,0);
   await page.reload();await party.waitFor();assert.ok((await options()).includes('نام آزاد کاملاً جدید'));assert.equal(new Set(await options()).size,2);
   assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();db.close();
  }
 }finally{await browser.close();await server.close();}
});
