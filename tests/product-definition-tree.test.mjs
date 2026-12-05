import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findModuleTreeChild,moveModuleTreeInput} from '../app/lib/product-definition-tree.mjs';

const input=(name,quantity=1,identity={})=>({name,quantity,unit:'عدد',source:'fixture',...identity});
const makeModule=(name,inputs=[],family='trocar')=>({id:family+':'+name,name,family,kind:'module',inputs,references:[],source:'fixture'});
const pin=input('مغزی شیر','۲',{catalogItemId:'catalog-pin'});
const fixture=()=>[makeModule('پیش‌تولید',[pin,input('بدنه')]),makeModule('پرس',[input('پیش‌تولید')]),makeModule('بسته‌بندی',[input('پرس')]),makeModule('قطعه مستقل',[],'clips')];

test('moving a confirmed catalog row retains its quantity, unit, reference and any other stage',()=>{
 const source=fixture();
 const moved=moveModuleTreeInput(source,source[0].id,0,source[1].id);
 assert.deepEqual(moved[0].inputs,[source[0].inputs[1]]);
 assert.deepEqual(moved[1].inputs,[...source[1].inputs,pin]);
 assert.equal(moved[2],source[2]); assert.equal(source[0].inputs[0],pin);
});
test('reordering preserves legacy input while moves reject unknown parts, cycles and other families',()=>{
 const source=fixture();
 assert.deepEqual(moveModuleTreeInput(source,source[0].id,1,source[0].id,0)[0].inputs,[source[0].inputs[1],pin]);
 assert.throws(()=>moveModuleTreeInput(source,source[0].id,1,source[1].id),/کاتالوگ/);
 assert.throws(()=>moveModuleTreeInput(source,source[1].id,0,source[0].id),/چرخه/);
 assert.throws(()=>moveModuleTreeInput(source,source[0].id,0,source[3].id),/خانواده/);
 const duplicate=fixture();duplicate[1].inputs.push(pin);
 assert.throws(()=>moveModuleTreeInput(duplicate,duplicate[0].id,0,duplicate[1].id),/وجود دارد/);
});
test('a catalog item never becomes a module because of a shared display name',()=>{
 const source=fixture();
 const index=new Map(source.map(row=>[row.id,row]));
 assert.equal(findModuleTreeChild(index,source[1],input('پیش‌تولید',1,{catalogItemId:'same-name'})),undefined);
 assert.equal(findModuleTreeChild(index,source[1],source[1].inputs[0]),source[0]);
});
