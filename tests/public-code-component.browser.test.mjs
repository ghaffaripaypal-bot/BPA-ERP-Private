import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
test('public code primes without a ready-state fallback and retains real child state across parent clock renders',{timeout:90000},async t=>{
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,appType:'spa',logLevel:'error',cacheDir:'output/public-code-component-cache',optimizeDeps:{entries:['tests/fixtures/public-code-component.html']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
 await vite.listen();t.after(()=>vite.close());const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 for(const primed of [false,true]){
  const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/tests/fixtures/public-code-component.html${primed?'?primed=1':''}`);
  if(!primed)await page.locator('#public-code-loading').waitFor();
  await page.evaluate(()=>window.publicCodeProbe.resolve());await page.evaluate(()=>window.publicCodeProbe.preload);
  if(primed)await page.getByRole('button',{name:'Show component',exact:true}).click();
  const counter=page.getByRole('button',{name:'Counter 0',exact:true});await counter.click();
  await page.waitForFunction(()=>Number(document.querySelector('#clock').textContent)>=4);
  assert.ok(await page.getByRole('button',{name:'Counter 1',exact:true}).isVisible());
  const result=await page.evaluate(()=>({loads:window.publicCodeProbe.loads,mounts:window.publicCodeProbe.mounts,unmounts:window.publicCodeProbe.unmounts,fallbacks:window.publicCodeProbe.fallbacks}));
  assert.equal(result.loads,1);assert.equal(result.mounts,1);assert.equal(result.unmounts,0);if(primed)assert.equal(result.fallbacks,0);
  assert.deepEqual(errors,[]);await page.close();
 }
});
