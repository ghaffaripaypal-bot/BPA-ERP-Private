import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateInjectionMaterials} from '../app/lib/injection-material-estimate.mjs';
import {readInjectionMaterialEstimates} from '../app/lib/injection-material-estimate.mjs';
import {productionSupplyProjection,reservationStock} from '../app/lib/production-supply.mjs';
import {readInjectionEligibility} from '../app/lib/injection-mold-catalog.mjs';
import {setup} from './helpers/production-supply-db.mjs';

const source={partId:'P',materialId:'M',materialName:'ماده نمونه',gramsPerPiece:2,sourceId:'REC-1',date:'1405/08/01',unit:'کیلوگرم',hasAdditives:false};
test('observed single-material record estimates mass with exact units and shares free stock once',()=>{
 const rows=estimateInjectionMaterials({demands:[{orderId:'A',partId:'P',shortage:1000},{orderId:'B',partId:'P',shortage:1000}],evidence:[source],stocks:[{id:'a',materialId:'M',unit:'کیلوگرم',available:2},{id:'b',materialId:'M',unit:'گرم',available:1000}],used:new Map([['a',0.5]])});
 assert.equal(rows[0].requiredKg,2);assert.equal(rows[0].shortageKg,0);assert.equal(rows[1].requiredKg,2);assert.equal(rows[1].shortageKg,1.5);
 assert.equal(rows[0].sourceId,'REC-1');assert.equal(rows[0].date,'1405/08/01');
});
test('missing or conflicting weight/material/additives never become a zero shortage',()=>{
 for(const evidence of [[],[{...source,gramsPerPiece:0}],[source,{...source,materialId:'OTHER'}],[source,{...source,gramsPerPiece:3}],[{...source,hasAdditives:true}]]){
  const [r]=estimateInjectionMaterials({demands:[{orderId:'A',partId:'P',shortage:1000}],evidence,stocks:[]});assert.equal(r.status,'unknown');assert.equal(r.shortageKg,null);
 }
});
test('unknown competing part or stock unit makes material balance unknown',()=>{
 let rows=estimateInjectionMaterials({demands:[{orderId:'A',partId:'P',shortage:1000},{orderId:'B',partId:'Q',shortage:100}],evidence:[source],stocks:[{id:'a',materialId:'M',unit:'کیلوگرم',available:3}]});
 assert.equal(rows[0].requiredKg,2);assert.equal(rows[0].shortageKg,null);assert.equal(rows[1].status,'unknown');
 rows=estimateInjectionMaterials({demands:[{orderId:'A',partId:'P',shortage:1000}],evidence:[source],stocks:[{id:'a',materialId:'M',unit:'عدد',available:3}]});assert.equal(rows[0].shortageKg,null);
});

test('real database linkage uses output part, recorded mold, material and observed weight without changing stock',async()=>{
 const {sql,db}=setup({itemCode:'ET014'});try{
  sql.exec(`UPDATE inventory_items SET current_qty=0 WHERE id='S';
   INSERT INTO warehouses(id,code,name) VALUES('raw','WH-RAW','مواد');
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','MAT','ABS','کیلوگرم');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('MSTOCK','raw','MAT','ABS','کیلوگرم',0.2);
   INSERT INTO master_definitions(id,category,code,name) VALUES('MOLD','mold','TM01','آپرکپ');
   INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,mold_code,material_item_id,material_name,requested_kg,softener_weight_grams,delivered_color_grams,requested_by_user_id,requested_by_name) VALUES('REQ','REQ','1405/08/01','M','TM01','MSTOCK','ABS',1,0,0,'T','آزمون');
   INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,mold_code,material_name,injection_material_request_id,total_count,accepted_count,created_by_user_id,created_by_name) VALUES('REC','injection','','','','1405/08/01','آپرکپ','TM01','ABS','REQ',20,20,'T','آزمون');
   INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_by_user_id,created_by_name) VALUES('REC','clean','C','S',20,'T','آزمون');
   INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('REC','production','{"injection":{"colorName":"","consumption":{"version":1,"pieceWeightGrams":2}}}');`);
  const before=sql.prepare('SELECT total_changes() n').get().n,p=await productionSupplyProjection(db,{stockScope:'all-active'});
  const rows=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);
  assert.equal(rows.length,2);assert.equal(rows[0].requiredKg,.16);assert.equal(rows[0].shortageKg,0);assert.equal(rows[1].requiredKg,.1);assert.equal(rows[1].shortageKg,.06);
  assert.equal(rows[0].date,'1405/08/01');assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
  const owned={...p,orders:[{...p.orders[0],allocations:[{itemId:'MSTOCK',quantity:.1}],ownReservedByItemId:new Map([['MSTOCK',.1]])}]};
  const raw=async()=>[{id:'MSTOCK',catalog_item_id:'MAT',item_name:'ABS',unit:'کیلوگرم',current_qty:.2,available:.1}];
  const [withReservation]=await readInjectionMaterialEstimates(db,owned,await readInjectionEligibility(db),raw);
  assert.equal(withReservation.shortageKg,.06,'already reserved allocation must not be deducted twice');
  sql.exec("UPDATE workflow_records SET color_name='آبی' WHERE id='REC'");
  let [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.status,'unknown');
  sql.exec("UPDATE workflow_records SET color_name='' WHERE id='REC';UPDATE record_operation_details SET details_json=json_set(details_json,'$.injection.colorName','آبی') WHERE record_id='REC'");
  [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.status,'unknown');
  sql.exec("UPDATE record_operation_details SET details_json=json_remove(details_json,'$.injection.colorName') WHERE record_id='REC'");
  [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.status,'unknown');
  sql.exec("UPDATE record_operation_details SET details_json=json_set(details_json,'$.injection.colorName','') WHERE record_id='REC'");
  for(const [column,value] of [['color_percent',3],['color_code','RED'],['delivered_color_grams',4],['delivered_color_grams',null],['delivered_color_item_id','DYE'],['delivered_color_name','قرمز'],['delivered_color_lot','LOT-DYE']]){
   sql.prepare(`UPDATE injection_material_requests SET ${column}=? WHERE id='REQ'`).run(value);
   const [changed]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);
   assert.equal(changed.status,'unknown',column);assert.equal(changed.shortageKg,null,column);
   sql.prepare(`UPDATE injection_material_requests SET ${column}=? WHERE id='REQ'`).run(['color_percent','delivered_color_grams'].includes(column)?0:'');
  }
 }finally{sql.close();}
});
