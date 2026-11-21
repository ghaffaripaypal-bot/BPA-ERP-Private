import test from 'node:test';import assert from 'node:assert/strict';
import * as navigation from '../app/lib/workbench-navigation.mjs';
test('all-open ordering puts real future deadlines before undated work and is shared by the three focus actions',()=>{
 const groups=[{id:'purchase-buy',view:'purchase',total:2,tasks:[{id:'old',groupId:'purchase-buy',targetView:'purchase',createdAt:'2026-01-01 10:00:00'},{id:'recent',groupId:'purchase-buy',targetView:'purchase',createdAt:'2026-10-20 10:00:00'}]},
 {id:'ncr-rework',view:'nonconformities',total:2,tasks:[{id:'later',groupId:'ncr-rework',targetView:'nonconformities',dueDate:'1405/08/01',createdAt:'2026-10-01 10:00:00'},{id:'next',groupId:'ncr-rework',targetView:'nonconformities',dueDate:'1405/07/29',createdAt:'2026-10-02 10:00:00'}]}];
 assert.equal(typeof navigation.workbenchOrderedTasks,'function');
 const ordered=navigation.workbenchOrderedTasks(groups,new Set(['purchase','nonconformities']),'1405/07/28');
 assert.deepEqual(ordered.map(row=>row.task.id),['next','later','old','recent']);
 assert.deepEqual(navigation.workbenchFocus(groups,new Set(['purchase','nonconformities']),'1405/07/28').actions.map(row=>row.task.id),['next','later','old']);
});
test('task timing uses Tehran day end for an NCR deadline and leaves missing SLA unknown',()=>{
 assert.equal(typeof navigation.workbenchTaskTiming,'function');
 const result=navigation.workbenchTaskTiming({groupId:'ncr-rework',dueDate:'1405/07/28',createdAt:'2026-10-19 20:30:00'},Date.parse('2026-10-20T23:30:00Z'));
 assert.equal(result.ageHours,27);assert.equal(result.overdueHours,3);assert.equal(result.slaHours,null);
 const planned=navigation.workbenchTaskTiming({groupId:'production-execute',dueDate:'1405/07/01',createdAt:''},Date.parse('2026-10-20T23:30:00Z'));
 assert.equal(planned.overdueHours,null);assert.equal(planned.ageHours,null);
});
test('dashboard action focus respects authorized groups, real deadlines and full server totals',()=>{
 assert.equal(typeof navigation.workbenchFocus,'function');
 const groups=[{id:'production-execute',view:'work-orders',total:12,tasks:[{id:'production',groupId:'production-execute',targetView:'work-orders',dueDate:'1405/07/01',createdAt:'2026-10-01'}]},
  {id:'ncr-rework',view:'nonconformities',total:3,tasks:[{id:'late',groupId:'ncr-rework',targetView:'nonconformities',dueDate:'۱۴۰۵/۰۷/۲۷',createdAt:'2026-10-20'},{id:'today',groupId:'ncr-rework',targetView:'nonconformities',dueDate:'1405/07/28',createdAt:'2026-10-20'}]},
  {id:'purchase-approve',view:'purchase',total:5,tasks:[{id:'denied',groupId:'purchase-approve',targetView:'purchase',createdAt:'2026-09-01'}]}];
 const focus=navigation.workbenchFocus(groups,new Set(['work-orders','nonconformities']),'1405/07/28');
 assert.deepEqual(focus.actions.map(r=>r.task.id),['late','today','production']);assert.equal(focus.total,15);
 assert.equal(focus.actions[0].timing,'مهلت گذشته');assert.equal(focus.actions[1].timing,'مهلت امروز');
 assert.equal(focus.actions[2].timing,'تاریخ برنامه');
});
test('focus is a short preview and cannot invent tasks from a count or expose unauthorized targets',()=>{
 assert.equal(typeof navigation.workbenchFocus,'function');
 const tasks=Array.from({length:8},(_,i)=>({id:String(i),targetView:i===0?'admin':'purchase',createdAt:'2026-10-01',dueDate:''}));
 const focus=navigation.workbenchFocus([{id:'purchase-buy',view:'purchase',total:99,tasks}],new Set(['purchase']),'1405/07/28');
 assert.equal(focus.actions.length,3);assert.equal(focus.total,99);assert.equal(focus.actions.some(r=>r.task.id==='0'),false);
 assert.equal(navigation.workbenchFocus([],new Set(),'1405/07/28').actions.length,0);
});

test('a finished workbench group is not kept as the active filter',()=>{
 const groups=[{id:'purchase-buy',total:0,tasks:[]},{id:'quality-receive',total:2,tasks:[{id:'open'}]}];
 assert.equal(navigation.workbenchSelectedGroup(groups,'purchase-buy'),'');
 assert.equal(navigation.workbenchSelectedGroup(groups,'quality-receive'),'quality-receive');
 assert.equal(navigation.workbenchSelectedGroup(groups,''),'');
});
