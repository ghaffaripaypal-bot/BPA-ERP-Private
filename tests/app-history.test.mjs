import test from 'node:test';
import assert from 'node:assert/strict';
import {createAppHistory} from '../app/lib/app-history.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const entries=[{url:'/?view=dashboard',state:{other:'preserved'}}],events=[];let cursor=0;const listeners=new Set();
 const browser={location:{},addEventListener(type,listener){listeners.add(listener);},removeEventListener(type,listener){listeners.delete(listener);}};
 const locate=()=>{const url=new URL(entries[cursor].url,'https://local.test');Object.assign(browser.location,{pathname:url.pathname,search:url.search,hash:url.hash});};
 browser.history={get state(){return entries[cursor].state;},replaceState(state,unused,url){entries[cursor]={state,url};locate();},pushState(state,unused,url){entries.splice(cursor+1);entries.push({state,url});cursor++;locate();},go(delta){events.push(()=>{const next=cursor+delta;if(next<0||next>=entries.length)return;cursor=next;locate();for(const listener of listeners)listener();});}};
 locate();let dirty=false,answer,asks=0,denials=0;const applied=[];
 const settings={browser,session:'TEST',hasChanges:()=>dirty,confirmLeave:()=>{asks++;return new Promise(resolve=>answer=resolve);},canNavigate:url=>!url.includes('denied'),onDenied:()=>denials++,apply:()=>applied.push(browser.location.search)};
 const controller=createAppHistory(settings);
 return {browser,entries,controller,settings,applied,dirty(value){dirty=value;},get asks(){return asks;},get denials(){return denials;},respond(value){answer(value);},async drain(){for(let i=0;i<30;i++){while(events.length)events.shift()();await tick();if(!events.length)return;}throw Error('history loop');}};
}

test('cancelled Back restores the original URL and entry without applying a route or storing form content',async()=>{
 const f=fixture();f.controller.push('/?view=warehouse');f.controller.push('/?view=module');f.dirty(true);
 f.browser.history.go(-1);await f.drain();assert.equal(f.browser.location.search,'?view=module');assert.equal(f.asks,1);assert.deepEqual(f.applied,[]);
 f.respond(false);await f.drain();assert.equal(f.browser.location.search,'?view=module');assert.equal(f.entries.length,3);assert.deepEqual(f.applied,[]);
 assert.deepEqual(Object.keys(f.browser.history.state),['bpaNavigation']);f.controller.dispose();
});
test('accepted Back and Forward replay traversal once and retain both directions',async()=>{
 const f=fixture();f.controller.push('/?view=warehouse');f.controller.push('/?view=module');f.dirty(true);
 f.browser.history.go(-1);await f.drain();f.respond(true);await f.drain();assert.deepEqual(f.applied,['?view=warehouse']);
 f.browser.history.go(1);await f.drain();assert.equal(f.browser.location.search,'?view=warehouse');f.respond(true);await f.drain();assert.deepEqual(f.applied,['?view=warehouse','?view=module']);assert.equal(f.entries.length,3);f.controller.dispose();
});
test('clean Back supports multi-entry traversal; same URL entries do not reset a form',async()=>{
 const f=fixture();f.controller.push('/?view=module');f.controller.push('/?view=module');f.dirty(true);f.browser.history.go(-1);await f.drain();assert.equal(f.asks,0);assert.deepEqual(f.applied,[]);
 f.dirty(false);f.browser.history.go(-1);await f.drain();assert.deepEqual(f.applied,['?view=dashboard']);f.controller.dispose();
});
test('rapid Back during confirmation returns home without opening a second dialog or losing Forward',async()=>{
 const f=fixture();f.controller.push('/?view=purchase&purchase=new');f.controller.push('/?view=module');f.dirty(true);
 f.browser.history.go(-1);await f.drain();f.browser.history.go(-2);await f.drain();assert.equal(f.asks,1);assert.equal(f.browser.location.search,'?view=module');
 assert.equal(f.controller.push('/?view=other'),false);assert.equal(f.controller.replace('/?view=other'),false);
 f.respond(false);await f.drain();f.dirty(false);f.browser.history.go(-1);await f.drain();assert.equal(f.browser.location.search,'?view=purchase&purchase=new');f.controller.dispose();
});
test('denied history targets return home without confirming or clearing an entered form',async()=>{
 const f=fixture();f.controller.push('/?view=denied');f.controller.push('/?view=module');f.dirty(true);f.browser.history.go(-1);await f.drain();assert.equal(f.denials,1);assert.equal(f.asks,0);assert.deepEqual(f.applied,[]);assert.equal(f.browser.location.search,'?view=module');f.controller.dispose();
});
test('replace keeps the current index and unrelated state; reload retains history lineage',async()=>{
 const f=fixture();assert.equal(f.browser.history.state.other,'preserved');f.controller.push('/?view=purchase');f.controller.replace('/?view=purchase&request=R',{other:'kept'});assert.equal(f.entries.length,2);assert.equal(f.browser.history.state.other,'kept');f.controller.dispose();
 const reloaded=createAppHistory({...f.settings,session:undefined});f.browser.history.go(-1);await f.drain();assert.equal(f.browser.location.search,'?view=dashboard');reloaded.dispose();
});
test('a rejected confirmation promise preserves the form route',async()=>{
 const f=fixture();f.controller.dispose();const controller=createAppHistory({...f.settings,confirmLeave:()=>Promise.reject(Error('dialog failed'))});controller.push('/?view=module');f.dirty(true);f.browser.history.go(-1);await f.drain();assert.equal(f.browser.location.search,'?view=module');assert.deepEqual(f.applied,[]);controller.dispose();
});
test('disposing a pending history guard cannot later replay a saved confirmation',async()=>{
 const f=fixture();f.controller.push('/?view=module');f.dirty(true);f.browser.history.go(-1);await f.drain();f.controller.dispose();f.respond(true);await f.drain();assert.equal(f.browser.location.search,'?view=module');assert.deepEqual(f.applied,[]);
});
