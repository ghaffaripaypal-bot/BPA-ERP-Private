import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadInitialSession} from '../app/lib/session-startup.mjs';

test('session startup accepts an explicit unauthenticated response and a valid session',async()=>{
  assert.equal(await loadInitialSession(async()=>Response.json({user:null},{status:401})),null);
  const user={id:'LOCAL-USER',displayName:'آزمایشی'};
  assert.deepEqual(await loadInitialSession(async()=>Response.json({user})),user);
});
test('session startup fails closed on server rejection, malformed content and missing identity',async()=>{
  for(const response of [Response.json({error:'offline'},{status:503}),new Response('<html>gateway</html>'),Response.json({user:{}})]){
    await assert.rejects(loadInitialSession(async()=>response));
  }
});
test('session startup bounds both an unanswered request and a stalled response body',async()=>{
  let signal;
  await assert.rejects(loadInitialSession(async(_url,init)=>{signal=init.signal;return new Promise(()=>{});},20),/۲۰ ثانیه/);
  assert.equal(signal.aborted,true);
  await assert.rejects(loadInitialSession(async()=>new Response(new ReadableStream({start(){}})),20),/۲۰ ثانیه/);
});
test('session startup only performs the read endpoint without caching it',async()=>{
  await loadInitialSession(async(url,init)=>{assert.equal(url,'/api/auth/me');assert.equal(init.method,undefined);assert.equal(init.cache,'no-store');return Response.json({user:null},{status:401});});
});
