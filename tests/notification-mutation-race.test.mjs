import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import ts from 'typescript';
function setup(){
 const source=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
 const start=source.indexOf('  const refreshNotifications = useCallback('),end=source.indexOf('  useEffect(()=>{',start);
 const mutationStart=source.indexOf('  const mutateNotifications='),mutationEnd=source.indexOf('  const markNotification =',mutationStart);
 const code=ts.transpileModule(source.slice(start,end)+source.slice(mutationStart,mutationEnd)+'return {refreshNotifications,mutateNotifications};',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const pending=[],posts=[],state={notices:[]},badgeRefreshes=[];
 const window=Object.assign(new EventTarget(),{location:{origin:'http://localhost'}});
 window.addEventListener('bpa:tasks-changed',()=>badgeRefreshes.push(state.notices.map(row=>row.id)));
 const deps={soundEnabled:()=>false,resetSound:()=>{},observePersonalSound:()=>{},notificationUser:{current:'A'},notificationGeneration:{current:0},notificationMutation:{current:false},notificationSeen:{current:null},displayClock:{observe(){}},window,document:{visibilityState:'visible'},useCallback:fn=>fn,observeDisplayFetch:fetch=>fetch,fetch:()=>new Promise(resolve=>pending.push(resolve)),requestJson:()=>new Promise(resolve=>posts.push(resolve)),setUserNotifications:rows=>{state.notices=rows;},setNewNotification:()=>{}};
 return {...new Function(...Object.keys(deps),code)(...Object.values(deps)),deps,pending,posts,state,badgeRefreshes};
}
test('late poll cannot undo confirmed read-all and polls cannot replace active mutation',async()=>{
 const h=setup(),old=h.refreshNotifications();const mutation=h.mutateNotifications('read-all');await h.refreshNotifications();assert.equal(h.pending.length,1);
 h.posts[0]({notifications:[{id:'N',isRead:1}]});await mutation;assert.deepEqual(h.badgeRefreshes,[['N']]);
 h.pending[0](Response.json({notifications:[{id:'N',isRead:0}]}));await old;assert.equal(h.state.notices[0].isRead,1);assert.deepEqual(h.badgeRefreshes,[['N']]);
});
test('out-of-order polls, changed account and malformed POST cannot replace owned state',async()=>{
 const h=setup(),first=h.refreshNotifications(),second=h.refreshNotifications();h.pending[1](Response.json({notifications:[{id:'LATEST'}]}));await second;h.pending[0](Response.json({notifications:[{id:'OLD'}]}));await first;assert.equal(h.state.notices[0].id,'LATEST');
 const mutation=h.mutateNotifications('read-all');h.deps.notificationUser.current='B';h.posts[0]({notifications:[{id:'A'}]});await assert.rejects(mutation,/نشست/);assert.equal(h.state.notices[0].id,'LATEST');
 const malformed=h.mutateNotifications('read-all');h.posts[1]({});await assert.rejects(malformed,/پاسخ/);assert.equal(h.state.notices[0].id,'LATEST');assert.equal(h.deps.notificationMutation.current,false);assert.deepEqual(h.badgeRefreshes,[]);
});
