import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {workspaceBinding,workspaceState,workspaceSelectionAfterEffects,workspaceEffect} from './helpers/workspace-selection.mjs';
import {warehouseFormReview} from '../app/lib/warehouse-form.mjs';
const readWorkspace=name=>readFile(new URL(`../app/components/workspaces/${name}.tsx`,import.meta.url),'utf8');

test("UX-009 mutation warehouse contexts start empty and block missing selection", async () => {
  const page=await readWorkspace('WarehouseView');
  const draftWarehouseId=workspaceState('WarehouseView','draftWarehouseId');
  const firstReceipt={warehouseId:'fixture-wh',catalogItemId:'fixture-item'};
  assert.equal(draftWarehouseId,'');
  assert.equal(workspaceBinding('WarehouseView','selectedWarehouseId',{firstReceipt:null,draftWarehouseId}),'');
  assert.equal(workspaceBinding('WarehouseView','selectedWarehouseId',{firstReceipt,draftWarehouseId:'ordinary-draft-warehouse'}),firstReceipt.warehouseId);
  for(const name of ['warehouseIdForImport','accessWarehouseId'])assert.equal(workspaceState('WarehouseView',name),'');
  for(const setter of ['setSelectedWarehouseId','setWarehouseIdForImport','setAccessWarehouseId'])assert.doesNotMatch(page,new RegExp(`${setter}\\(activeWarehouses\\[0\\]\\.id\\)`));
  const issues=warehouseFormReview({warehouses:[{id:'fixture-wh',isActive:1}],sourceId:'',items:[],quantity:'1'});
  assert.ok(issues.some(issue=>issue.target==='source'),'missing warehouse is a blocking review issue');
  let requests=0,focused='';
  const submitBindings={firstReceipt:null,movementBusy:{current:false},movementIssues:issues,movementFormRef:{current:{}},focusReviewTarget:(_form,target)=>{focused=target;},fetch:()=>{requests++;}};
  const submit=workspaceBinding('WarehouseView','submitMovement',submitBindings);
  await submit({preventDefault(){}});
  assert.equal(requests,0);assert.equal(focused,'source');
  const submitUnavailable=workspaceBinding('WarehouseView','submitMovement',{
    ...submitBindings,firstReceipt,firstReceiptAvailable:false,movementIssues:[],
  });
  await submitUnavailable({preventDefault(){}});
  assert.equal(submitBindings.movementBusy.current,false);
  assert.equal(requests,0);
    const importErrors=[];
  const importInitial=workspaceBinding('WarehouseView','importInitial',{setMovementError:message=>importErrors.push(message),setMessage(){},invalidImportRows:[],warehouseIdForImport:'',normalizedImportRows:[{id:'fixture-item'}],fetch:()=>{requests++;}});
  await importInitial();assert.equal(requests,0);assert.ok(importErrors.some(message=>/انبار/.test(message)));
  assert.match(page,/disabled=\{saving \|\| movementIssues\.length>0\}/);
  assert.match(page,/disabled=\{[\s\S]{0,180}!warehouseIdForImport/);
});

test("UX-010 multi-product, multi-plan, and multi-order mutations do not invent first-record context", async () => {
  const [moduleForm,productionPlan,workOrdersView,bomView,formsView]=await Promise.all(['ModuleForm','ProductionPlan','ProductionOrdersView','BomView','FormsViewContent'].map(readWorkspace));
  const products=[{id:'fixture-product',name:'محصول آزمون'}];
  // Exercise a fresh, fully hydrated form with no restored draft. Restoration
  // itself is covered by the real component browser tests.
  const cleanModule={moduleDraft:{hydrating:false,hasDraft:false},autoRestoredContext:{current:null},pendingDraftFields:{current:null},productFlowOptions:null,productName:'',module:''};
  const cleanWorkflow={draftHydrating:false,workflowDraft:{hydrating:false,hasDraft:false}};
  assert.equal(workspaceState('ModuleForm','productName',{moduleProducts:products}),'');
  assert.equal(workspaceSelectionAfterEffects('ModuleForm','productName',{...cleanModule,moduleProducts:products}),'');
  assert.equal(workspaceSelectionAfterEffects('ModuleForm','module',{...cleanModule,moduleOptions:['مرحله آزمون']}),'');
  assert.equal(workspaceSelectionAfterEffects('ModuleForm','module',{...cleanModule,moduleOptions:['مرحله آزمون']},'مرحله آزمون'),'مرحله آزمون','an allowed explicit module survives refresh');
  let latestProduct=products[0].name;
  workspaceEffect('ModuleForm','setProductName', {...cleanModule,moduleProducts:products,productName:'old-invalid-product',setProductName:next=>{latestProduct=typeof next==='function'?next(latestProduct):next;}});
  assert.equal(latestProduct,products[0].name,'a queued invalid-context effect cannot overwrite a later explicit product choice');
  assert.doesNotMatch(moduleForm,/setProductName\(moduleProducts\[0\]\.name\)/);
  const plans=[{id:'fixture-plan',status:'active'}],productionOrders=[{id:'fixture-order',status:'released',planId:'fixture-plan'}];
  assert.equal(workspaceState('FormsViewContent','selectedPlanId',{plans}),'');
  assert.equal(workspaceState('FormsViewContent','selectedOrderId',{productionOrders,initialOrderId:''}),'');
  assert.equal(workspaceState('FormsViewContent','selectedOrderId',{productionOrders,initialOrderId:'fixture-order'}),'fixture-order','an explicit released-order deep link remains supported');
  assert.equal(workspaceBinding('FormsViewContent','selectedOrder',{productionOrders,selectedOrderId:''}),undefined);
  assert.equal(workspaceBinding('FormsViewContent','selectedPlan',{formType:'qc',selectedOrder:undefined,plans,selectedPlanId:''}),undefined);
  assert.equal(workspaceSelectionAfterEffects('FormsViewContent','selectedPlanId',{...cleanWorkflow,plans}),'');
  assert.equal(workspaceSelectionAfterEffects('FormsViewContent','selectedOrderId',{...cleanWorkflow,productionOrders,initialOrderId:''}),'');
  assert.match(formsView,/<option value="">[^<]*(?:برنامه|دستور)/);
  assert.match(formsView,/contextReady/);
  let requests=0,errors=[];
  const submit=workspaceBinding('FormsViewContent','submit',{saving:false,contextReady:false,setError:message=>errors.push(message),fetch:()=>{requests++;}});
  await submit({preventDefault(){}});assert.equal(requests,0);assert.ok(errors.some(message=>/برنامه|دستور|محصول/.test(message)));
  assert.doesNotMatch(productionPlan,/productId:\s*activeProducts\[0\]/);
  assert.equal(workspaceState('ProductionOrdersView','selectedPlanId',{activePlans:plans}),'');
  assert.equal(workspaceBinding('ProductionOrdersView','selectedPlan',{activePlans:plans,selectedPlanId:''}),undefined);
  assert.doesNotMatch(workOrdersView,/activePlans\[0\]/);
  const matching=workspaceBinding('ProductionOrdersView','matchingRevisions',{selectedProduct:{id:'fixture-product'},revisions:[{id:'fixture-empty',productId:'fixture-product',status:'active',revisionNo:2},{id:'fixture-approved',productId:'fixture-product',status:'available',revisionNo:1}],lines:[{bomRevisionId:'fixture-approved'}]});
  assert.deepEqual(matching.map(row=>row.id),['fixture-approved'],'empty BOM is excluded while explicitly approved available BOM remains selectable');
  let orderRequests=0;
  const createOrder=workspaceBinding('ProductionOrdersView','submit',{saving:false,loading:false,loadError:'',selectedPlan:undefined,setError(){},fetch:()=>{orderRequests++;}});
  await createOrder({preventDefault(){}});assert.equal(orderRequests,0);
  assert.equal(workspaceState('BomView','selectedProductId'),'');
  assert.equal(workspaceBinding('BomView','selectedProduct',{products,selectedProductId:''}),undefined);
  assert.doesNotMatch(bomView,/product\.code === "BPD-10"|products\[0\]|setSelectedProductId\(selectedProduct\.id\)/);
  // Dossier/report filters are read-only; their display defaults are not mutation context.
});
