import test from 'node:test';
import assert from 'node:assert/strict';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import {SESSION_ACTIVITY_INTERVAL_MS,watchSessionActivity} from '../app/lib/idle-session.mjs';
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
test('three hours of idle or an offline heartbeat never signs out a browser',async()=>{
 let stamp=1000,tick,expired=0,requests=0;
 const events=new Map();
 const stop=watchSessionActivity({userId:'test',onExpired:()=>expired++,now:()=>stamp,
  documentTarget:{visibilityState:'visible',addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)},
  schedule:fn=>{tick=fn;return 1;},cancel:()=>{},
  fetcher:async()=>{requests++;if(requests===1)throw Error('offline');return new Response('{}');}});
 await new Promise(setImmediate);
 stamp+=3*60*60*1000;
 tick();await new Promise(setImmediate);
 assert.equal(expired,0);
 assert.equal(requests,2,'the next scheduled attempt may recover a failed opening request');
 stamp+=24*60*60*1000;
 tick();assert.equal(requests,2,'ordinary interval ticks do not renew an inactive page');
 stop();assert.equal(events.size,0);
});

test('opening and trusted activity renew their own account; only a confirmed 401 expires the tab',async()=>{
 let stamp=1000,expired=0,tick;
 const events=new Map(),posts=[];
 const stop=watchSessionActivity({userId:'test',onExpired:()=>expired++,now:()=>stamp,
  documentTarget:{visibilityState:'visible',addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)},
  schedule:fn=>{tick=fn;return 1;},cancel:()=>{},
  fetcher:async(url,init)=>{posts.push({url,init});return new Response('{}',{status:posts.length===2?401:200});}});
 await new Promise(setImmediate);
 assert.equal(posts.length,1);assert.equal(posts[0].url,'/api/auth/activity');
 assert.deepEqual(JSON.parse(posts[0].init.body),{userId:'test'});
 stamp+=SESSION_ACTIVITY_INTERVAL_MS;
 events.get('keydown')({isTrusted:false});tick();assert.equal(posts.length,1);
 events.get('keydown')({isTrusted:true});await new Promise(setImmediate);
 assert.equal(posts.length,2);assert.equal(expired,1);
 tick();assert.equal(expired,1);stop();
});
