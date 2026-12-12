import {readAppPageSource} from './helpers/app-page-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import React from 'react';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {renderToStaticMarkup} from 'react-dom/server';
const root=new URL('../',import.meta.url),require=createRequire(import.meta.url);
// Import the production draft module and its actual dependencies inside the
// source-execution fixture; no hook behavior is reimplemented here.
const draftFile=new URL('app/components/FormDraft.tsx',root);
const draftCode=ts.transpileModule(readFileSync(draftFile,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from\s+(['"])([^'"]+)\1/g,(_all,_quote,id)=>'from '+JSON.stringify(id.startsWith('.')?new URL(id,draftFile).href:pathToFileURL(require.resolve(id)).href));
const draftModule='data:text/javascript;base64,'+Buffer.from(draftCode).toString('base64');
function actualModule(relative){
 const file=new URL(relative,root);
 const source=readFileSync(file,'utf8').replace(/^import\s+['"][^'"]+\.css['"];?\s*$/gm,'');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from\s+(['"])([^'"]+)\1/g,(_all,_quote,id)=>'from '+JSON.stringify(id.startsWith('.')?new URL(id,file).href:pathToFileURL(require.resolve(id)).href));
 return 'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
}
async function components({bomProductId}={}){
 const file=ts.createSourceFile('page.tsx',readAppPageSource(),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const names=['bomQuantityIssue','BomView','ProductionOrdersView','RequestDraftValues','CleanroomRequestsView'];
 // SSR cannot click the product picker. Supply only the selected product's
 // initial value to its real draft hook, using the same stable field identity.
 const functions=names.map(name=>file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name).getText(file)).join('\n');
 const prefix=`import React,{useState,useMemo,useEffect,useRef,useId} from ${JSON.stringify(new URL('node_modules/react/index.js',root).href)};
 import {DraftForm,useDraftState as actualUseDraftState,useDraftActions,useDraftCommitter} from ${JSON.stringify(draftModule)};
 import {DiagnosticReference,useDiagnosticError} from ${JSON.stringify(actualModule('app/components/DiagnosticReference.tsx'))};
 import {usePlanningWorkspace} from ${JSON.stringify(actualModule('app/components/PlanningWorkspace.tsx'))};
 import {markFormCommitted} from ${JSON.stringify(new URL('app/lib/form-draft-events.mjs',root).href)};
 import {isProductionPlanner,isFactoryManager} from ${JSON.stringify(new URL('app/lib/system-access.mjs',root).href)};
 import {permissionAllows} from ${JSON.stringify(new URL('app/lib/access-policy.mjs',root).href)};
 const selectedProductId=${JSON.stringify(bomProductId||'')};
 const useDraftState=(draftId,field,initial)=>actualUseDraftState(draftId,field,draftId==='bom-context'&&field==='productId'&&selectedProductId?selectedProductId:initial);
 import {safeBomAmount} from ${JSON.stringify(new URL('app/lib/bom-amount.mjs',root).href)};
 import {BOM_OWNER_ID} from ${JSON.stringify(new URL('app/lib/bom-revision-policy.mjs',root).href)};
 import {cleanroomOptions} from ${JSON.stringify(new URL('app/lib/cleanroom-matching.mjs',root).href)};
 import {requestStockLabel} from ${JSON.stringify(new URL('app/lib/production-activity.mjs',root).href)};
 import {formatStockQuantity} from ${JSON.stringify(new URL('app/lib/stock-quantity.mjs',root).href)};
 import {selectCleanroomRequests} from ${JSON.stringify(new URL('app/lib/cleanroom-request-list.mjs',root).href)};
 const useMasterDefinitions=()=>({active:()=>[]});const useActionDialog=()=>({openDialog:async()=>null,dialogNode:null});const userCan=()=>true;const isQaOwner=u=>u.id==='usr-milad-zamani';const formatNumber=String;const normalizeSelectSearch=s=>String(s||'');const bomReadiness=()=>[];const catalogProductForPlan=(p)=>p[0];const displayDigits=String;const normalizeJalaliDate=String;const toJalaliString=()=> '1405/08/01';const formUnitOptions=[];const formatDate=String;const formatNotificationDate=String;
 const useDiagnosticError=()=>{const [error,setError]=useState('');return [error,setError,'']};const DiagnosticReference=()=>null;const usePlanningWorkspace=()=>null;const useProductionPlanShortages=()=>({summaries:[],loading:false,error:""});const OrderPlanShortage=()=>null;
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
 const {ProductionOrdersView}=await components();const base={currentUser:{id:'usr-milad-zamani',roleTitle:'مدیر تولید',accessResolved:true,permissions:['plan','plan:monthly','work-orders'].map(viewId=>({viewId,canView:1,canRecord:viewId==='work-orders'?1:0}))},users:[],plans:[],products:[product],revisions:[revision],lines:[],onChanged:async()=>{}};
 const order={id:'O',orderCode:'DT-X',planCode:'AP-X',productName:'تروکار ۱۰',targetCount:10,status:'released',bomRevisionId:'BR',bomRevisionNo:1};
 const yes=renderToStaticMarkup(React.createElement(ProductionOrdersView,{...base,orders:[{...order,canChangeBom:true}]}));
 const no=renderToStaticMarkup(React.createElement(ProductionOrdersView,{...base,orders:[{...order,canChangeBom:false}]}));
 assert.match(yes,/استثنای تغییر BOM/);assert.doesNotMatch(no,/استثنای تغییر BOM/);
});

test('Azizi sees one option searchable by either lot with total and free stock',async()=>{
 const {CleanroomRequestsView}=await components();
 const {filterSelectOptions}=await import('../app/lib/select-search.mjs');
 const cleanroomStock=[1400,3300].map((currentQty,i)=>({currentQty,availableQty:currentQty-(i?700:0),id:'stock-'+i,lotNumber:'LOT-'+i,itemName:'قطعه آزمون',unit:'عدد',warehouseId:'clean',catalogItemId:'catalog',catalogCode:'TEST-01'}));
 const html=renderToStaticMarkup(React.createElement(CleanroomRequestsView,{currentUser:{id:'usr-azizi',roleTitle:'کمک‌سرپرست تولید'},products:[],revisions:[],bomLines:[],orders:[],requests:[],history:[],cleanroomStock,onChanged:async()=>{}}));
 const options=[...html.matchAll(/<option value="(stock-[01])">([^<]+)<\/option>/g)].map(([,value,label])=>({value,label}));
 assert.equal(options.length,1);
 for(const q of ['قطعه','test-01','lot-0','LOT-۱'])assert.equal(filterSelectOptions(options,q).total,1);
 assert.match(options[0].label,/کل ۴٬۷۰۰ · آزاد ۴٬۰۰۰ عدد/);
});
