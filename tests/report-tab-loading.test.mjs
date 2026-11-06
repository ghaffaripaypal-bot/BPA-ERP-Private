import test from 'node:test';import assert from 'node:assert/strict';
const module=await import('../app/lib/report-tab-loading.mjs').catch(()=>({}));
test('prefetch is independent, consumed once, and never reused after scope changes',async()=>{
 const loader=module.createReportTabLoader();let calls=0,resolve;
 const slow=loader.prefetch('a|manager','/slow',()=>new Promise(r=>{resolve=r;}));
 const fast=await loader.load('a|manager','/fast',async()=>{calls++;return {userId:'a'};});assert.equal(fast.userId,'a');
 resolve({userId:'a',isManager:true});await slow;
 assert.equal((await loader.load('a|manager','/slow',async()=>{throw Error('unexpected');})).userId,'a');
 await loader.load('b|staff','/slow',async()=>{calls++;return {userId:'b'};});assert.equal(calls,2);
});
test('failed prefetch is swallowed and a foreground retry makes a new request',async()=>{
 const loader=module.createReportTabLoader();await loader.prefetch('a','/x',async()=>{throw Error('failed');});
 assert.equal(await loader.load('a','/x',async()=>42),42);
});
