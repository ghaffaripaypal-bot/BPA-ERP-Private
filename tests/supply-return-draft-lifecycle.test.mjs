import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createDraftStore} from '../app/lib/form-draft-store.mjs';
import {markFormCommitted} from '../app/lib/form-draft-events.mjs';
import {inputNumber} from '../app/lib/locale-format.mjs';

const root=new URL('../',import.meta.url),require=createRequire(import.meta.url);
const supply=readFileSync(new URL('app/components/ProductionSupplyPanel.tsx',root),'utf8');
const returns=readFileSync(new URL('app/components/workspaces/InjectionMaterialRequestsPanel.tsx',root),'utf8');
function declaration(source,name){
 const tree=ts.createSourceFile('fixture.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let found;
 function visit(node){if((ts.isFunctionDeclaration(node)||ts.isVariableDeclaration(node))&&node.name?.getText(tree)===name)found=node;ts.forEachChild(node,visit);}visit(tree);
 assert.ok(found,`actual ${name} declaration is present`);return {tree,node:found};
}
function execute(source,name,context){
 const {tree,node}=declaration(source,name),body=(ts.isVariableDeclaration(node)?node.initializer:node).getText(tree);
 return vm.runInNewContext(ts.transpileModule('('+body+')',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
}
function storage(){const values=new Map();return {getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};}
function moduleUrl(relative){
 const file=new URL(relative,root),code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from\s+(['"])([^'"]+)\1/g,(_all,_quote,id)=>'from '+JSON.stringify(id.startsWith('.')?new URL(id,file).href:pathToFileURL(require.resolve(id)).href));
 return 'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
}

test('actual supply-priority handler retains failed drafts, sends the current server revision and clears only after confirmed success',async()=>{
 const backing=storage(),store=createDraftStore('A','production-order-priority:O1',backing),other=createDraftStore('A','production-order-priority:O2',backing);
 store.set('priority','12');other.set('priority','99');let ok=false,request,error,closed=false;
 const context={priorityDraft:{id:'O1',value:'3',revision:17},priorityValue:store.get('priority'),canEditPriority:true,busy:false,loading:false,error:'',inputNumber,AbortSignal,
  priorityDraftActions:{commit:()=>store.commit()},setBusy:()=>{},setError:value=>{error=value;},setNotice:()=>{},setPriorityDraft:value=>{closed=value===null;},refresh:async()=>{},
  fetch:async(_url,options)=>{request=JSON.parse(options.body);return {ok,json:async()=>ok?{}:{error:'conflict'}};}};
 const save=execute(supply,'savePriority',context);await save();assert.equal(error,'conflict');assert.equal(store.hasDraft(),true);assert.equal(closed,true,'the existing error path closes the editor but must retain its unsaved value');
 assert.deepEqual(request,{action:'set-priority',orderId:'O1',priority:12,expectedRevision:17});
 ok=true;await save();assert.equal(store.hasDraft(),false);assert.equal(other.get('priority'),'99');assert.equal(closed,true);
 context.canEditPriority=false;request=null;await save();assert.equal(request,null,'a saved value cannot restore write permission');
});

test('actual return handler commits its own form only after the server confirms and preserves failed values',async()=>{
 const backing=storage(),store=createDraftStore('A','injection:return:R1',backing);store.set('actualKg',0.2);
 const form=new EventTarget();form.fields=new Map([['materialRequestId','M1'],['returnedKg','0.2'],['correctionReason','وزن واقعی بررسی شد'],['verified','on']]);form.addEventListener('bpa:form-committed',()=>store.commit());
 class Fields{constructor(value){this.values=value.fields;}get(key){return this.values.get(key);}has(key){return this.values.has(key);}}
 let ok=false,request,error,rows=[{id:'R1'},{id:'R2'}];
 const context={saving:false,canWarehouse:true,FormData:Fields,inputNumber,currentUser:{id:'A'},markFormCommitted,
  setSaving:()=>{},setError:value=>{error=value;},setReturnNotice:()=>{},setReturnDeclarations:update=>{rows=update(rows);},load:async()=>{},
  operationFetch:async(_url,options,owner)=>{assert.equal(owner,'A');request=JSON.parse(options.body);return {ok,json:async()=>ok?{}:{error:'retry'}};}};
 const confirm=execute(returns,'confirmReturn',context),event={preventDefault(){},currentTarget:form},row={id:'R1',kg:0.25};
 await confirm(event,row);assert.equal(error,'retry');assert.equal(store.get('actualKg'),0.2);assert.equal(store.hasDraft(),true);assert.equal(rows.length,2);
 assert.equal(request.returnedKg,0.2);assert.equal(request.reportId,'R1');assert.equal(request.materialRequestId,'M1');
 ok=true;await confirm(event,row);assert.equal(store.hasDraft(),false);assert.deepEqual(rows,[{id:'R2'}]);
 form.fields.delete('verified');request=null;await confirm(event,row);assert.equal(request,null,'a saved weight cannot bypass a new verification');
});

test('actual return form restores editable values per account/report and always starts verification unchecked',async()=>{
 const {tree,node}=declaration(returns,'InjectionReturnForm');
 const draftModule=moduleUrl('app/components/FormDraft.tsx');
 const source=`import React,{useId,useState} from ${JSON.stringify(pathToFileURL(require.resolve('react')).href)};
 import {DraftForm,useDraftState,FormDraftProvider} from ${JSON.stringify(draftModule)};
 import {NumericInput} from ${JSON.stringify(moduleUrl('app/components/NumericInput.tsx'))};
 import {formatLocalNumber,inputNumber} from ${JSON.stringify(new URL('app/lib/locale-format.mjs',root).href)};
 import {exactQuantityDifference} from ${JSON.stringify(new URL('app/lib/purchase-receipts.mjs',root).href)};
 const normalizeJalaliDate=String;
 ${node.getText(tree)}
 export {InjectionReturnForm,FormDraftProvider};`;
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
 const {InjectionReturnForm,FormDraftProvider}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 const backing=storage(),saved=createDraftStore('A','injection:return:R1',backing);saved.set('actualKg',0.2);saved.set('unknownLot',true);saved.setNative({'verified:on':{checked:true}});
 const previous=globalThis.window;globalThis.window={localStorage:backing};
 const render=(user,id)=>renderToStaticMarkup(React.createElement(FormDraftProvider,{userId:user},React.createElement(InjectionReturnForm,{row:{id,kg:0.25,requiresUnknownLot:true,catalogItemId:'C1',materialName:'ماده',workDate:'1405/08/01',reportedBy:'نمونه'},requests:[],saving:false,onSubmit:()=>{}})));
 try{
  const restored=render('A','R1'),otherReport=render('A','R2'),otherUser=render('B','R1');
  assert.match(restored,/aria-valuenow="0.2"/);assert.match(otherReport,/aria-valuenow="0.25"/);assert.match(otherUser,/aria-valuenow="0.25"/);
  for(const html of [restored,otherReport,otherUser]){const checkbox=html.match(/<input[^>]*name="verified"[^>]*>/)?.[0];assert.ok(checkbox);assert.match(checkbox,/data-no-draft/);assert.doesNotMatch(checkbox,/checked/);}
 }finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
});
