import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateInjectionMaterials,injectionColorConsistency,injectionColorDeliveryStatus} from '../app/lib/injection-material-estimate.mjs';
import {readInjectionMaterialEstimates} from '../app/lib/injection-material-estimate.mjs';
import {productionSupplyProjection,reservationStock} from '../app/lib/production-supply.mjs';
import {readInjectionEligibility} from '../app/lib/injection-mold-catalog.mjs';
import {findInjectionWorkbookReference} from '../app/lib/injection-mold-workbook-reference.mjs';
import {setup} from './helpers/production-supply-db.mjs';
import {previewWeightStandards,applyWeightStandards} from '../app/lib/injection-weight-standards.mjs';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const source={partId:'P',materialId:'M',materialName:'ماده نمونه',gramsPerPiece:2,sourceId:'REC-1',date:'1405/08/01',unit:'کیلوگرم',hasAdditives:false};
test('requested color ratio uses the request formula and floating tolerance, never invents absent fields',()=>{
 for(const [base,color,percent,expected] of [[1,.03,3,'consistent'],[1,0,0,'consistent'],[25,.75,3,'consistent'],[1,.03,3+1e-10,'consistent'],[1,.03,3.0001,'contradiction'],[1,0,3,'contradiction'],[1,.03,0,'contradiction'],[1,null,3,'unknown'],[null,.03,3,'unknown'],[0,0,0,'unknown'],[1,-.03,3,'unknown'],[1,.03,null,'unknown']])assert.equal(injectionColorConsistency({requestedKg:base,colorWeightKg:color,colorPercent:percent}),expected,JSON.stringify([base,color,percent]));
});
test('delivery evidence separates zero, partial positive, missing, contradictory identity and units',()=>{
 const valid={grams:25,colorId:'COLOR',materialId:'MAT',colorName:'آبی',storedName:'آبی',storedUnit:'گرم',stockFound:true,lot:''};
 for(const [changes,expected] of [[{},'recorded'],[{grams:0,colorId:'',colorName:'',stockFound:false},'none'],[{grams:null},'unknown'],[{grams:2,colorId:''},'unknown'],[{grams:2,colorName:''},'unknown'],[{grams:0},'contradiction'],[{colorId:'MAT'},'contradiction'],[{stockFound:false},'unknown'],[{storedName:'قرمز'},'unknown'],[{storedUnit:'عدد'},'unknown'],[{storedUnit:'کیلوگرم'},'recorded'],[{grams:1},'recorded']])assert.equal(injectionColorDeliveryStatus({...valid,...changes}),expected,JSON.stringify(changes));
});
async function loadMaterialNeedsForRole(db){
 globalThis.__estimateReadonlyDb=db;
 const url=new URL('../app/api/material-needs/route.ts',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
 let text=readFileSync(url,'utf8').replace("'../../../db/purchase-access'",JSON.stringify(data('export const purchaseReadScope=async()=>({sql:"0",args:[]})'))).replace('"../../../db/runtime-schema"',JSON.stringify(data('export const getRuntimeD1=()=>globalThis.__estimateReadonlyDb'))).replace('"../../../db/auth"',JSON.stringify(data("export const requireSessionUser=async()=>({id:'restricted',roleTitle:'کاربر',permissions:[{viewId:'material-needs',canView:1}]});export const requireRolePermission=async()=>{};export const hasRolePermission=async()=>false;export const isProductionManager=()=>false;export const isProductionPlanner=()=>false;")));
 text=text.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,url).href));
 return import(data(ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
test('an unlinked same-name stock makes both orders unknown even when weight comes only from an approved reference',async()=>{
 const {sql,db}=setup({itemCode:'ET014'});try{
  sql.exec(`UPDATE inventory_items SET current_qty=0 WHERE id='S';
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','MAT','ABS','کیلوگرم');
   INSERT INTO master_definitions(id,category,code,name) VALUES('MOLD','mold','TM01','آپرکپ');
   INSERT INTO injection_weight_batches(id,manifest_hash,source_sha256,source_name,actor_id,actor_name) VALUES('B','m','h','test','u','test');
   INSERT INTO injection_weight_standards(id,part_id,material_id,mold_code,grams_per_piece,effective_date,revision,batch_id,reason) VALUES('W','C','MAT','TM01',2,'1405/08/01',1,'B','test');`);
  const projection=await productionSupplyProjection(db,{stockScope:'all-active'}),eligibility=await readInjectionEligibility(db);
  const linked=async()=>[{id:'linked',catalog_item_id:'MAT',item_name:'ABS',unit:'کیلوگرم',current_qty:.2,available:.2}];
  let rows=await readInjectionMaterialEstimates(db,projection,eligibility,linked);
  assert.deepEqual(rows.map(r=>r.shortageKg),[0,.06]);
  const mixed=async()=>[...await linked(),{id:'orphan',catalog_item_id:'',item_name:'ABS',unit:'کیلوگرم',current_qty:.1,available:.1}];
  rows=await readInjectionMaterialEstimates(db,projection,eligibility,mixed);
  assert.deepEqual(rows.map(r=>r.shortageKg),[null,null]);
  for(const extra of [
   {id:'other',catalog_item_id:'OTHER',item_name:'ABS',unit:'کیلوگرم',current_qty:.1,available:.1},
   {id:'bad-name',catalog_item_id:'MAT',item_name:'ماده متفاوت',unit:'کیلوگرم',current_qty:.1,available:.1},
   {id:'lot1',catalog_item_id:'MAT',item_name:'ABS',unit:'کیلوگرم',current_qty:.1,available:.1,warehouse_id:'raw',lot_number:'LOT-1'},
  ]){
   const extraRows=extra.id==='lot1'?[extra,{...extra,id:'lot2'}]:[extra];
   rows=await readInjectionMaterialEstimates(db,projection,eligibility,async()=>[...await linked(),...extraRows]);
   assert.deepEqual(rows.map(r=>r.shortageKg),[null,null],extra.id);
  }
  sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('ORPHAN','missing-warehouse','MAT','ABS','کیلوگرم',1)");
  rows=await readInjectionMaterialEstimates(db,projection,eligibility,linked);assert.deepEqual(rows.map(r=>r.shortageKg),[null,null]);
 }finally{sql.close();}
});
test('actual material-needs GET refuses mixed snapshot when a reference is applied during the read',async()=>{
 const {sql,db}=setup({itemCode:'ET014'});try{
  sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('OWNER-T','test-owner','مالک','ممیز جامع سامانه',1);
   INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SESSION-T','OWNER-T','2999-01-01');
   INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_edit) VALUES('R-A','ممیز جامع سامانه','admin',1,1),('R-O','ممیز جامع سامانه','admin:system-owner',1,0),('R-M','ممیز جامع سامانه','master-definitions',1,1);
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','MAT','ABS','کیلوگرم');INSERT INTO master_definitions(id,category,code,name) VALUES('MOLD','mold','TM01','آپرکپ');`);
  const actor={id:'OWNER-T',sessionId:'SESSION-T',roleTitle:'ممیز جامع سامانه',permissions:[{viewId:'admin',canView:1},{viewId:'admin:system-owner',canView:1},{viewId:'master-definitions',canView:1,canEdit:1}]};
  const input={operationId:'OP-RACE',sourceName:'x.xlsx',sourceSha256:'a'.repeat(64),effectiveDate:'1405/08/01',reason:'ثبت وزن آزمایشی',rows:[{partCode:'ET014',moldCode:'TM01',materialName:'ABS',gramsPerPiece:2,sourceSheet:'sheet',sourceRow:7}]};
  const preview=await previewWeightStandards(db,input,actor);let injected=false;
  const wrapped={...db,prepare(query){const statement=db.prepare(query);if(query.includes('FROM injection_weight_standards s JOIN inventory_catalog')){const original=statement.all.bind(statement);statement.all=async()=>{if(!injected){injected=true;await applyWeightStandards(db,{...input,previewHash:preview.previewHash},actor);}return original();};}return statement;}};
  const route=await loadMaterialNeedsForRole(wrapped),response=await route.GET(new Request('http://localhost/api/material-needs'));
  assert.equal(injected,true);assert.equal(response.status,409,await response.clone().text());assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,1);
 }finally{sql.close();}
});
test('observed single-material record estimates mass with exact units and shares free stock once',()=>{
 const rows=estimateInjectionMaterials({demands:[{orderId:'A',partId:'P',shortage:1000},{orderId:'B',partId:'P',shortage:1000}],evidence:[source],stocks:[{id:'a',materialId:'M',unit:'کیلوگرم',available:2},{id:'b',materialId:'M',unit:'گرم',available:1000}],used:new Map([['a',0.5]])});
 assert.equal(rows[0].requiredKg,2);assert.equal(rows[0].shortageKg,0);assert.equal(rows[1].requiredKg,2);assert.equal(rows[1].shortageKg,1.5);
 assert.equal(rows[0].date,'1405/08/01');assert.equal('sourceId' in rows[0],false);
});
test('missing or conflicting weight/material never become a zero shortage',()=>{
 for(const evidence of [[],[{...source,gramsPerPiece:0}],[{...source,unit:'عدد'}],[{...source,baseIdentityValid:false}],[source,{...source,materialId:'OTHER'}],[source,{...source,gramsPerPiece:3}]]){
  const [r]=estimateInjectionMaterials({demands:[{orderId:'A',partId:'P',shortage:1000}],evidence,stocks:[]});assert.equal(r.status,'unknown');assert.equal(r.shortageKg,null);
 }
});
test('color and softener never change total-weight base estimate and remain separately observed',()=>{
 for(const additives of [{color:{status:'none'},softener:{status:'none'}},{color:{status:'recorded',name:'آبی',deliveredGrams:6},softener:{status:'recorded',grams:2}},{color:{status:'unknown'},softener:{status:'unknown'}}]){
  const [r]=estimateInjectionMaterials({demands:[{orderId:'A',partId:'P',shortage:1000}],evidence:[{...source,hasAdditives:true,additives}],stocks:[]});assert.equal(r.status,'estimate');assert.equal(r.requiredKg,2);assert.deepEqual(r.additives,additives);
 }
});
test('different additive observations remain visibly warned without exposing source identifiers or stock details',()=>{
 const first={...source,sourceId:'SECRET-RECORD-ONE',additives:{color:{status:'recorded',producedName:'آبی',requestedName:'آبی',deliveredName:'آبی',deliveredGrams:750,requestedKg:.75},softener:{status:'unknown',grams:null}}};
 const second={...source,sourceId:'SECRET-RECORD-TWO',date:'1405/08/02',additives:{color:{status:'unknown',producedName:'آبی',requestedName:'آبی',deliveredName:'بنفش',deliveredGrams:.75,requestedKg:.75},softener:{status:'unknown',grams:null}}};
 const [r]=estimateInjectionMaterials({demands:[{orderId:'A',partId:'P',shortage:1000}],evidence:[first,second],stocks:[]});
 assert.equal(r.status,'estimate');assert.equal(r.requiredKg,2);assert.match(r.additiveWarning,/متفاوت/);assert.deepEqual(r.additiveObservations.map(o=>o.color.deliveredGrams),[750,.75]);assert.doesNotMatch(JSON.stringify(r),/SECRET-RECORD|sourceId/);
});
test('additive observations display conflicting source names and recorded amounts as historical only',async()=>{
 const path=new URL('../app/components/InjectionEstimateAdditives.tsx',import.meta.url),source=readFileSync(path,'utf8').replace("'../lib/stock-quantity.mjs'",JSON.stringify(new URL('../app/lib/stock-quantity.mjs',import.meta.url).href));
 const runtime=pathToFileURL(createRequire(import.meta.url).resolve('react/jsx-runtime')).href;
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace('"react/jsx-runtime"',JSON.stringify(runtime));
 const {InjectionEstimateAdditives}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
 const html=renderToStaticMarkup(React.createElement(InjectionEstimateAdditives,{estimate:{additiveObservations:[{date:'1405/08/01',color:{status:'unknown',requestStatus:'recorded',deliveryStatus:'contradiction',ratioStatus:'contradiction',producedName:'آبی',requestedName:'قرمز',deliveredName:'سبز',materialRequestedKg:1,percent:2.000000001,requestedKg:.1,deliveredGrams:5},softener:{status:'unknown',grams:null}}]}}));
 for(const value of ['دارای تناقض','سازگار نیستند','وضعیت درخواست رنگ','وضعیت تحویل رنگ','متناقض؛ بررسی','آبی','قرمز','سبز','1405','نامشخص','۲.۰۰۰۰۰۰۰۰۱'])assert.ok(html.includes(value),value);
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
  let [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.status,'estimate');assert.equal(actualColor.requiredKg,.16);assert.equal(actualColor.additives.color.status,'unknown');
  sql.exec("UPDATE workflow_records SET color_name='' WHERE id='REC';UPDATE record_operation_details SET details_json=json_set(details_json,'$.injection.colorName','آبی') WHERE record_id='REC'");
  [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.status,'estimate');
  sql.exec("UPDATE record_operation_details SET details_json=json_remove(details_json,'$.injection.colorName') WHERE record_id='REC'");
  [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.status,'estimate');assert.equal(actualColor.additives.color.status,'unknown');
  sql.exec("UPDATE record_operation_details SET details_json=json_set(details_json,'$.injection.colorName','') WHERE record_id='REC'");
  for(const [column,value] of [['color_percent',3],['color_code','RED'],['delivered_color_grams',4],['delivered_color_grams',null],['delivered_color_item_id','DYE'],['delivered_color_name','قرمز'],['delivered_color_lot','LOT-DYE']]){
   sql.prepare(`UPDATE injection_material_requests SET ${column}=? WHERE id='REQ'`).run(value);
   const [changed]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);
   assert.equal(changed.status,'estimate',column);assert.equal(changed.requiredKg,.16,column);assert.ok(changed.additives.color.status,column);
   sql.prepare(`UPDATE injection_material_requests SET ${column}=? WHERE id='REQ'`).run(['color_percent','delivered_color_grams'].includes(column)?0:'');
  }
  sql.exec("UPDATE injection_material_requests SET color_name='آبی',color_percent=3,color_weight_kg=0,delivered_color_grams=4,softener_weight_grams=2 WHERE id='REQ';UPDATE workflow_records SET color_name='آبی' WHERE id='REC';UPDATE record_operation_details SET details_json=json_set(details_json,'$.injection.colorName','آبی') WHERE record_id='REC'");
  [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.status,'estimate');assert.equal(actualColor.requiredKg,.16);assert.equal(actualColor.additives.color.status,'unknown');assert.equal(actualColor.additives.color.ratioStatus,'contradiction');assert.equal(actualColor.additives.color.requestedKg,0);assert.equal(actualColor.additives.color.percent,3);
  sql.exec("UPDATE injection_material_requests SET color_weight_kg=.03 WHERE id='REQ'");
  [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.requiredKg,.16);assert.equal(actualColor.additives.color.status,'unknown');assert.equal(actualColor.additives.color.requestStatus,'recorded');assert.equal(actualColor.additives.color.deliveryStatus,'unknown');assert.equal(actualColor.additives.color.deliveredGrams,4);assert.equal(actualColor.additives.softener.grams,2);
  sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('COLORCAT','COLOR','آبی','گرم'); INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('COLORSTOCK','raw','COLORCAT','آبی','گرم',10); UPDATE injection_material_requests SET delivered_color_item_id='COLORSTOCK',delivered_color_name='آبی' WHERE id='REQ'");
  [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.additives.color.status,'recorded');assert.equal(actualColor.additives.color.deliveryStatus,'recorded');assert.equal(actualColor.requiredKg,.16);
  sql.exec("UPDATE injection_material_requests SET delivered_color_grams=0 WHERE id='REQ'");[actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.additives.color.deliveryStatus,'contradiction');assert.equal(actualColor.additives.color.deliveredGrams,0);assert.equal(actualColor.requiredKg,.16);
  sql.exec("UPDATE injection_material_requests SET delivered_color_grams=4 WHERE id='REQ'; UPDATE inventory_items SET unit='عدد' WHERE id='COLORSTOCK'");[actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.additives.color.deliveryStatus,'unknown');assert.equal(actualColor.requiredKg,.16);
  sql.exec("UPDATE inventory_items SET unit='گرم' WHERE id='COLORSTOCK'; UPDATE injection_material_requests SET delivered_color_name='نام متفاوت' WHERE id='REQ'");[actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.equal(actualColor.additives.color.deliveryStatus,'unknown');assert.equal(actualColor.additives.color.deliveredName,'نام متفاوت');assert.equal(actualColor.requiredKg,.16);
  sql.exec("UPDATE injection_material_requests SET delivered_color_name='آبی' WHERE id='REQ'");
  sql.exec("UPDATE injection_material_requests SET delivered_color_item_id='SECRET-STOCK-ID',delivered_color_lot='SECRET-LOT' WHERE id='REQ'");[actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);assert.doesNotMatch(JSON.stringify(actualColor),/SECRET-STOCK-ID|SECRET-LOT|REC|sourceId/);
  const route=await loadMaterialNeedsForRole(db),readBefore=sql.prepare('SELECT total_changes() n').get().n,response=await route.GET(new Request('http://localhost/api/material-needs'));assert.equal(response.status,200,await response.clone().text());const body=await response.json();assert.ok(body.injectionMaterialEstimates.length);assert.doesNotMatch(JSON.stringify(body),/SECRET-STOCK-ID|SECRET-LOT|sourceId|"lotNumber"|"warehouseId"/);assert.equal(sql.prepare('SELECT total_changes() n').get().n,readBefore);
  const exact=findInjectionWorkbookReference('ET014','TM01');
  assert.equal(rows[0].sourceKind,'production-observation');
  assert.deepEqual(rows[0].workbookReferences,[exact]);
  sql.exec("UPDATE record_operation_details SET details_json=json_remove(details_json,'$.injection.consumption.pieceWeightGrams') WHERE record_id='REC'");
  const beforeFallback=sql.prepare('SELECT total_changes() n').get().n;
  const withWorkbook=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);
  assert.equal(withWorkbook[0].sourceKind,'workbook-reference');
  assert.equal(withWorkbook[0].materialId,'MAT');
  assert.equal(withWorkbook[0].requiredKg,Math.round(80*exact.gramsPerPiece*1e6)/1e9);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,beforeFallback);
  sql.exec("UPDATE record_operation_details SET details_json=json_set(details_json,'$.injection.consumption.pieceWeightGrams',0) WHERE record_id='REC'");
  [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);
  assert.equal(actualColor.status,'unknown');
  assert.deepEqual(actualColor.workbookReferences,[exact]);
  sql.exec("UPDATE record_operation_details SET details_json=json_remove(details_json,'$.injection.consumption.pieceWeightGrams') WHERE record_id='REC';UPDATE workflow_records SET material_name='تناقض' WHERE id='REC'");
  [actualColor]=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);
  assert.equal(actualColor.status,'unknown');
  assert.equal(actualColor.requiredKg,null);
  assert.deepEqual(actualColor.workbookReferences,[exact]);
 }finally{sql.close();}
});
