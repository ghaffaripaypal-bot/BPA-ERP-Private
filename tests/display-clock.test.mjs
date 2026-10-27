import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisplayClock,observeDisplayFetch,bindDisplayClockLifecycle,displayClockLabel} from '../app/lib/display-clock.mjs';
import {deadlineFetch} from '../app/lib/injection-plan-client.mjs';
import {loadInitialSession} from '../app/lib/session-startup.mjs';
import {watchIdleSession,IDLE_SESSION_MS} from '../app/lib/idle-session.mjs';

const date='Mon, 26 Oct 2026 20:30:00 GMT', epoch=Date.parse(date);
function setup(skew=0){let mono=100,wall=epoch+skew;const clock=createDisplayClock({monotonicNow:()=>mono,wallNow:()=>wall});return {clock,advance(ms,wallMs=ms){mono+=ms;wall+=wallMs;},sample(patch={}){const start=clock.beginSample();this.advance(188);return {...start,...clock.finishSample(start),date,cacheControl:'private, no-store',age:null,cacheStatus:null,...patch};}};}
function response(body='{}',options={}){const res=new Response(body,{headers:{Date:date,'Cache-Control':'no-store','Content-Type':'application/json'},...options});Object.defineProperty(res,'url',{value:'https://local.test/api/auth/me',configurable:true});return res;}
test('server estimate ignores device skew and uses quantization plus half header RTT',()=>{
 for(const skew of [-8*3600000,9*3600000]){const s=setup(skew);assert.equal(s.clock.read().status,'device');assert.ok(s.clock.observe(s.sample()));assert.deepEqual(s.clock.read(),{epochMs:epoch+594,status:'fresh',source:'http-date',sampledAtUtc:new Date(epoch+594).toISOString(),sampleAgeMs:0,uncertaintyMs:594,reason:null});s.advance(7200);assert.equal(s.clock.read().epochMs,epoch+7794);}
});
test('invalid dates, cache evidence, bad RTT and old candidates retain accepted anchor',()=>{
 const s=setup();s.clock.observe(s.sample());
 for(const patch of [{date:'Mon, 31 Feb 2026 20:30:00 GMT'},{date:date+', '+date},{date:'2026-10-26T20:30:00Z'},{cacheControl:'no-cache'},{age:'1'},{age:'bad'},{cacheStatus:'HIT'},{cacheStatus:'TCP_HIT'},{cacheStatus:'edge; hit'},{endMono:NaN},{startMono:999999},{endMono:999999}]){assert.equal(s.clock.observe(s.sample(patch)),false,JSON.stringify(patch));assert.equal(s.clock.read().source,'http-date');}
 for(const rtt of [0,188,4999,5000,5001]){const next=setup();const sample=next.clock.beginSample();next.advance(rtt);assert.equal(next.clock.observe({...sample,...next.clock.finishSample(sample),date,cacheControl:'no-store'}),rtt<=5000);}
 const old=s.sample();s.advance(300001);assert.equal(s.clock.observe(old),false);assert.equal(s.clock.read().status,'stale');
});
test('wall jumps and sleep cannot advance the server anchor; epochs and sequences reject late replies',()=>{
 const s=setup();s.clock.observe(s.sample());const old=s.sample();const latest=s.sample({date:'Mon, 26 Oct 2026 20:30:02 GMT'});assert.ok(s.clock.observe(latest));assert.equal(s.clock.observe(old),false);
 const before=s.clock.read().epochMs;s.advance(1000,3600000);assert.equal(s.clock.read().epochMs,before+1000);assert.equal(s.clock.read().status,'stale');
 const previous=s.sample();s.clock.markUncertain('visible');assert.equal(s.clock.observe(previous),false);assert.ok(s.clock.observe(s.sample()));
 s.advance(0,3600000);assert.equal(s.clock.read().status,'stale');assert.ok(s.clock.observe(s.sample()));
 const pending=s.sample();s.clock.reset();assert.equal(s.clock.observe(pending),false);assert.equal(s.clock.read().status,'device');
});
test('lifecycle invalidates in-flight samples without requests and cleans its own listeners',()=>{
 const s=setup(),target=new EventTarget(),doc=new EventTarget();doc.visibilityState='visible';const dispose=bindDisplayClockLifecycle(s.clock,{window:target,document:doc});
 s.clock.observe(s.sample());let candidate=s.sample();doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));assert.equal(s.clock.observe(candidate),false);assert.equal(s.clock.read().status,'stale');
 for(const name of ['offline','online']){s.clock.observe(s.sample());target.dispatchEvent(new Event(name));assert.equal(s.clock.read().status,'stale');}
 s.clock.observe(s.sample());const event=new Event('pageshow');event.persisted=true;target.dispatchEvent(event);assert.equal(s.clock.read().status,'stale');dispose();s.clock.observe(s.sample());target.dispatchEvent(new Event('offline'));assert.equal(s.clock.read().status,'fresh');assert.match(displayClockLabel({status:'device'}),/دستگاه/);
});
test('observer calls raw transport once, preserves identities and samples headers before body consumption',async()=>{
 const s=setup(),res=response(),options={cache:'no-store',signal:new AbortController().signal};let calls=0;
 const observed=observeDisplayFetch(async(input,init)=>{calls++;assert.equal(input,'/api/auth/me');assert.equal(init,options);s.advance(188);return res;},s.clock,{origin:'https://local.test',allowPath:path=>path==='/api/auth/me',allowUnauthorized:true});
 assert.equal(await observed('/api/auth/me',options),res);assert.equal(calls,1);assert.equal(res.bodyUsed,false);assert.equal(s.clock.read().epochMs,epoch+594);
});
test('observer excludes other transports, errors, HTML, redirects and late aborted headers',async()=>{
 for(const [input,init,res] of [['/api/auth/me',{method:'POST',cache:'no-store'},response()],['https://else.test/api/auth/me',{cache:'no-store'},response()],['/api/other',{cache:'no-store'},response()],['/api/auth/me',{},response()],['/api/auth/me',{cache:'no-store'},response('{}',{status:503})],['/api/auth/me',{cache:'no-store'},response('<html/>',{headers:{Date:date,'Cache-Control':'no-store','Content-Type':'text/html'}})]]){const s=setup();const fn=observeDisplayFetch(async()=>res,s.clock,{origin:'https://local.test',allowPath:p=>p==='/api/auth/me'});await fn(input,init);assert.equal(s.clock.read().status,'device',String(input));}
 for(const field of ['redirected','url']){const s=setup(),res=response();Object.defineProperty(res,field,{value:field==='redirected'?true:'https://else.test/api/auth/me',configurable:true});await observeDisplayFetch(async()=>res,s.clock,{origin:'https://local.test',allowPath:()=>true})('/api/auth/me',{cache:'no-store'});assert.equal(s.clock.read().status,'device');}
 const s=setup(),controller=new AbortController();const fn=observeDisplayFetch(async()=>{controller.abort();return response();},s.clock,{origin:'https://local.test',allowPath:()=>true});await fn('/api/auth/me',{cache:'no-store',signal:controller.signal});assert.equal(s.clock.read().status,'device');
 const error=Error('original');await assert.rejects(observeDisplayFetch(async()=>{throw error;},s.clock,{origin:'https://local.test',allowPath:()=>true})('/api/auth/me',{cache:'no-store'}),e=>e===error);
});
test('notification deferred candidate is inert until caller commits after JSON/owner/visibility guards',async()=>{
 const s=setup();let sample;const res=response('{broken');await observeDisplayFetch(async()=>{s.advance(188);return res;},s.clock,{origin:'https://local.test',allowPath:()=>true,onSample:value=>{sample=value;}})('/api/auth/me',{cache:'no-store'});assert.equal(s.clock.read().status,'device');await assert.rejects(res.json());s.clock.markUncertain('account');assert.equal(s.clock.observe(sample),false);
});
test('actual startup keeps 200/401/error behavior and raw deadline abort cannot update later',async()=>{
 for(const [status,body] of [[200,'{"user":{"id":"LOCAL"}}'],[401,'{}'],[503,'{}'],[200,'{bad']]){const s=setup(),fn=observeDisplayFetch(async()=>{s.advance(188);return response(body,{status});},s.clock,{origin:'https://local.test',allowPath:()=>true,allowUnauthorized:true});if(status===503||body==='{bad')await assert.rejects(loadInitialSession(fn,100));else assert.deepEqual(await loadInitialSession(fn,100),status===401?null:{id:'LOCAL'});assert.equal(s.clock.read().status,status===503?'device':'fresh');}
 const s=setup();let finish;const fn=observeDisplayFetch(()=>new Promise(resolve=>{finish=resolve;}),s.clock,{origin:'https://local.test',allowPath:()=>true});await assert.rejects(deadlineFetch(fn,5)('/api/auth/me',{cache:'no-store'}));finish(response());await new Promise(resolve=>setTimeout(resolve,0));assert.equal(s.clock.read().status,'device');
});
test('valid header preceding body timeout calibrates clock independently of report success',async()=>{
 const s=setup(),res=new Response(new ReadableStream({start(){}}),{headers:{Date:date,'Cache-Control':'no-store','Content-Type':'application/json'}});Object.defineProperty(res,'url',{value:'https://local.test/api/auth/me'});
 await assert.rejects(deadlineFetch(observeDisplayFetch(async()=>{s.advance(188);return res;},s.clock,{origin:'https://local.test',allowPath:()=>true}),5)('/api/auth/me',{cache:'no-store'}));assert.equal(s.clock.read().status,'fresh');
});
test('actual three-hour idle watcher expires while passive calibration and lifecycle leave activity unchanged',async()=>{
 let now=1000,tick,posts=0,expired=0;const values=new Map(),doc=new EventTarget(),target=new EventTarget();doc.visibilityState='visible';
 const s=setup(),unbind=bindDisplayClockLifecycle(s.clock,{window:target,document:doc});
 const stop=watchIdleSession({userId:'LOCAL',now:()=>now,onExpired:()=>expired++,documentTarget:doc,storage:{getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)},schedule:fn=>{tick=fn;return 1;},cancel:()=>{},fetcher:async(url,init)=>{assert.equal(url,'/api/auth/activity');assert.equal(init.method,'POST');posts++;return new Response('{}');}});
 await new Promise(setImmediate);assert.equal(posts,1,'existing initial watcher sync is the baseline');
 const initial=values.get('bpa:last-activity:LOCAL');
 for(let i=0;i<4;i++){now+=IDLE_SESSION_MS/4;s.clock.observe(s.sample());s.clock.read();doc.visibilityState=i%2?'visible':'hidden';doc.dispatchEvent(new Event('visibilitychange'));tick();await new Promise(setImmediate);assert.equal(values.get('bpa:last-activity:LOCAL'),initial);}
 assert.equal(expired,1);assert.equal(posts,1);stop();unbind();
});
test('deferred header candidate cannot erase detectable sleep before a tick; old anchor stays stale and next GET recovers',()=>{
 for(const anchored of [false,true]){
  const s=setup();if(anchored)assert.ok(s.clock.observe(s.sample()));
  const candidate=s.sample(),before=s.clock.read().epochMs;
  s.advance(0,3600000);
  assert.equal(s.clock.observe(candidate),false,'pre-sleep candidate is rejected before read/tick');
  const reading=s.clock.read();assert.equal(reading.status,anchored?'stale':'device');assert.equal(reading.reason,'device-clock-or-sleep');
  if(anchored){assert.equal(reading.epochMs,before,'wall elapsed never advances the retained server anchor');assert.equal(reading.uncertaintyMs,null);}
  assert.ok(s.clock.observe(s.sample({date:'Mon, 26 Oct 2026 21:30:00 GMT'})),'next ordinary request restores freshness');
  assert.equal(s.clock.read().status,'fresh');assert.equal(s.clock.read().epochMs,epoch+3600000+594);
 }
 const s=setup(),candidate=s.sample();s.advance(10000);assert.ok(s.clock.observe(candidate),'body delay with matching mono/wall remains valid');assert.equal(s.clock.read().epochMs,epoch+10594);assert.equal(s.clock.read().status,'fresh');
});
