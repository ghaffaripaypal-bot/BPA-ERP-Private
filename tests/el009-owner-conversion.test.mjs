import test from 'node:test';
import assert from 'node:assert/strict';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import {supplyForOrder} from '../app/lib/production-supply.mjs';
import {setup} from './helpers/production-supply-db.mjs';
import {calculateHandoffLabelQuantity} from '../app/lib/assembly-label-handoff.mjs';
import {readyBomPlan} from '../app/lib/ready-product-packaging-policy.mjs';
const catalog=[{id:'C',code:'EL009',baseUnit:'رول'}];
const provenance=JSON.stringify({sourceUnit:'عدد',quantityBasis:'pieceCount',sourceQuantity:'1'});
test('EL009 count converts to the owner-approved 500 per roll, without changing genuine roll amounts',()=>{
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1',unit:'عدد'},catalog).amount,0.002);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1/1000',unit:'رول'},catalog).amount,0.001);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1/1000',unit:'رول',notes:JSON.stringify({sourceFile:'BOM-Stapler60P.pdf',sourceRow:26,sourceQuantity:'1/1000',sourceUnit:'رول',sourceItem:'لیبل محصول'})},catalog).amount,0.002);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1',unit:'رول'},catalog).amount,1);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'2',unit:'رول',notes:provenance},catalog).amount,2);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1',unit:'رول',notes:provenance},catalog).amount,0.002);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1.175 عدد',unit:'رول',productName:'استپلر 60P'},catalog).amount,0.002);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1',unit:'عدد'},[{id:'C',code:'EL012',baseUnit:'رول'}]).amount,1);
});
test('ready packing treats product, box and carton piece counts separately and preserves a real roll quantity',()=>{
 const cat=[{id:'B',code:'PA-BF-18',name:'فورسپس',baseUnit:'عدد',isActive:1},{id:'C',code:'EL009',name:'لیبل 8*10',baseUnit:'رول',isActive:1}];
 const src={id:'bulk',catalogItemId:'B',itemCode:'PA-BF-18',itemName:'فورسپس',quantity:'1',unit:'عدد'};
 const line=(id,quantity,unit,notes='')=>({id,catalogItemId:'C',itemCode:'EL009',itemName:'لیبل 8*10',quantity,unit,notes});
 const bom={id:'R',revisionNo:1,productCode:'PA-BF-18',productActive:true,status:'active',bulkCatalogItemId:'B',lines:[src,line('product','1','رول',provenance),line('box','1/5','عدد','packingStage:product'),line('carton','1/25','رول','packingStage:carton')]};
 const before=JSON.stringify(bom);const plan=readyBomPlan('PA-BF-18',100,bom,cat);
 assert.equal(plan.lines.find(l=>l.id==='product').quantity,0.2);
 assert.equal(plan.lines.find(l=>l.id==='box').quantity,0.04);
 assert.equal(plan.lines.find(l=>l.id==='carton').quantity,4);
 assert.equal(JSON.stringify(bom),before);
});
test('preserved imported count provenance corrects a falsely labelled roll on planning and handoff',async()=>{
 const f=setup({itemCode:'EL009',bomQuantity:'1'});
 try{
  f.sql.exec("UPDATE inventory_catalog SET base_unit='رول' WHERE id='C';UPDATE inventory_items SET unit='رول',current_qty=100 WHERE id='S';INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R3','P',3,'available')");
  f.sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit,notes) VALUES('L3','R3','قطعه واقعی','EL009','C','1','رول',?)").run(provenance);
  f.sql.exec("INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) SELECT 'O3','DT3',plan_id,plan_code,product_name,'R3',3,work_date,target_count,responsible_name,created_by_user_id,created_by_name FROM production_orders WHERE id='O1'");
  const before=JSON.stringify(f.sql.prepare('SELECT * FROM bom_lines').all());
  const p=await supplyForOrder(f.db,'O3');assert.equal(p.lines[0].required,80/500);
  assert.equal(calculateHandoffLabelQuantity({catalogItemId:'C',itemName:'لیبل',quantity:'1',unit:'رول',notes:provenance},15000,catalog).quantity,30);
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM bom_lines').all()),before);
 }finally{f.sql.close();}
});
