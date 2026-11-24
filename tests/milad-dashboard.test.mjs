import assert from 'node:assert/strict';
import test from 'node:test';
import {dashboardRange, injectionDashboard, finishedStock, unreceivedPurchases, monthlyDashboard} from '../app/lib/milad-dashboard.mjs';

test('daily, Saturday-start weekly and month dates use the selected Jalali date',()=>{
  assert.deepEqual(dashboardRange('day','1405/09/03'),{from:'1405/09/03',to:'1405/09/03'});
  assert.deepEqual(dashboardRange('week','1405/09/03'),{from:'1405/08/30',to:'1405/09/06'});
  assert.deepEqual(dashboardRange('month','1405/09/03'),{from:'1405/09/01',to:'1405/09/30'});
  assert.equal(dashboardRange('custom','1405/09/03','1405/09/02'),null);
});

test('injection uses work date and machine and preserves unknown counts',()=>{
  const row={formType:'injection',result:'ok',workDate:'1405/09/03',machineCode:'120-1',totalCount:10,acceptedCount:8,scrapCount:2};
  const records=[row,{...row,machineCode:'120-2',totalCount:null},{...row,result:'cancelled'},{...row,workDate:'1405/09/02'},{...row,formType:'production'}];
  const scope={from:'1405/09/03',to:'1405/09/03'};
  const result=injectionDashboard(records,scope,'120-1');
  assert.deepEqual(result.machines.map(row=>row.id),['120-1','120-2']);
  assert.deepEqual([result.total,result.accepted,result.scrap],[10,8,2]);
  assert.equal(injectionDashboard(records,scope,'').total,null);
});


test('configured devices stay selectable with zero production, and exact code and legacy name use the same part totals',()=>{
  const machineRows=[{code:'M-60',name:'۶۰ تن'},{code:'M-120-1',name:'120-1'},{code:'M-120-2',name:'120-2'}];
  const base={formType:'injection',result:'ok',workDate:'1405/09/03',totalCount:10,acceptedCount:8,scrapCount:2};
  const records=[
    {...base,machineCode:'120-1',productName:'قطعهٔ الف'},
    {...base,machineCode:'M-120-1',productName:'قطعهٔ الف'},
    {...base,machineCode:'M-120-1',productName:'قطعهٔ ب'},
    {...base,machineCode:'archived-machine',productName:'قطعهٔ تاریخی'},
    {...base,machineCode:'M-60',productName:'قطعهٔ خارج از بازه',workDate:'1405/09/04'},
    {...base,machineCode:'M-60',productName:'قطعهٔ ابطال‌شده',result:'cancelled'},
  ];
  const range={from:'1405/09/03',to:'1405/09/03'};
  const result=injectionDashboard(records,range,'M-120-1',machineRows);
  assert.deepEqual(result.machines.map(row=>row.id),['M-60','M-120-1','M-120-2','archived-machine']);
  assert.equal(result.machineAlias,'120-1');
  assert.deepEqual([result.total,result.accepted,result.scrap],[30,24,6]);
  assert.deepEqual(result.parts.map(row=>[row.name,row.total]),[['قطعهٔ الف',20],['قطعهٔ ب',10]]);
  const zero=injectionDashboard(records,range,'M-60',machineRows);
  assert.deepEqual([zero.total,zero.accepted,zero.scrap,zero.parts.length],[0,0,0,0]);
  assert.equal(injectionDashboard(records,range,'archived-machine',machineRows).parts[0].name,'قطعهٔ تاریخی');
});

test('ambiguous historical machine names stay distinct from configured device codes',()=>{
  const raw={formType:'injection',result:'ok',workDate:'1405/09/03',machineCode:'هم‌نام',productName:'قطعهٔ نمونه',totalCount:8,acceptedCount:8,scrapCount:0};
  const scope={from:'1405/09/03',to:'1405/09/03'};
  const definitions=[{name:'هم‌نام',code:'M-1'},{name:'هم‌نام',code:'M-2'}];
  assert.equal(injectionDashboard([raw],scope,'M-1',definitions).total,0);
  const saved=injectionDashboard([raw],scope,'هم‌نام',definitions);
  assert.equal(saved.total,8);
  assert.equal(saved.machineAlias,'');
});

test('stock uses only active finished warehouse balances and separates catalog identity and units',()=>{
  const warehouses=[{id:'finished',name:'Finished',warehouseType:'finished',isActive:1},{id:'raw',warehouseType:'raw',isActive:1},{id:'old',warehouseType:'finished',isActive:0}];
  const row={id:'lot1',warehouseId:'finished',catalogItemId:'a',itemName:'Part A',unit:'عدد',currentQty:3};
  const result=finishedStock(warehouses,[row,{...row,id:'lot2',currentQty:5},{...row,id:'kg',unit:'kg',currentQty:1},{...row,id:'raw',warehouseId:'raw'},{...row,id:'old',warehouseId:'old'}]);
  assert.deepEqual(result.rows.map(r=>[r.unit,r.quantity]).sort(),[['kg','1'],['عدد','8']]);
  assert.deepEqual(result.warehouseIds,['finished']);
});

test('purchase previews preserve partial receipt quantities and leave legacy unknown amounts explicit',()=>{
  const mustReceive={id:'1',requestNo:'PR1',subject:'Resin',status:'partially_received',items:'[{"lineId":"a","itemName":"Resin","unit":"kg","quantity":10},{"lineId":"b","itemName":"Bag","unit":"عدد","quantity":8}]',receiptState:{lines:[{lineId:'a',remainingQuantityText:'2.25'},{lineId:'b',remainingQuantityText:'0'}]}};
  const rows=unreceivedPurchases([mustReceive,{...mustReceive,id:'2',status:'received'},{...mustReceive,id:'3',status:'purchased',items:'[]',receiptState:{lines:[]}}]);
  assert.deepEqual(rows.map(r=>[r.id,r.lines.map(l=>l.remaining)]),[['1',['2.25']],['3',[]]]);
});

test('monthly comparisons group stable product IDs and use only the month portion',()=>{
  const row={id:'1',productId:'a',productName:'A',target:10,produced:9,producedInPeriod:5};
  const rows=monthlyDashboard([row,{...row,id:'2',target:7,producedInPeriod:3},{...row,id:'3',productId:null,productName:'A',producedInPeriod:null}]);
  assert.deepEqual(rows.map(r=>[r.target,r.produced,r.remaining]),[[17,8,9],[10,null,null]]);
});
