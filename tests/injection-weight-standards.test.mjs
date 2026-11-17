import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateInjectionMaterials} from '../app/lib/injection-material-estimate.mjs';
import {readInjectionMaterialEstimates} from '../app/lib/injection-material-estimate.mjs';
import {productionSupplyProjection,reservationStock} from '../app/lib/production-supply.mjs';
import {readInjectionEligibility} from '../app/lib/injection-mold-catalog.mjs';
import {setup} from './helpers/production-supply-db.mjs';

const demand={orderId:'A',partId:'PART',partName:'قطعه',shortage:1000};
const standard={partId:'PART',materialId:'MAT',materialName:'ماده اصلی',gramsPerPiece:2,sourceId:'STD-1',date:'1405/08/01',unit:'کیلوگرم',baseIdentityValid:true};

test('an approved part standard supplies an estimate without inventing production',()=>{
 const rows=estimateInjectionMaterials({demands:[demand],evidence:[],standards:[standard],stocks:[{id:'S',materialId:'MAT',unit:'کیلوگرم',available:1}]});
 assert.equal(rows[0].status,'estimate');assert.equal(rows[0].requiredKg,2);assert.equal(rows[0].shortageKg,1);assert.equal(rows[0].sourceKind,'approved-standard');
 assert.equal(rows[0].additives.color.status,'unknown');assert.equal(rows[0].additives.softener.status,'unknown');
});

test('a conflicting observation and standard are unknown rather than silently substituted',()=>{
 const rows=estimateInjectionMaterials({demands:[demand],evidence:[{...standard,sourceId:'REC',gramsPerPiece:3}],standards:[standard],stocks:[]});
 assert.equal(rows[0].status,'unknown');assert.equal(rows[0].requiredKg,null);assert.equal(rows[0].shortageKg,null);
});

test('a reference note warns planners without disclosing private text',()=>{
 const [row]=estimateInjectionMaterials({demands:[demand],evidence:[],standards:[{...standard,note:'SECRET-NOTE'}],stocks:[]});
 assert.equal(row.status,'estimate');assert.match(row.referenceWarning,/توضیح/);assert.doesNotMatch(JSON.stringify(row),/SECRET-NOTE/);
});

test('a standard is read from its own table without creating a production receipt',async()=>{
 const {sql,db}=setup({itemCode:'ET014'});try{
  sql.exec(`UPDATE inventory_items SET current_qty=0 WHERE id='S';
   INSERT INTO warehouses(id,code,name) VALUES('raw','WH-RAW','مواد');
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','MAT','ABS','کیلوگرم');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('MSTOCK','raw','MAT','ABS','کیلوگرم',1);
   INSERT INTO master_definitions(id,category,code,name) VALUES('MOLD','mold','TM01','آپرکپ');
   INSERT INTO injection_weight_batches(id,manifest_hash,source_sha256,source_name,actor_id,actor_name) VALUES('B','HASH','HASH','test.xlsx','OWNER','مالک');
   INSERT INTO injection_weight_standards(id,part_id,material_id,mold_code,grams_per_piece,effective_date,revision,batch_id,reason) VALUES('STD','C','MAT','TM01',2,'1405/08/01',1,'B','تأیید وزن قطعه');`);
  const before=sql.prepare('SELECT total_changes() n').get().n;
  const p=await productionSupplyProjection(db,{stockScope:'all-active'});
  const rows=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);
  assert.equal(rows.length,2);assert.equal(rows[0].requiredKg,.16);assert.equal(rows[0].sourceKind,'approved-standard');
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_output_receipts').get().n,0);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
 }finally{sql.close();}
});
