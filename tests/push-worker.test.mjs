import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const source=()=>readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
function worker(){const handlers={},shown=[],opened=[],lifecycle=[];const self={location:{origin:'https://erp.test'},skipWaiting:async()=>lifecycle.push('skipWaiting'),addEventListener:(name,fn)=>handlers[name]=fn,registration:{showNotification:async(...args)=>shown.push(args)},clients:{claim:async()=>lifecycle.push('claim'),matchAll:async()=>[],openWindow:async url=>opened.push(url)}};vm.runInNewContext(source(),{self,URL,console});return{handlers,shown,opened,lifecycle};}
test('Push-only worker activates updates and takes existing tabs without waiting for them to close',async()=>{
 const w=worker();let pending;w.handlers.install?.({waitUntil:promise=>pending=promise});await pending;w.handlers.activate?.({waitUntil:promise=>pending=promise});await pending;assert.deepEqual(w.lifecycle,['skipWaiting','claim']);
});
test('Push worker shows minimal Persian notifications and contains no private response cache',async()=>{
 const w=worker();let pending;w.handlers.push({data:{json:()=>({title:'سامانه کارخانه',body:'یک کار نیازمند اقدام شماست.',url:'/?view=purchase&request=PR-1',tag:'one'})},waitUntil:p=>pending=p});await pending;assert.equal(w.shown.length,1);assert.equal(w.shown[0][1].dir,'rtl');assert.equal(w.shown[0][1].lang,'fa');assert.equal(w.handlers.fetch,undefined);
});
test('notification clicks only open allowed same-origin ERP routes',async()=>{
 for(const [url,expected] of [['/?view=purchase&request=PR-1','/?view=purchase&request=PR-1'],['/?view=chat&conversationId=CHAT-1','/?view=chat&conversationId=CHAT-1'],['/?view=daily-reports&task=DR-1','/?view=daily-reports&task=DR-1'],['https://evil.test/steal','/?view=dashboard'],['/api/files?key=private','/?view=dashboard'],['/?view=admin','/?view=dashboard']]){const w=worker();let pending;w.handlers.notificationclick({notification:{data:{url},close(){}},waitUntil:p=>pending=p});await pending;assert.equal(w.opened[0],'https://erp.test'+expected);}
});
