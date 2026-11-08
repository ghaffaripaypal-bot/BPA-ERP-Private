import test from 'node:test';
import assert from 'node:assert/strict';
import {formFingerprint,requestFormContextChange,changeFormSelect,markFormSaved,requestWorkspaceChange} from '../app/lib/form-context.mjs';
import {productionExitReview,productionExitSourceGuidance} from '../app/lib/form-review.mjs';

test('production exit distinguishes missing real ready stock from absent approved ready routes',()=>{
 assert.match(productionExitSourceGuidance(['بسته بندی سایز 5 دوقلو']),/ثبت عملیاتی.*بسته بندی سایز 5 دوقلو/);
 assert.match(productionExitSourceGuidance([]),/هیچ مسیر عملیاتی مصوب/);
 assert.match(productionExitSourceGuidance(null),/ثبت عملیاتی/);
});

const field=(value,context=false)=>({name:'count',value,checked:null,context});
const fakeForm=(dirty=true)=>({dataset:{bpaUnsaved:String(dirty)},isConnected:true,resets:0,saves:0,replacements:0,order:[],reset(){this.resets++;this.order.push('reset');},dispatchEvent(event){if(event.type==='bpa:form-saved')this.saves++;if(event.type==='bpa:form-context-replacing'){this.replacements++;this.order.push('replacing');}return true;}});
function bus(listener){const prior=globalThis.window;globalThis.window={dispatchEvent:listener};return()=>{if(prior===undefined)delete globalThis.window;else globalThis.window=prior;};}
test('context selectors do not mark their own first selection dirty; editable content still does',()=>{
  assert.equal(formFingerprint([field('OLD',true),field('')]),formFingerprint([field('NEW',true),field('')]));
  assert.notEqual(formFingerprint([field('10')]),formFingerprint([field('11')]));
  assert.notEqual(formFingerprint([{name:'x',value:'',checked:false}]),formFingerprint([{name:'x',value:'',checked:true}]));
});
test('a cancelled context change keeps the selected value and all entered fields',async()=>{
  const form=fakeForm(),select={value:'NEW',form};let applied=0,detail;
  const restore=bus(event=>{detail=event.detail;detail.handled=true;});
  try{const pending=changeFormSelect({currentTarget:select},'OLD',()=>applied++);assert.equal(select.value,'OLD');assert.equal(applied,0);detail.complete(false);assert.equal(await pending,false);assert.equal(applied,0);assert.equal(form.resets,0);assert.equal(form.saves,0);assert.equal(form.replacements,0);}finally{restore();}
});
test('approval replaces only the requested form and runs a change exactly once',async()=>{
  const form=fakeForm(),other=fakeForm(),select={value:'NEW',form};let applied='',detail;
  const restore=bus(event=>{detail=event.detail;detail.handled=true;});
  try{const pending=changeFormSelect({currentTarget:select},'OLD',value=>{form.order.push('apply');applied=value;});detail.complete(true);detail.complete(true);assert.equal(await pending,true);assert.equal(applied,'NEW');assert.equal(form.resets,1);assert.deepEqual(form.order,['replacing','reset','apply']);assert.equal(form.replacements,1);assert.equal(other.replacements,0);assert.equal(other.resets,0);assert.equal(other.saves,0);}finally{restore();}
});
test('absence of the app confirmation listener fails closed without data loss',async()=>{
  const form=fakeForm();let applied=0;const restore=bus(()=>{});
  try{assert.equal(await requestFormContextChange(form,()=>applied++),false);assert.equal(applied,0);assert.equal(form.resets,0);}finally{restore();}
});
test('a clean form can change without a dialog; selecting the same context does nothing',async()=>{
  const form=fakeForm(false);let applied=0;
  assert.equal(await requestFormContextChange(form,()=>applied++),true);assert.equal(applied,1);
  assert.equal(await changeFormSelect({currentTarget:{value:'SAME',form}},'SAME',()=>applied++),false);assert.equal(applied,1);
});
test('guarding an asynchronous operation does not claim that the form was saved or reset',async()=>{
  const form=fakeForm();let started=0;const restore=bus(event=>{event.detail.handled=true;event.detail.complete(true);});
  try{assert.equal(await requestFormContextChange(form,()=>started++,false),true);assert.equal(started,1);assert.equal(form.resets,0);assert.equal(form.saves,0);assert.equal(form.replacements,0);}finally{restore();}
});
test('a disconnected form cannot clear the active form receipt',()=>{
  const form=fakeForm();form.isConnected=false;markFormSaved(form);assert.equal(form.saves,0);markFormSaved(null);
});
test('cancelling a workspace switch preserves all of its dirty forms',async()=>{
  const forms=[fakeForm(),fakeForm()];let changed=0;
  const restore=bus(event=>{event.detail.handled=true;event.detail.complete(false);});
  try{assert.equal(await requestWorkspaceChange({querySelectorAll:()=>forms},()=>changed++),false);assert.equal(changed,0);assert.ok(forms.every(form=>form.resets===0&&form.saves===0));}finally{restore();}
});
test('an approved workspace switch handles its own forms without touching another workspace',async()=>{
  const forms=[fakeForm(),fakeForm()],other=fakeForm();let changed=0;
  const restore=bus(event=>{event.detail.handled=true;event.detail.complete(true);});
  try{assert.equal(await requestWorkspaceChange({querySelectorAll:()=>forms},()=>changed++),true);assert.equal(changed,1);assert.ok(forms.every(form=>form.saves===1));assert.equal(other.saves,0);}finally{restore();}
});

const exit=(changes={})=>({order:{id:'ORDER',status:'released'},bom:{id:'BOM'},total:20,shift:'1',destination:{id:'PACK'},stapler:false,sourceLoading:false,sourceError:'',sources:[],sourceId:'',...changes});
test('unresolved ready-source lookup blocks even before the route is known to require a source',()=>{
  assert.match(productionExitReview(exit({sourceLoading:true})).at(-1)?.message||'',/منتظر/);
  assert.equal(productionExitReview(exit({sourceError:'READ_FAILED'})).at(-1)?.message,'READ_FAILED');
});
test('exit guidance requires a released order, fixed BOM, active shift and permitted destination',()=>{
  assert.deepEqual(productionExitReview(exit()),[]);
  for(const changes of [{order:null},{order:{status:'draft'}},{bom:null},{destination:null},{shift:''}])assert.ok(productionExitReview(exit(changes)).length);
});
test('exit guidance rejects invalid quantities and stapler output above the selected remainder',()=>{
  for(const total of [0,-1,1.5,NaN])assert.ok(productionExitReview(exit({total})).some(row=>row.target==='exit-count'));
  const changes={stapler:true,sourceId:'SOURCE',sources:[{id:'SOURCE',remainingQty:10}],total:10};
  assert.deepEqual(productionExitReview(exit(changes)),[]);
  assert.ok(productionExitReview(exit({...changes,total:11})).some(row=>row.target==='exit-count'));
  assert.ok(productionExitReview(exit({...changes,sourceId:'WRONG'})).some(row=>row.target==='exit-source'));
});
test('exit guidance distinguishes source loading, read failure and absent packaging output',()=>{
  assert.match(productionExitReview(exit({stapler:true,sourceLoading:true})).at(-1).message,/منتظر/);
  assert.equal(productionExitReview(exit({stapler:true,sourceError:'READ_FAILED'})).at(-1).message,'READ_FAILED');
  assert.match(productionExitReview(exit({stapler:true})).at(-1).message,/مانده/);
});
