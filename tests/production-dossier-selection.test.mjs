import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {workspaceBinding,workspaceState,workspaceEffect,workspaceElements} from './helpers/workspace-selection.mjs';

const file='ProductionDossierView';
const first={id:'fixture-order-a',orderCode:'ORDER-A',status:'released',productName:'محصول آزمون اول',workDate:'1405/08/13'};
const second={id:'fixture-order-b',orderCode:'ORDER-B',status:'released',productName:'محصول آزمون دوم',workDate:'1405/08/14'};
const visibleOrders=[first,second];

function afterSelectionEffect(selectedOrderId,orders) {
  let value=selectedOrderId;
  workspaceEffect(file,'setSelectedOrderId',{
    selectedOrderId,visibleOrders:orders,
    setSelectedOrderId:next=>{value=typeof next==='function'?next(value):next;},
  });
  return value;
}

test('dossier starts without an implicit first-order selection and stays blank after refresh',()=>{
  assert.equal(workspaceState(file,'selectedOrderId',{activeOrders:visibleOrders}),'');
  assert.equal(afterSelectionEffect('',visibleOrders),'');
});

test('dossier resolves only the explicitly selected order, independently of search results',()=>{
  for(const selectedOrderId of ['', 'removed-order']) {
    assert.equal(workspaceBinding(file,'order',{visibleOrders,filteredOrders:[second],selectedOrderId}),undefined);
  }
  assert.equal(workspaceBinding(file,'order',{visibleOrders,filteredOrders:[],selectedOrderId:second.id}),second);
});

test('dossier retains a valid explicit choice through reordered refreshed data',()=>{
  assert.equal(afterSelectionEffect(second.id,[{...second},{...first}]),second.id);
});

test('dossier clears a removed or archived choice without choosing the remaining first order',()=>{
  assert.equal(afterSelectionEffect(second.id,[first]),'');
  assert.equal(afterSelectionEffect(second.id,[]),'');
  const archived={...second,status:'closed'};
  const active=workspaceBinding(file,'activeOrders',{orders:[first,archived]});
  assert.equal(afterSelectionEffect(second.id,active),'');
  assert.equal(afterSelectionEffect(first.id,[archived]),'');
});

test('dossier native selector offers blank plus real choices and binds explicit selection',()=>{
  let selectedOrderId='';
  const [selector]=workspaceElements(file,'select','selectedOrderId',{
    React,selectedOrderId,visibleOrders,displayDigits:value=>value,
    setSelectedOrderId:value=>{selectedOrderId=value;},
  });
  const options=React.Children.toArray(selector.props.children);
  assert.deepEqual(options.map(option=>option.props.value),['',first.id,second.id]);
  assert.match(options[0].props.children,/انتخاب دستور تولید/);
  selector.props.onChange({target:{value:second.id}});
  assert.equal(selectedOrderId,second.id);
});

test('dossier existing order button remains selectable from the blank shared choice list',()=>{
  let selectedOrderId='';
  const [button]=workspaceElements(file,'button','setSelectedOrderId',{
    React,item:second,selectedOrderId,
    setSelectedOrderId:value=>{selectedOrderId=value;},
    displayDigits:value=>value,
  });
  button.props.onClick();
  assert.equal(selectedOrderId,second.id);
});
