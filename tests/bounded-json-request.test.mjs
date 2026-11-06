import test from 'node:test';
import assert from 'node:assert/strict';
const module = await import('../app/lib/bounded-json-request.mjs').catch(()=>({}));
test('deadline covers a fetch ignoring abort and aborts its child signal',async()=>{
 let child;
 await assert.rejects(()=>module.requestJson('/slow',{timeoutMs:20,fetcher:(_url,options)=>{child=options.signal;return new Promise(()=>{});}}),{name:'TimeoutError'});
 assert.equal(child.aborted,true);
});
test('deadline also covers an unresponsive response body',async()=>{
 await assert.rejects(()=>module.requestJson('/body',{timeoutMs:20,fetcher:async()=>({ok:true,json:()=>new Promise(()=>{})})}),{name:'TimeoutError'});
});
test('returns JSON and retains HTTP status and server message',async()=>{
 assert.deepEqual(await module.requestJson('/ok',{fetcher:async()=>Response.json({ok:1})}),{ok:1});
 await assert.rejects(()=>module.requestJson('/denied',{fetcher:async()=>Response.json({error:'denied'},{status:403})}),{status:403,message:'denied'});
});
test('caller abort settles even when fetch ignores the signal and listener is removed',async()=>{
 const controller=new AbortController();let adds=0,removes=0;
 const add=controller.signal.addEventListener.bind(controller.signal),remove=controller.signal.removeEventListener.bind(controller.signal);
 controller.signal.addEventListener=(...args)=>{adds++;return add(...args);};controller.signal.removeEventListener=(...args)=>{removes++;return remove(...args);};
 const pending=module.requestJson('/abort',{signal:controller.signal,fetcher:()=>new Promise(()=>{})});controller.abort();
 await assert.rejects(()=>pending,{name:'AbortError'});assert.equal(adds,removes);
});
