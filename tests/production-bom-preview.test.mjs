import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import ts from 'typescript';import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';
const root=new URL('../',import.meta.url);
const require=createRequire(import.meta.url),draftFile=new URL('app/components/FormDraft.tsx',root);
// Execute the actual draft hook with its production dependencies. With no
// authenticated provider this SSR fixture has ordinary empty initial state.
const draftCode=ts.transpileModule(readFileSync(draftFile,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from\s+(['"])([^'"]+)\1/g,(_all,_quote,id)=>'from '+JSON.stringify(id.startsWith('.')?new URL(id,draftFile).href:pathToFileURL(require.resolve(id)).href));
const draftModule='data:text/javascript;base64,'+Buffer.from(draftCode).toString('base64');
async function component(){
 const file=ts.createSourceFile('ProductionOrdersView.tsx',readFileSync(new URL('app/components/workspaces/ProductionOrdersView.tsx',root),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const declaration=file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ProductionOrdersView');assert.ok(declaration);
 const prefix=`import React,{useState,useEffect} from ${JSON.stringify(new URL('node_modules/react/index.js',root).href)};import {DraftForm,useDraftState} from ${JSON.stringify(draftModule)};const useActionDialog=()=>({openDialog:async()=>null,dialogNode:null}),userCan=()=>false,isQaOwner=()=>false,catalogProductForPlan=()=>undefined,formatNumber=String,displayDigits=String,normalizeJalaliDate=String,toJalaliString=()=> '1405/08/01';const Null=()=>null,ProductionSupplyPanel=Null,DataFeedback=Null,OperationFeedback=Null,JalaliDatePicker=Null,IntegerInput=Null,SortableTable=({children})=>React.createElement('table',null,children);`;
 return (await import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(prefix+declaration.getText(file)+';export{ProductionOrdersView};',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.React}}).outputText).toString('base64'))).ProductionOrdersView;
}
const order={id:'SYN-O',orderCode:'SYN-DT',planId:'SYN-PLAN',planCode:'SYN-AP',productName:'محصول آزمایشی',bomRevisionId:'SYN-FROZEN',bomRevisionNo:2,targetCount:1,status:'released',workDate:'1405/08/01',responsibleName:'مجری آزمایشی'};
const revisions=[{id:'SYN-FROZEN',productId:'SYN-P',revisionNo:2,status:'archived',bomName:'مرجع مصرف تاریخی',sourceName:'سند تاریخی آزمایشی'},{id:'SYN-CURRENT',productId:'SYN-P',revisionNo:3,status:'active',bomName:'مرجع جاری نامرتبط'}];
const lines=[{id:'SYN-L',bomRevisionId:'SYN-FROZEN',itemName:'جزء تاریخی',quantity:'2',unit:'عدد'},{id:'SYN-OTHER',bomRevisionId:'SYN-CURRENT',itemName:'جزء جاری نامرتبط',quantity:'7',unit:'عدد'}];
async function render(rs=revisions){return renderToStaticMarkup(React.createElement(await component(),{currentUser:{displayName:'مجری آزمایشی',roleTitle:'سرپرست تولید'},users:[],plans:[],products:[],revisions:rs,lines,orders:[order],onChanged:async()=>{}}));}
test('issued instruction shows exact frozen BOM identity and source, even after archive',async()=>{const html=await render();assert.match(html,/مرجع مصرف تاریخی/);assert.match(html,/سند تاریخی آزمایشی/);assert.match(html,/SYN-FROZEN/);assert.match(html,/جزء تاریخی/);assert.doesNotMatch(html,/مرجع جاری نامرتبط|جزء جاری نامرتبط/);});
test('missing or mismatched metadata never silently substitutes the active BOM',async()=>{for(const rs of [revisions.slice(1),[{...revisions[0],revisionNo:9},revisions[1]]]){const html=await render(rs);assert.match(html,/SYN-FROZEN/);assert.match(html,/مرجع BOM در فهرست فعلی یافت نشد/);assert.doesNotMatch(html,/مرجع مصرف تاریخی|مرجع جاری نامرتبط/);}});
