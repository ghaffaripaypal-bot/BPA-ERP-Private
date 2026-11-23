import test from 'node:test';import assert from 'node:assert/strict';
import {warehouseCatalog,unreceivedWarehouseItems} from '../app/lib/warehouse-catalog.mjs';
const catalog=[{id:'C1',name:'قطعه اول',baseUnit:'عدد',onHandQty:999},{id:'C2',name:'قطعه دوم',baseUnit:'عدد',onHandQty:333},{id:'C3',name:'جدید',baseUnit:'عدد',onHandQty:0}];
const stock=[{warehouseId:'A',catalogItemId:'C1',itemName:'قطعه اول',unit:'عدد',currentQty:5},{warehouseId:'B',catalogItemId:'C1',itemName:'قطعه اول',unit:'عدد',currentQty:40},{warehouseId:'B',catalogItemId:'C2',itemName:'قطعه دوم',unit:'عدد',currentQty:9},{warehouseId:'A',catalogItemId:'C2',itemName:'قطعه دوم',unit:'عدد',currentQty:0}];
test('warehouse catalog includes own zero rows and never other warehouses quantities',()=>{const a=warehouseCatalog(catalog,stock,'A');assert.deepEqual(a.map(r=>[r.id,r.onHandQty]),[['C1',5],['C2',0]]);assert.deepEqual(warehouseCatalog(catalog,stock,'NONE'),[]);});
test('global master selection is explicit and does not change source catalog',()=>{assert.equal(warehouseCatalog(catalog,stock,'all').length,3);assert.equal(warehouseCatalog(catalog,stock,'A',{includeNew:true}).length,3);assert.equal(catalog[0].onHandQty,999);});
test('selected warehouse uses its own reservation balance, never the global reserved quantity',()=>{const rows=warehouseCatalog([{...catalog[0],reservedQty:90,availableQty:909,warehouseBalances:[{warehouseId:'A',reservedQty:2},{warehouseId:'B',reservedQty:88}]}],stock,'A');assert.equal(rows[0].reservedQty,2);assert.equal(rows[0].availableQty,3);});
test('catalog identity wins over same-name rows and unlinked legacy rows require unique name and matching unit',()=>{const own=[{warehouseId:'A',catalogItemId:'OTHER',itemName:'قطعه اول',unit:'عدد',currentQty:500},{warehouseId:'A',catalogItemId:'',itemName:'قطعه دوم',unit:'عدد',currentQty:3},{warehouseId:'A',catalogItemId:'',itemName:'جدید',unit:'رول',currentQty:6}];assert.deepEqual(warehouseCatalog(catalog,own,'A').map(r=>[r.id,r.onHandQty]),[['C2',3]]);assert.deepEqual(warehouseCatalog([...catalog,{id:'DUP',name:'قطعه دوم',baseUnit:'عدد'}],own,'A'),[]);});

test('an explicit warehouse assignment appears at zero and a first actual receipt replaces the display row',()=>{
 const material={id:'M',code:'EW061',name:'PPA2',baseUnit:'کیلوگرم',assignedWarehouseIds:['raw']};
 assert.deepEqual(warehouseCatalog([material],[],'raw').map(row=>row.availableQty),[0]);
 assert.deepEqual(warehouseCatalog([material],[],'other'),[]);
 const display=unreceivedWarehouseItems([material],[]);
 assert.deepEqual(display.map(row=>[row.id,row.warehouseId,row.currentQty,row.lotNumber]),[['','raw',0,'']]);
 const received={warehouseId:'raw',catalogItemId:'M',itemName:'PPA2',unit:'کیلوگرم',currentQty:2.5};
 assert.deepEqual(unreceivedWarehouseItems([material],[received]),[]);
 assert.equal(warehouseCatalog([material],[received],'raw')[0].availableQty,2.5);
 assert.deepEqual(unreceivedWarehouseItems([material],[{...received,catalogItemId:''}]),[]);
 assert.equal(unreceivedWarehouseItems([material],[{...received,warehouseId:'other'}]).length,1);
});
