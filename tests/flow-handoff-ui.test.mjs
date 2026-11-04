import {readAppPageSource} from './helpers/app-page-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const root=new URL('../',import.meta.url);
async function components({bomProductId}={}){
 const file=ts.createSourceFile('page.tsx',readAppPageSource(),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const names=['bomQuantityIssue','BomView','ProductionOrdersView','CleanroomRequestsView'];
 // SSR cannot click the picker. Hydrate only the explicitly selected product
 // state; derive hook names from the real component rather than an ordinal.
 const bom=file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='BomView');
 const stateNames=[];
 for(const statement of bom.body.statements)if(ts.isVariableStatement(statement))for(const declaration of statement.declarationList.declarations)
  if(ts.isArrayBindingPattern(declaration.name)&&ts.isCallExpression(declaration.initializer)&&declaration.initializer.expression.getText(file)==='useState')stateNames.push(declaration.name.elements[0].name.getText(file));
 const functions=names.map(name=>file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name).getText(file)).join('\n');
 const prefix=`import React,{useState as realUseState,useMemo,useEffect,useRef,useId} from ${JSON.stringify(new URL('node_modules/react/index.js',root).href)};
 const stateNames=${JSON.stringify(stateNames)},selectedProductId=${JSON.stringify(bomProductId||'')};let stateIndex=0;
 const useState=initial=>{const name=stateNames[stateIndex++];return realUseState(name==='selectedProductId'&&selectedProductId?selectedProductId:initial);};
 import {safeBomAmount} from ${JSON.stringify(new URL('app/lib/bom-amount.mjs',root).href)};
 import {selectCleanroomRequests} from ${JSON.stringify(new URL('app/lib/cleanroom-request-list.mjs',root).href)};
 const useMasterDefinitions=()=>({active:()=>[]});const useActionDialog=()=>({openDialog:async()=>null,dialogNode:null});const userCan=()=>true;const isQaOwner=u=>u.id==='usr-milad-zamani';const formatNumber=String;const normalizeSelectSearch=s=>String(s||'');const bomReadiness=()=>[];const catalogProductForPlan=(p)=>p[0];const displayDigits=String;const normalizeJalaliDate=String;const toJalaliString=()=> '1405/08/01';const formUnitOptions=[];const formatDate=String;const formatNotificationDate=String;
 const Null=()=>null;const ProductionSupplyPanel=Null,DataFeedback=Null,OperationFeedback=Null,OperationRecovery=Null,BomCalculationWarning=Null,IntegerInput=Null,JalaliDatePicker=Null,AssemblyPartReturn=Null,CollectionTable=({children})=>React.createElement('table',null,children),SortableTable=CollectionTable;
 `;
 const source=prefix+functions+'\nexport{'+names.join(',')+'};';
 return import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(source,{fileName:'page.tsx',compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText).toString('base64'));
}
const product={id:'P',code:'BPD-10',name:'تروکار ۱۰',family:'تروکار',variant:'دوقلو',isActive:1,bomStatus:'ready',canCreateRevision:true,requiresManagementChange:true};
const revision={id:'BR',productId:'P',revisionNo:1,status:'active',bomName:'نسخه مصوب',isUsed:true,canEdit:false};
test('used BOM renders history and hides line/metadata mutation controls',async()=>{
 const {BomView}=await components({bomProductId:product.id});
 const html=renderToStaticMarkup(React.createElement(BomView,{currentUser:{id:'usr-milad-zamani'},products:[product],revisions:[revision],lines:[{id:'L',bomRevisionId:'BR',itemName:'قطعه مصوب',quantity:'1',unit:'عدد'}],catalogItems:[],onChanged:async()=>{},loading:false,loadError:'',onRetry(){}}));
 assert.match(html,/قطعه مصوب/);assert.match(html,/نسخه.*استفاده.*قفل/);
 assert.doesNotMatch(html,/ویرایش نام BOM|حذف BOM|＋ افزودن ردیف|id="bom-add-line"|کالای مرکزی قطعه مصوب/);
 assert.match(html,/BOM جدید/);
});
test('cleanroom delivery UI follows API custody capability instead of warehouse title',async()=>{
 const {CleanroomRequestsView}=await components();const props={products:[],revisions:[],bomLines:[],orders:[],cleanroomStock:[],requests:[],history:[],onChanged:async()=>{}};
 const vahedi=renderToStaticMarkup(React.createElement(CleanroomRequestsView,{...props,currentUser:{id:'usr-vahedi',roleTitle:'مسئول برنامه‌ریزی'},canDeliver:true}));
 const ghavam=renderToStaticMarkup(React.createElement(CleanroomRequestsView,{...props,currentUser:{id:'usr-ghavamzadeh',roleTitle:'سرپرست انبارها'},canDeliver:false}));
 assert.match(vahedi,/کارپوشه تحویل/);assert.doesNotMatch(ghavam,/کارپوشه تحویل/);
});

test('BOM exception action is shown only when API marks the order unstarted and editable by manager',async()=>{
 const {ProductionOrdersView}=await components();const base={currentUser:{id:'usr-milad-zamani',roleTitle:'مدیر تولید'},users:[],plans:[],products:[product],revisions:[revision],lines:[],onChanged:async()=>{}};
 const order={id:'O',orderCode:'DT-X',planCode:'AP-X',productName:'تروکار ۱۰',targetCount:10,status:'released',bomRevisionId:'BR',bomRevisionNo:1};
 const yes=renderToStaticMarkup(React.createElement(ProductionOrdersView,{...base,orders:[{...order,canChangeBom:true}]}));
 const no=renderToStaticMarkup(React.createElement(ProductionOrdersView,{...base,orders:[{...order,canChangeBom:false}]}));
 assert.match(yes,/استثنای تغییر BOM/);assert.doesNotMatch(no,/استثنای تغییر BOM/);
});
