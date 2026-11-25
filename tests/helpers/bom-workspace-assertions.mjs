import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {safeBomAmount} from '../../app/lib/bom-amount.mjs';
import {normalizeSelectSearch} from '../../app/lib/select-search.mjs';
import {createDraftStore} from '../../app/lib/form-draft-store.mjs';
import {markFormCommitted} from '../../app/lib/form-draft-events.mjs';
import {workspaceBinding,workspaceFunction,workspaceEffect,workspaceElements,workspaceState} from './workspace-selection.mjs';

export function assertBomRowActionLabels() {
  const row={id:'fixture-row',itemCode:'FIXTURE',itemName:'قلم آزمون',section:'گروه آزمون'};
  for(const [action,handler] of [['ویرایش','editLine'],['حذف','deleteLine']]) {
    let selected;
    const [button]=workspaceElements('BomView','button',`aria-label={\`${action} \${row.itemCode`,{React,row,[handler]:value=>{selected=value;}});
    assert.equal(button.props['aria-label'],`${action} FIXTURE — قلم آزمون — گروه آزمون`);
    assert.match(renderToStaticMarkup(button),/aria-label=/);
    button.props.onClick();assert.equal(selected,row,'the labeled action targets this exact row');
    const [emptyCode]=workspaceElements('BomView','button',`aria-label={\`${action} \${row.itemCode`,{React,row:{...row,itemCode:'',section:''},[handler]:()=>{}});
    assert.equal(emptyCode.props['aria-label'],`${action} بدون کد — قلم آزمون — بدون گروه`);
  }
}

