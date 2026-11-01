import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);

async function realApiFixture(){
 const file=new URL('finance-counterparties.test.mjs',import.meta.url);
 let support=fs.readFileSync(file,'utf8').split('\ntest(')[0];
 support=support.replace("const root=new URL('../',import.meta.url)",`const root=new URL(${JSON.stringify(new URL('../',import.meta.url).href)})`)
  .replace("from 'typescript'",'from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 support=support.replace(/from (['"])(\.\.?\/[^'"]+)\1/g,(_,q,relative)=>'from '+JSON.stringify(new URL(relative,file).href));
 return import('data:text/javascript;base64,'+Buffer.from(support+'\nexport {setup,api};export const sql=()=>db;\n// isolated instance '+crypto.randomUUID()).toString('base64'));
}
for(const width of [1440,390])test(`FIN03 actual UI to real API and SQLite create/edit/link/merge ${width}`,{timeout:180000},async()=>{
 const fixture=await realApiFixture();fixture.setup();const db=fixture.sql(),api=await fixture.api();
 const original=db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get();
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style']});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/finance-counterparties**',async route=>{
   const r=route.request(),request=new Request(r.url(),{method:r.method(),headers:{'Content-Type':'application/json'},...(r.method()==='POST'?{body:r.postData()}:{} )});
   const response=await api[r.method()](request);await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  });
  await page.goto(server.url+'/tests/fixtures/finance-connected.html');await page.locator('summary').click();
  const panel=page.locator('.finance-counterparties'),form=panel.locator('form').filter({has:page.locator('legend').filter({hasText:'تعریف طرف حساب جدید'})});
  async function create(name){await form.getByLabel('نام',{exact:true}).fill(name);await form.locator('select[name=kind]').selectOption('other');await form.getByRole('button',{name:'ثبت مرجع جدید',exact:true}).click();await panel.getByRole('button',{name:'ویرایش '+name,exact:true}).waitFor();}
  await create('مرجع الف');await create('مرجع ب');
  await panel.getByRole('button',{name:'ویرایش مرجع الف',exact:true}).click();
  const edit=panel.locator('form').filter({has:page.locator('legend').filter({hasText:'ویرایش طرف حساب'})});
  await edit.getByLabel('نام',{exact:true}).fill('مرجع ج');await edit.getByRole('button',{name:'ذخیره مرجع',exact:true}).click();await panel.getByRole('button',{name:'ویرایش مرجع ج',exact:true}).waitFor();
  const source=db.prepare("SELECT * FROM finance_counterparties WHERE name='مرجع ج'").get(),target=db.prepare("SELECT * FROM finance_counterparties WHERE name='مرجع ب'").get();
  await panel.getByRole('button',{name:'دریافت گزارش',exact:true}).click();
  const link=panel.locator('form').filter({has:page.getByRole('button',{name:'اتصال با حفظ متن',exact:true})});
  await link.locator('select[name=counterpartyId]').selectOption(source.id);await link.getByLabel('دلیل اتصال',{exact:true}).fill('اتصال صریح در آزمون حافظه');await link.getByRole('button',{name:'اتصال با حفظ متن',exact:true}).click();await link.waitFor({state:'detached'});
  const merge=panel.locator('form').filter({has:page.locator('legend').filter({hasText:'ادغام مرجع (مدیریت مالی)'})});
  await merge.locator('select[name=sourceId]').selectOption(source.id);await merge.locator('select[name=targetId]').selectOption(target.id);await merge.getByLabel('دلیل ادغام',{exact:true}).fill('ادغام در آزمون حافظه');await merge.locator('[name=confirmed]').check();await merge.getByRole('button',{name:'ثبت ادغام با سابقه',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('.finance-counterparties fieldset:disabled'));
  assert.equal(db.prepare('SELECT canonical_id FROM finance_counterparties WHERE id=?').get(source.id).canonical_id,target.id);
  assert.deepEqual({...db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get(),counterparty_id:null},{...original});
  assert.ok(db.prepare("SELECT count(*) n FROM audit_events WHERE entity_type='finance_counterparty'").get().n>=4);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  fs.mkdirSync("output/finance-fin02-fin15/screenshots",{recursive:true});await page.screenshot({path:`output/finance-fin02-fin15/screenshots/fin03-${width}.png`,fullPage:true});
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();db.close();delete globalThis.__cpTest;}
});
