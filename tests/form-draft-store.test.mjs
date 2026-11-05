import test from 'node:test';
import assert from 'node:assert/strict';

const mod=await import('../app/lib/form-draft-store.mjs').catch(()=>({}));
test('draft store isolates users and forms and never stores credential fields',()=>{
 assert.equal(typeof mod.createDraftStore,'function','shared draft store must exist');
 const data=new Map(),storage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
 const a=mod.createDraftStore('a','leave',storage);a.set('notes','یادداشت');a.set('rows',[{quantity:'۲',password:'never',otp:'123456',pin:'1234',token:'secret'}]);
 assert.equal(mod.createDraftStore('a','leave',storage).get('notes'),'یادداشت');
 assert.equal(mod.createDraftStore('b','leave',storage).get('notes'),undefined);
 assert.equal(mod.createDraftStore('a','purchase',storage).get('notes'),undefined);
 assert.deepEqual(mod.createDraftStore('a','leave',storage).get('rows'),[{quantity:'۲'}]);
 assert.ok(![...data.values()].join('').includes('never'));
});
test('commit clears only that scope; post-success resets cannot resurrect the draft',()=>{
 assert.equal(typeof mod.createDraftStore,'function');
 const data=new Map(),storage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
 const a=mod.createDraftStore('a','one',storage),b=mod.createDraftStore('a','two',storage);a.set('value','draft');b.set('value','other');
 a.commit();a.set('value','');assert.equal(a.hasDraft(),false);assert.equal(b.hasDraft(),true);
 a.edit();a.set('value','next');assert.equal(a.hasDraft(),true);a.clear();assert.equal(a.get('value'),undefined);assert.equal(a.hasDraft(),false);
});
test('malformed storage is not executed and storage failure is explicit',()=>{
 assert.equal(typeof mod.createDraftStore,'function');
 const broken=mod.createDraftStore('a','one',{getItem:()=>'{broken',setItem:()=>{throw Error('quota');},removeItem:()=>{}});
 broken.set('notes','keep');assert.match(broken.error(),/ذخیره/);assert.equal(broken.get('notes'),'keep');
});

test('replacing form context discards native replay without losing hook fields or another form',()=>{
 const data=new Map(),storage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
 const a=mod.createDraftStore('a','one',storage),b=mod.createDraftStore('a','two',storage);
 a.set('module','selected');a.set('total',12);a.setNative({moduleName:{value:''},notes:{value:'old'}});b.setNative({notes:{value:'other'}});
 const generation=a.generation();
 a.discardNative();
 assert.equal(a.generation(),generation+1);assert.deepEqual(a.native(),{});
 assert.equal(a.get('module'),'selected');assert.equal(a.get('total'),12);assert.deepEqual(b.native(),{notes:{value:'other'}});
 a.set('total',0);assert.equal(a.hasDraft(),true);assert.equal(JSON.parse(data.get(a.key)).fields.total,0);
});
