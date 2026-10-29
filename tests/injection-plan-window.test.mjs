import test from 'node:test';
import assert from 'node:assert/strict';
test('injection pagination never splits a multi-part program and keeps focused programs visible',async()=>{
 const {injectionProgramWindow}=await import('../app/lib/injection-program-window.mjs');
 const rows=Array.from({length:23},(_,i)=>({id:`P${i}`,machineCode:'M1',batchId:`B${i}`,batchRowNo:1}));rows.splice(20,0,{id:'P19-2',machineCode:'M1',batchId:'B19',batchRowNo:2});
 const first=injectionProgramWindow(rows,20);assert.equal(first.total,23);assert.equal(first.groups.length,20);assert.deepEqual(first.groups.at(-1).map(x=>x.id),['P19','P19-2']);
 const focused=injectionProgramWindow(rows,20,'P22');assert.equal(focused.groups[0][0].id,'P22');assert.equal(injectionProgramWindow(rows,40).groups.length,23);assert.equal(injectionProgramWindow(rows,0).groups.length,0);
 assert.deepEqual(rows[0].id,'P0');
 const reverse=injectionProgramWindow(rows,2,'',(a,b)=>b[0].id.localeCompare(a[0].id,undefined,{numeric:true}));assert.equal(reverse.groups[0][0].id,'P22');
});
