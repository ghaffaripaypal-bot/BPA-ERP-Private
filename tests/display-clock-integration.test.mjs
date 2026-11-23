import {readAppPageSource} from './helpers/app-page-source.mjs';
import {reportLoadEffectSource} from './helpers/report-load-effect-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {createDisplayClock,observeDisplayFetch,bindDisplayClockLifecycle} from '../app/lib/display-clock.mjs';
import {loadReportData,reportSources} from '../app/lib/management-report-data.mjs';
import {deadlineFetch} from '../app/lib/injection-plan-client.mjs';
const page=readAppPageSource();
const code=(start,end)=>ts.transpileModule(page.slice(page.indexOf(start),page.indexOf(end,page.indexOf(start))),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const date='Mon, 26 Oct 2026 20:30:00 GMT',epoch=Date.parse(date);
function clock(){let mono=0;return createDisplayClock({monotonicNow:()=>mono++,wallNow:()=>epoch+8*3600000});}
function response(body,url,status=200){const res=Response.json(body,{status,headers:{Date:date,'Cache-Control':'no-store'}});Object.defineProperty(res,'url',{value:'https://local.test'+url});return res;}
test('actual management transport samples raw headers; successful UI stamp freezes quality and legacy remains device time',async()=>{
 const displayClock=clock();let instant,quality,legacy,error,cleanup,calls=0,fail=false;
 const fetch=async url=>{calls++;return response(fail?{error:'offline'}:{records:[],nextCursor:null},url,fail?503:200);};
 class DeviceDate extends Date{constructor(...args){super(...(args.length?args:[epoch+8*3600000]));}}
 const context={tab:'cleanroom',reload:0,fromDate:'',toDate:'',requestKey:'cleanroom',window:{location:{origin:'https://local.test'}},fetch,Date:DeviceDate,AbortController,Set,
  displayClock,observeDisplayFetch,reportSources,loadReportData,deadlineFetch,useEffect:fn=>{cleanup=fn();},
  setLoading:()=>{},setLoadError:v=>{error=v;},setLoadedKey:()=>{},setWorkflowRecords:()=>{},setLoadedAt:v=>{legacy=v;},setLoadedInstant:v=>{instant=v;},setLoadedClock:v=>{quality=v;},readableError:e=>e.message};
 const effect=ts.transpileModule(reportLoadEffectSource(),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(effect,context);await new Promise(r=>setTimeout(r,15));
 assert.equal(calls,1);assert.ok(Math.abs(instant.getTime()-epoch)<1000);assert.equal(quality.source,'http-date');assert.equal(quality.status,'fresh');
 assert.equal(legacy,new Date(epoch+8*3600000).toLocaleString('fa-IR',{timeZone:'Asia/Tehran'}));
 const snapshot=JSON.stringify(quality),oldInstant=instant,oldLegacy=legacy;displayClock.markUncertain('offline');displayClock.read();assert.equal(JSON.stringify(quality),snapshot);
 fail=true;vm.runInNewContext(effect,context);await new Promise(r=>setTimeout(r,15));assert.equal(error,'offline');assert.equal(instant,oldInstant);assert.equal(legacy,oldLegacy);assert.equal(JSON.stringify(quality),snapshot);
 vm.runInNewContext(effect,context);cleanup();await new Promise(r=>setTimeout(r,15));assert.equal(instant,oldInstant);
});
test('actual notification callback accepts only parsed visible current owner/generation candidates',async()=>{
 const displayClock=clock(),notificationUser={current:'A'},notificationGeneration={current:0},doc={visibilityState:'visible'};let replies=[],calls=0,callback;
 const context={soundEnabled:()=>false,resetSound:()=>{},observePersonalSound:()=>{},displayClock,notificationUser,notificationGeneration,notificationSeen:{current:null},notificationMutation:{current:false},document:doc,window:{location:{origin:'https://local.test'}},observeDisplayFetch,
  useCallback:fn=>{callback=fn;return fn;},fetch:async()=>{calls++;return new Promise(resolve=>replies.push(resolve));},setNewNotification:()=>{},setUserNotifications:()=>{},Set};
 vm.runInNewContext(code('  const refreshNotifications = useCallback','  useEffect(()=>{'),context);
 const run=()=>callback(),deliver=(index,body={notifications:[]})=>replies[index](response(body,'/api/notifications'));
 let pending=run();deliver(0);await pending;assert.equal(displayClock.read().status,'fresh');
 displayClock.markUncertain('offline');pending=run();notificationUser.current='B';deliver(1);await pending;assert.equal(displayClock.read().status,'stale');
 pending=run();doc.visibilityState='hidden';deliver(2);await pending;assert.equal(displayClock.read().status,'stale');doc.visibilityState='visible';
 const older=run(),newer=run();deliver(4);await newer;displayClock.markUncertain('visible');deliver(3);await older;assert.equal(displayClock.read().status,'stale');
 pending=run();const broken=new Response('{bad',{headers:{Date:date,'Cache-Control':'no-store','Content-Type':'application/json'}});Object.defineProperty(broken,'url',{value:'https://local.test/api/notifications'});replies[5](broken);await pending;assert.equal(displayClock.read().status,'stale');
 pending=run();deliver(6,null);await pending;assert.equal(displayClock.read().status,'stale');assert.equal(calls,7);
 context.notificationMutation.current=true;await run();assert.equal(calls,7,'a pending inbox mutation creates no display-clock sample');
 context.notificationMutation.current=false;pending=run();context.notificationMutation.current=true;deliver(7);await pending;assert.equal(displayClock.read().status,'stale','an inbox mutation invalidates an in-flight read');
 context.notificationMutation.current=false;pending=run();deliver(8);await pending;assert.equal(displayClock.read().status,'fresh');assert.equal(calls,9);
});
test('clock lifecycle listener precedes notification visibility fetch and introduces no activity transport',()=>{
 assert.ok(page.indexOf('bindDisplayClockLifecycle(displayClock')>=0);assert.ok(page.indexOf('bindDisplayClockLifecycle(displayClock')<page.indexOf("installNotificationPolling(owner,refreshNotifications)"));
 const helper=readFileSync(new URL('../app/lib/display-clock.mjs',import.meta.url),'utf8');assert.doesNotMatch(helper,/setInterval|setTimeout|localStorage|auth\/activity|dispatchEvent/);
 const target=new EventTarget(),doc=new EventTarget();doc.visibilityState='visible';const c=clock();const dispose=bindDisplayClockLifecycle(c,{window:target,document:doc});let requests=0;doc.addEventListener('visibilitychange',()=>{requests++;const sample=c.beginSample();assert.ok(sample.epoch>0);});doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));assert.equal(requests,2);dispose();
});
test('actual notification deferred JSON cannot consume a detectable sleep gap before clock tick and next GET recovers',async()=>{
 for(const anchored of [false,true]){
  let mono=0,wall=epoch,callback,releaseBody,bodyStarted,calls=0;
  const displayClock=createDisplayClock({monotonicNow:()=>mono,wallNow:()=>wall});
  if(anchored){const sample=displayClock.beginSample();mono+=100;wall+=100;assert.ok(displayClock.observe({...displayClock.finishSample(sample),date,cacheControl:'no-store'}));}
  const context={soundEnabled:()=>false,resetSound:()=>{},observePersonalSound:()=>{},displayClock,notificationUser:{current:'A'},notificationGeneration:{current:0},notificationSeen:{current:null},notificationMutation:{current:false},document:{visibilityState:'visible'},window:{location:{origin:'https://local.test'}},observeDisplayFetch,Set,
   useCallback:fn=>{callback=fn;return fn;},setNewNotification:()=>{},setUserNotifications:()=>{},fetch:async()=>{calls++;mono+=100;wall+=100;const res=response({notifications:[]},'/api/notifications');res.headers.set('date',new Date(wall).toUTCString());res.json=()=>{bodyStarted();return new Promise(resolve=>{releaseBody=resolve;});};return res;}};
  vm.runInNewContext(code('  const refreshNotifications = useCallback','  useEffect(()=>{'),context);
  let headerReady=new Promise(resolve=>{bodyStarted=resolve;});let pending=callback();await headerReady;
  const expectedAnchor=epoch+550+(anchored?100:0);wall+=3600000;releaseBody({notifications:[]});await pending;
  // This is the first read after the callback committed: no tick/visibility event detected the gap for it.
  const reading=displayClock.read();assert.equal(reading.status,anchored?'stale':'device');assert.equal(reading.reason,'device-clock-or-sleep');if(anchored)assert.equal(reading.epochMs,expectedAnchor);
  headerReady=new Promise(resolve=>{bodyStarted=resolve;});pending=callback();await headerReady;mono+=1000;wall+=1000;releaseBody({notifications:[]});await pending;
  assert.equal(displayClock.read().status,'fresh','ordinary subsequent GET and normal body progression recover');assert.equal(displayClock.read().epochMs,epoch+3601550);assert.equal(calls,2,'clock creates no retry/request');
 }
});
