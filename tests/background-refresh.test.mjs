import test from 'node:test';
import assert from 'node:assert/strict';
import {canBackgroundRefresh,installBackgroundRefresh} from '../app/lib/background-refresh.mjs';
import {committedPurchase,mergeCommittedPurchases,purchaseSnapshotCaughtUp} from '../app/lib/purchase-committed-state.mjs';
function surfaces(){let tick,blocked=false,editing=false;const doc=new EventTarget(),browser=new EventTarget();doc.visibilityState='visible';doc.querySelector=()=>blocked?{}:null;doc.activeElement={matches:()=>editing};browser.setInterval=fn=>(tick=fn,1);browser.clearInterval=()=>tick=null;return{doc,browser,tick:()=>tick?.(),set blocked(v){blocked=v;},set editing(v){editing=v;}};}
test('background refresh defers during dirty forms, editing, dialogs and hidden tabs, then resumes without reload',async()=>{
 const s=surfaces();let calls=0;const stop=installBackgroundRefresh({browser:s.browser,document:s.doc,refresh:async()=>calls++});
 s.blocked=true;await s.tick();assert.equal(calls,0);s.blocked=false;s.editing=true;await s.tick();assert.equal(calls,0);s.editing=false;s.doc.visibilityState='hidden';await s.tick();assert.equal(calls,0);s.doc.visibilityState='visible';assert.equal(canBackgroundRefresh(s.doc),true);await s.tick();assert.equal(calls,1);stop();assert.equal(s.tick(),undefined);s.browser.dispatchEvent(new Event('focus'));assert.equal(calls,1);
});
test('background refresh never overlaps slow reads and recovers after errors',async()=>{
 const s=surfaces();let release,calls=0;installBackgroundRefresh({browser:s.browser,document:s.doc,refresh:async()=>{calls++;if(calls===1)await new Promise(r=>release=r);else throw Error('offline');}});
 const first=s.tick();await s.tick();s.browser.dispatchEvent(new Event('focus'));assert.equal(calls,1);release();await first;await s.tick();assert.equal(calls,2);await s.tick();assert.equal(calls,3);
});
test('committed purchase remains approved across stale lists and accepts newer server progress',()=>{
 const row={id:'A',status:'pending',subject:'local'},approved=committedPurchase(row,'approve',{purchaseRequest:{...row,status:'approved'}});
 assert.equal(mergeCommittedPurchases([row],{A:approved})[0].status,'approved');assert.equal(purchaseSnapshotCaughtUp(row,approved),false);assert.equal(mergeCommittedPurchases([{...row,status:'purchasing'}],{A:approved})[0].status,'purchasing');
 assert.equal(committedPurchase(row,'reject',{}).status,'rejected');assert.equal(purchaseSnapshotCaughtUp({...row,status:'approved'},{...row,status:'rejected'}),false);assert.throws(()=>committedPurchase(row,'approve',{purchaseRequest:{id:'OTHER'}}));
});
test('committed purchase review survives stale pending reads and accepts later approved decisions',()=>{
 const pending={id:'P',status:'pending'},reviewed=committedPurchase(pending,'under-review',{});
 assert.equal(reviewed.status,'under_review');assert.equal(mergeCommittedPurchases([pending],{P:reviewed})[0].status,'under_review');
 assert.equal(mergeCommittedPurchases([{...pending,status:'approved'}],{P:reviewed})[0].status,'approved');
 assert.equal(mergeCommittedPurchases([{...pending,status:'rejected'}],{P:reviewed})[0].status,'rejected');
});
