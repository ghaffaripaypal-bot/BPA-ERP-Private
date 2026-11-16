import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
const {chromium}=await import(pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
let server,base;
before(async()=>{const root=fileURLToPath(new URL('../',import.meta.url));server=await createServer({root,configFile:root+'tests/fixtures/operation-vite.config.mjs',css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,watch:{ignored:['**/output/**']}}});await server.listen();base='http://127.0.0.1:'+server.httpServer.address().port;});
after(async()=>server?.close());
for(const width of [1440,390]) test('active program edit sends selected new mold and remaining target '+width,{timeout:90000},async()=>{const b=await chromium.launch({headless:true,channel:'msedge'});try{const p=await b.newPage({viewport:{width,height:1000}});await p.goto(base+'/tests/fixtures/injection-edit-local.html');await p.getByRole('heading',{name:'برنامه تزریق',exact:true}).waitFor();if(width===390)await p.locator('[data-program="P0"] summary').click();const row=width===390?p.locator('[data-part="P0"]'):p.locator('tr[data-workbench-record="P0"]');await row.getByRole('button',{name:'ویرایش با سابقه',exact:true}).click();const f=p.locator('.injection-plan-form');await f.waitFor();const mold=f.locator('select[name="moldCode"]');await mold.selectOption({index:1});const selected=await mold.inputValue();assert.ok(selected);await f.locator('#injection-main-target-count').fill('37');await f.locator('[name="editComment"]').fill('تغییر برنامه برای آزمون محلی');await f.locator('[name="confirmRemaining"]').check();await f.getByRole('button',{name:'ذخیره ویرایش با سابقه'}).click();await p.waitForFunction(()=>window.testPosts.length>0,{timeout:10000});const data=(await p.evaluate(()=>window.testPosts))[0];assert.equal(data.action,'update');assert.equal(data.id,'P0');assert.equal(data.moldCode,selected);assert.equal(Number(data.targetCount),37);assert.equal(data.confirmRemaining,true);}finally{await b.close()}});

test('mobile active injection program exposes its separate date-only editor',async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.goto(base+'/tests/fixtures/injection-edit-local.html');
  await page.locator('[data-program="P0"] summary').click();
  const row=page.locator('[data-part="P0"]');
  await row.getByRole('button',{name:'ویرایش تاریخ',exact:true}).click();
  const edit=page.locator('#injection-date-edit');
  await edit.waitFor();
  assert.equal(await edit.locator('[name=startDate]').count(),1);
  assert.equal(await edit.locator('[name=endDate]').count(),1);
  assert.equal(await edit.locator('[name=targetCount]').count(),0);
 }finally{await browser.close();}
});