export async function assertBomNewLineWorkflow() {
  const catalogItems=[
    {id:'fixture-active',code:'SEARCH-1',name:'واشر آزمون',category:'گروه قطعات',isActive:1,baseUnit:'عدد'},
    {id:'fixture-other',code:'SEARCH-2',name:'ماده آزمون',category:'مواد',isActive:1,baseUnit:'گرم'},
    {id:'fixture-inactive',code:'SEARCH-OLD',name:'واشر قدیمی',category:'گروه قطعات',isActive:0,baseUnit:'عدد'},
  ];
  for(const query of ['SEARCH-1','واشر','گروه قطعات']) {
    const matches=workspaceBinding('BomView','visibleNewLineCatalogItems',{catalogItems,normalizeSelectSearch,newLineCatalogPickerQuery:query});
    assert.deepEqual(matches.map(item=>item.id),['fixture-active']);
  }
  assert.equal(workspaceBinding('BomView','visibleNewLineCatalogItems',{catalogItems,normalizeSelectSearch,newLineCatalogPickerQuery:'missing'}).length,0);
  let query='';
  const [search]=workspaceElements('BomView','input','جست‌وجوی کالای مرکزی برای ردیف جدید BOM',{React,addingLine:false,newLineCatalogPickerQuery:'',setNewLineCatalogPickerQuery:value=>{query=value;}});
  assert.equal(search.props.type,'search');search.props.onChange({target:{value:'SEARCH-1'}});assert.equal(query,'SEARCH-1');
  const [busySearch]=workspaceElements('BomView','input','جست‌وجوی کالای مرکزی برای ردیف جدید BOM',{React,addingLine:true,newLineCatalogPickerQuery:'',setNewLineCatalogPickerQuery(){}});
  assert.equal(busySearch.props.disabled,true);

  const bomQuantityIssue=workspaceFunction('BomView','bomQuantityIssue',{safeBomAmount});
  for(const quantity of ['1','1.25','1/14','1/700','0.5/2','۱/۱۴'])assert.equal(bomQuantityIssue(quantity,'عدد'),'');
  assert.equal(bomQuantityIssue('1 گرم','گرم'),'','the current approved unit-aware grammar remains available');
  for(const quantity of ['','0','-1','text','1/0','0/14','1//14','1/abc'])assert.notEqual(bomQuantityIssue(quantity,'عدد'),'');
  assert.notEqual(bomQuantityIssue('1 گرم','عدد'),'','conflicting units remain rejected');

  const reset={};
  workspaceEffect('BomView','setNewLineCatalogPickerOpen(false)',{
    setNewLineCatalogPickerOpen:value=>{reset.open=value;},setNewLineCatalogPickerQuery:value=>{reset.query=value;},
  });
  assert.deepEqual(reset,{open:false,query:''});
  const stored=new Map(),storage={getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)};
  const scope=id=>workspaceBinding('BomView','addLineDraftId',{activeRevision:{id}});
  const firstRevision=createDraftStore('fixture-user',scope('first'),storage);
  firstRevision.set('catalogItemId','fixture-active');firstRevision.set('quantity','1/14');firstRevision.set('unit','عدد');
  const secondRevision=createDraftStore('fixture-user',scope('second'),storage);
  for(const [field,state]of [['catalogItemId','newLineCatalogItemId'],['quantity','addLineQuantity'],['unit','addLineUnit']]){
    assert.equal(secondRevision.get(field)??workspaceState('BomView',state),'','another revision cannot inherit these entered values');
  }
  assert.equal(createDraftStore('fixture-user',scope('first'),storage).get('catalogItemId'),'fixture-active','returning to the original revision restores its own unfinished draft');

  const formValues={quantity:'1/14',catalogItemId:'fixture-active',section:'گروه آزمون',itemName:'',itemCode:'',unit:'',notes:'توضیح قلم آزمون'};
  const selectedNewLineCatalogItem=workspaceBinding('BomView','selectedNewLineCatalogItem',{catalogItems,newLineCatalogItemId:formValues.catalogItemId});
  assert.equal(selectedNewLineCatalogItem.id,'fixture-active');
  const writes=[],busy=[],cleared={},addingLineRef={current:false};
  let releaseMutation;
  const handler=workspaceBinding('BomView','addLine',{
    activeRevision:{id:'fixture-revision'},canEditRevision:true,addingLineRef,bomQuantityIssue,markFormCommitted,
    selectedNewLineCatalogItem,FormData:class{get(key){return formValues[key];}},
    mutate:payload=>{writes.push(payload);return new Promise(resolve=>{releaseMutation=resolve;});},
    setAddingLine:value=>busy.push(value),setNotice(){},setNewLineCatalogItemId:value=>{cleared.item=value;},
    setAddLineUnit:value=>{cleared.unit=value;},setAddLineQuantity:value=>{cleared.quantity=value;},
    setNewLineCatalogPickerOpen:value=>{cleared.open=value;},setNewLineCatalogPickerQuery:value=>{cleared.query=value;},
  });
  let commits=0;
  const form={reset(){cleared.formReset=true;},dispatchEvent(event){assert.equal(event.type,'bpa:form-committed');commits++;return true;}},event={preventDefault(){},currentTarget:form};
  const first=handler(event);assert.equal(addingLineRef.current,true);assert.deepEqual(busy,[true]);
  assert.equal(commits,0,'a pending mutation must keep its draft');
  await handler(event);assert.equal(writes.length,1,'a second submit while saving cannot duplicate the row');
  assert.deepEqual(writes[0],{action:'add-line',bomRevisionId:'fixture-revision',section:'گروه آزمون',itemName:'',itemCode:'',catalogItemId:'fixture-active',quantity:'1/14',unit:'',notes:'توضیح قلم آزمون'});
  releaseMutation();await first;assert.equal(addingLineRef.current,false);assert.deepEqual(busy,[true,false]);
  assert.equal(commits,1,'only the successful mutation commits the submitted draft');
  assert.deepEqual(cleared,{formReset:true,item:'',unit:'',quantity:'',open:false,query:''});
  formValues.quantity='1/0';await handler(event);assert.equal(writes.length,1,'invalid quantity never reaches mutation');
}
