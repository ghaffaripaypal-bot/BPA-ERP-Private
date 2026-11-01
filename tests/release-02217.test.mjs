import test from 'node:test';
import assert from 'node:assert/strict';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import {IDLE_SESSION_MS,idleExpired,watchIdleSession} from '../app/lib/idle-session.mjs';
test('MRP refuses conflicting explicit units and formulas while supporting exact SI mass without changing the BOM',()=>{
 const catalog=[{id:'PC',baseUnit:'کیلوگرم'}];
 const row={catalogItemId:'PC',quantity:'68.06 گرم',unit:'کیلوگرم'},before=JSON.stringify(row);
 assert.equal(safeBomAmount(row,catalog).valid,false);
 assert.equal(safeBomAmount({...row,quantity:'71.36',unit:'گرم'},catalog).amount,0.07136);
 assert.equal(safeBomAmount({...row,quantity:'۰٫۰۶۸۰۶ کیلوگرم'},catalog).amount,0.06806);
 assert.equal(safeBomAmount({quantity:'۱/۴۰۰ رول',unit:'رول'},[]).amount,1/400);
 for(const quantity of ['۱/۰','NaN','-2','1 تا 3','حدود 4','1+2'])assert.equal(safeBomAmount({...row,quantity},catalog).valid,false,quantity);
 assert.equal(JSON.stringify(row),before);
});
test('three hours expires locally even while a heartbeat hangs; polls cannot renew activity',async()=>{
 let stamp=1_000_000,expired=0,tick,requests=0;
 const values=new Map(),events=new Map();
 const stop=watchIdleSession({userId:'test',onExpired:()=>expired++,now:()=>stamp,storage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},documentTarget:{addEventListener:(e,f)=>events.set(e,f),removeEventListener:e=>events.delete(e)},schedule:f=>{tick=f;return 1;},cancel:()=>{},fetcher:()=>{requests++;return new Promise(()=>{});}});
 assert.equal(requests,1);stamp+=IDLE_SESSION_MS-1;tick();assert.equal(expired,0);
 stamp++;tick();assert.equal(expired,1);tick();assert.equal(expired,1);stop();assert.equal(events.size,0);
 assert.equal(idleExpired(10,10+IDLE_SESSION_MS),true);
});
test('trusted activity across tabs renews the clock; synthetic input and visibility do not',async()=>{
 let stamp=1000,expired=0,tick,reads=0;const events=new Map(),values=new Map();
 const stop=watchIdleSession({userId:'test',onExpired:()=>expired++,now:()=>stamp,storage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},documentTarget:{addEventListener:(e,f)=>events.set(e,f),removeEventListener:e=>events.delete(e)},schedule:f=>{tick=f;return 1;},cancel:()=>{},fetcher:async()=>{reads++;return new Response('{}');}});
 await new Promise(r=>setImmediate(r));stamp+=IDLE_SESSION_MS-1000;
 events.get('keydown')({isTrusted:false});events.get('visibilitychange')();assert.equal(Number(values.get('bpa:last-activity:test')),1000);
 events.get('keydown')({isTrusted:true});await new Promise(r=>setImmediate(r));assert.equal(expired,0);
 stamp+=IDLE_SESSION_MS-1;values.set('bpa:last-activity:test',String(stamp));tick();assert.equal(expired,0);
 stamp+=IDLE_SESSION_MS;tick();assert.equal(expired,1);assert.ok(reads>=2);stop();
});
