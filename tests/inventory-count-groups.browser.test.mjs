import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'vite';
import {pathToFileURL} from 'node:url';
const runtime=process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL('C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href;
test('real grouped count widget shows catalogcode, edits physical detail, zeros a group/all locally without any POST', {timeout:90000},async t=>{
 const {chromium}=await import(runtime),bundle=await build({configFile:false,mode:'production',logLevel:'error',esbuild:{jsx:'automatic',jsxDev:false},define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{write:false,minify:false,lib:{entry:'tests/fixtures/inventory-count-groups.tsx',name:'CountFixture',formats:['iife']}}});let browser;const posts=[];
 t.after(async()=>{await browser?.close();});browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('request',r=>{if(r.method()==='POST')posts.push(r.url());});page.on('pageerror',error=>console.error('FIXTURE_PAGE_ERROR',error.message));
 const chunks=(Array.isArray(bundle)?bundle:[bundle]).flatMap(result=>result.output);const script=chunks.find(file=>file.type==='chunk');assert.ok(script);
 await page.setContent('<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><div id="root"></div></html>');await page.addScriptTag({content:script.code});
 await page.getByRole('table',{name:'خلاصه کالاهای شمارش'}).waitFor();assert.equal(await page.getByRole('table',{name:'خلاصه کالاهای شمارش'}).locator('tbody > tr').count(),2);
 await page.getByRole('button',{name:'جزئیات ES015',exact:true}).click();assert.equal(await page.locator('input.count-input').count(),13);await page.locator('input.count-input').first().fill('9');
 await page.getByRole('button',{name:'صفرکردن گروه ES015',exact:true}).click();let draft=JSON.parse(await page.getByTestId('draft').textContent());assert.equal(draft['LINE-0'].actualQty,'0');assert.equal(draft['LINE-0'].notes,'حفظ شود');assert.equal(draft['LINE-12'].actualQty,'0');assert.equal(draft['LINE-13'].actualQty,'4');
 await page.getByRole('button',{name:'صفرکردن همه مقادیر شمارش این سند',exact:true}).click();draft=JSON.parse(await page.getByTestId('draft').textContent());assert.equal(Object.keys(draft).length,14);assert.ok(Object.values(draft).every(r=>r.actualQty==='0'));assert.equal(draft['LINE-13'].notes,'دیگر');assert.equal(posts.length,0);
});
