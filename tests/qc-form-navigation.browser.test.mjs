import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');

async function eventually(read){
  const deadline=Date.now()+20000;
  while(Date.now()<deadline){const value=await read();if(value)return value;await new Promise(resolve=>setTimeout(resolve,40));}
  throw Error('Timed out waiting for local QC fixture');
}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}

test('QC second-visit review focuses its criterion and preserves typed notes at 360 and 390',async t=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const profile=await mkdtemp(path.join(tmpdir(),'bpa-qc-navigation-'));
  const origin=process.env.BPA_BROWSER_ORIGIN;
  const vite=origin?null:await createServer({root,configFile:false,cacheDir:path.join(profile,'vite-cache'),plugins:[react()],appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0}});
  let browser;
  t.after(async()=>{await browser?.close();await vite?.close();assert.ok(profile.startsWith(path.join(tmpdir(),'bpa-qc-navigation-')));await rm(profile,{recursive:true,force:true});});
  await vite?.listen();
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage();
  const client=await page.context().newCDPSession(page);
  await client.send('Runtime.enable');
  const url=`${origin||`http://127.0.0.1:${vite.httpServer.address().port}`}/tests/fixtures/qc-revision.html`;
  for(const width of [360,390]){
    await client.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    await client.send('Page.navigate',{url});
    try{await eventually(()=>evaluate(client,`Boolean(document.querySelector('select[aria-label="محصول"]'))`));}catch(error){throw Error(`${error.message}: ${await evaluate(client,'document.body.innerText')}`);}
    await evaluate(client,`(()=>{const field=document.querySelector('select[aria-label="محصول"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(field,'P1');field.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await eventually(()=>evaluate(client,`Boolean(document.querySelector('[aria-label="پارامتر final1 نوبت 1"]'))`));
    await evaluate(client,`[...document.querySelectorAll('button')].find(button=>button.textContent==='افزودن نوبت بازرسی').click()`);
    await eventually(()=>evaluate(client,`Boolean(document.querySelector('[aria-label="پارامتر final1 نوبت 2"]'))`));
    for(const [selector,value] of [['[aria-label="پارامتر final1 نوبت 1"]','pass'],['[aria-label="یادداشت پارامتر final1 نوبت 2"]','متن نیمه کامل محفوظ']]){
      await evaluate(client,`(()=>{const field=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(field instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(field,${JSON.stringify(value)});field.dispatchEvent(new Event(field instanceof HTMLSelectElement?'change':'input',{bubbles:true}));})()`);
    }
    await eventually(()=>evaluate(client,`[...document.querySelectorAll('.form-review button')].some(button=>button.textContent.includes('نوبت 2'))`));
    await evaluate(client,`[...document.querySelectorAll('.form-review button')].find(button=>button.textContent.includes('نوبت 2')).click()`);
    const result=await evaluate(client,`({focus:document.activeElement.getAttribute('aria-label'),note:document.querySelector('[aria-label="یادداشت پارامتر final1 نوبت 2"]').value,first:document.querySelector('[aria-label="پارامتر final1 نوبت 1"]').value,posts:document.getElementById('post-count').textContent,overflow:document.documentElement.scrollWidth>innerWidth})`);
    assert.equal(result.focus,'پارامتر final1 نوبت 2');assert.equal(result.note,'متن نیمه کامل محفوظ');assert.equal(result.first,'pass');assert.equal(result.posts,'0');assert.equal(result.overflow,false);
  }
});
