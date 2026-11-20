/* global destination -- declared by public/sw.js inside the service worker evaluated below */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import('file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

test('real Push worker update activates exact new routes while the original ERP tab stays open in Chrome and Edge',{timeout:120000},async t=>{
 let source="self.addEventListener('push',()=>{});";
 const server=await startPushFixtureServer({workerSource:()=>source});t.after(()=>server.close());
 for(const channel of ['chrome','msedge']){
  source="self.addEventListener('push',()=>{});";
  const browser=await chromium.launch({channel,headless:true});try{
   const context=await browser.newContext(),page=await context.newPage();await page.goto(server.url+'/tests/fixtures/push-worker.html');
   await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});await navigator.serviceWorker.ready;});
   await page.reload();assert.equal(await page.evaluate(()=>!!navigator.serviceWorker.controller),true);
   await page.evaluate(()=>{window.__oldPushWorker=navigator.serviceWorker.controller;});
   source=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
   await page.evaluate(async()=>{await(await navigator.serviceWorker.getRegistration('/')).update();});
   await page.waitForFunction(()=>navigator.serviceWorker.controller&&navigator.serviceWorker.controller!==window.__oldPushWorker,undefined,{timeout:15000});
   assert.equal(page.isClosed(),false);assert.equal(context.pages().length,1);
   const worker=context.serviceWorkers().at(-1);
   assert.equal(await worker.evaluate(()=>destination('/?view=chat&conversationId=CHAT-1')),server.url+'/?view=chat&conversationId=CHAT-1');
   assert.equal(await worker.evaluate(()=>destination('/?view=daily-reports&task=DR-1')),server.url+'/?view=daily-reports&task=DR-1');
   await page.evaluate(async()=>{await(await navigator.serviceWorker.getRegistration('/')).unregister();});await context.close();
  }finally{await browser.close();}
 }
});
