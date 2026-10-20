import test from 'node:test';import assert from 'node:assert/strict';
import * as navigation from '../app/lib/workbench-navigation.mjs';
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
