import test from 'node:test';
import assert from 'node:assert/strict';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import {supplyForOrder,reserveOrderStatements} from '../app/lib/production-supply.mjs';
import {setup} from './helpers/production-supply-db.mjs';
import {calculateHandoffLabelQuantity} from '../app/lib/assembly-label-handoff.mjs';
import {readyBomPlan} from '../app/lib/ready-product-packaging-policy.mjs';
import {editCleanroomRequest} from '../app/lib/cleanroom-request-edit.mjs';
const catalog=[{id:'C',code:'EL009',baseUnit:'رول'}];
const revision='BOM-PDF-20261031-PA-BF-23-1',sourceId=revision+'-ROW-003';
const provenance=JSON.stringify({sourceFile:'BOM-Forceps23.pdf',sourceSha256:'e3ee8b9739a8a09f17e60f80764990331b062f7e4afc0614baf60349a80f89fb',page:1,sourceBom:'BOM1',sourceRow:3,sourceUnit:'عدد',quantityBasis:'pieceCount',sourceQuantity:'1'});
const verified={id:sourceId,bomRevisionId:revision,productName:'فورسپس سایز 23',el009LinePolicy:'legacy-v1'};
test('unverified metadata and a forged Stapler reference never silently change declared roll quantities',()=>{
 const copied={catalogItemId:'C',id:'INVENTED',bomRevisionId:'OTHER',productName:'محصول دیگر',quantity:'1',unit:'رول',notes:provenance,el009LinePolicy:'legacy-v1'};
 assert.equal(safeBomAmount(copied,catalog).valid,false);
 const genuine={...verified,catalogItemId:'C',quantity:'1',unit:'رول',notes:provenance};
 for(const altered of [{id:'CLONE'},{bomRevisionId:'OTHER'},{productName:'محصول دیگر'},...['sourceSha256','sourceFile','sourceBom','sourceRow','page'].map(k=>({notes:JSON.stringify({...JSON.parse(provenance),[k]:'wrong'})}))])assert.equal(safeBomAmount({...genuine,...altered},catalog).valid,false,JSON.stringify(altered));
 const forged={...copied,quantity:'1/1000',notes:JSON.stringify({sourceFile:'BOM-Stapler60P.pdf',sourceRow:26,sourceQuantity:'1/1000',sourceUnit:'رول',sourceItem:'لیبل محصول',sourceSha256:'BAD',page:1,sourceBom:'BOM1'})};
 assert.notEqual(safeBomAmount(forged,catalog).amount,0.002);
});
test('known imported EL009 row rejects forged source quantity or edited imported amount',()=>{
 const row={...verified,catalogItemId:'C',quantity:'2',unit:'رول',el009LinePolicy:'owner-500-v1'};
 assert.equal(safeBomAmount({...row,notes:JSON.stringify({...JSON.parse(provenance),sourceQuantity:'2'})},catalog).valid,false);
 assert.equal(safeBomAmount({...row,el009Policy:'legacy-v1',notes:JSON.stringify({...JSON.parse(provenance),sourceQuantity:'2'})},catalog).valid,false);
 assert.equal(safeBomAmount({...row,notes:JSON.stringify({...JSON.parse(provenance),sourceQuantity:'2',sourceUnit:'رول'})},catalog).valid,false);
 assert.equal(safeBomAmount({...row,notes:provenance},catalog).valid,false);
 assert.equal(safeBomAmount({...row,quantity:'1',notes:JSON.stringify({...JSON.parse(provenance),sourceUnit:'رول'})},catalog).valid,false);
 assert.equal(safeBomAmount({...row,quantity:'1',unit:'عدد',notes:provenance},catalog).valid,false);
 const stapler={catalogItemId:'C',id:'BOM-PDF-20261031-STP-60P-1-ROW-026',bomRevisionId:'BOM-PDF-20261031-STP-60P-1',productName:'استپلر 60P',quantity:'2',unit:'رول',el009LinePolicy:'owner-500-v1',notes:JSON.stringify({sourceFile:'BOM-Stapler60P.pdf',sourceSha256:'7a0288c60d3551c49f75b905dae6d6cf6220b58122cec5757abb3eb93796455f',page:1,sourceBom:'BOM1',sourceRow:26,quantityBasis:'consumption',sourceQuantity:'2',sourceUnit:'رول'})};
 assert.equal(safeBomAmount(stapler,catalog).valid,false);
});
test('supply does not allocate a known line with forged source quantity',async()=>{
 const f=setup({itemCode:'EL009',bomQuantity:'1'});try{
  f.sql.exec("UPDATE inventory_catalog SET base_unit='رول' WHERE id='C';UPDATE inventory_items SET unit='رول',current_qty=100 WHERE id='S'");
  f.sql.prepare("INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES(?,'P',3,'available')").run(revision);
  f.sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit,notes) VALUES(?,?,'قطعه واقعی','EL009','C','2','رول',?)").run(sourceId,revision,JSON.stringify({...JSON.parse(provenance),sourceQuantity:'2'}));
  f.sql.prepare("INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) SELECT 'FORGED','DT-FORGE',plan_id,plan_code,'فورسپس سایز 23',?,3,work_date,target_count,responsible_name,created_by_user_id,created_by_name FROM production_orders WHERE id='O1'").run(revision);
  const result=await supplyForOrder(f.db,'FORGED');assert.equal(result.complete,false);assert.ok(result.issues.some(i=>i.lineId===sourceId));assert.equal(result.lines.some(l=>l.itemCode==='EL009'),false);assert.equal(result.allocations.some(a=>a.catalogItemId==='C'),false);
 }finally{f.sql.close();}
});
test('editing a cleanroom request retains the verified BOM source and writes the corrected per-product quantity',async()=>{
 const f=setup({itemCode:'EL009'});
 try{
  f.sql.exec("UPDATE inventory_catalog SET base_unit='رول' WHERE id='C';UPDATE inventory_items SET unit='رول',current_qty=100 WHERE id='S'");
  f.sql.prepare("INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES(?,'P',3,'available')").run(revision);
  f.sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit,notes) VALUES(?,?,'قطعه واقعی','EL009','C','1','رول',?)").run(sourceId,revision,provenance);
  f.sql.prepare("INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name) VALUES('Q','Q1','O1','DT1','فورسپس سایز 23',?,3,'clean','1405/08/01','user','کاربر')").run(revision);
  await editCleanroomRequest(f.db,{id:'user',displayName:'کاربر'},{requestId:'Q',neededDate:'1405/08/01',reason:'اصلاح درخواست',expectedRevision:0,keepLineIds:[],addInventoryItemIds:['S']},async(st)=>f.db.batch(st),{warehouseId:'clean'});
  assert.equal(f.sql.prepare("SELECT per_product_qty FROM cleanroom_material_request_lines WHERE request_id='Q'").get().per_product_qty,0.002);
 }finally{f.sql.close();}
});
test('EL009 count converts to the owner-approved 500 per roll, without changing genuine roll amounts',()=>{
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1',unit:'عدد',el009LinePolicy:'owner-500-v1'},catalog).amount,0.002);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1/1000',unit:'رول',el009LinePolicy:'owner-500-v1'},catalog).amount,0.001);
 assert.equal(safeBomAmount({catalogItemId:'C',id:'BOM-PDF-20261031-STP-60P-1-ROW-026',bomRevisionId:'BOM-PDF-20261031-STP-60P-1',productName:'استپلر 60P',quantity:'1/1000',unit:'رول',el009LinePolicy:'legacy-v1',notes:JSON.stringify({sourceFile:'BOM-Stapler60P.pdf',sourceSha256:'7a0288c60d3551c49f75b905dae6d6cf6220b58122cec5757abb3eb93796455f',page:1,sourceBom:'BOM1',sourceRow:26,quantityBasis:'consumption',sourceQuantity:'1/1000',sourceUnit:'رول'})},catalog).amount,0.002);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1',unit:'رول',el009LinePolicy:'owner-500-v1'},catalog).amount,1);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'2',unit:'رول',notes:'{}',el009LinePolicy:'owner-500-v1'},catalog).amount,2);
 assert.equal(safeBomAmount({...verified,catalogItemId:'C',quantity:'1',unit:'رول',notes:provenance},catalog).amount,0.002);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1.175 عدد',unit:'رول',productName:'استپلر 60P',el009LinePolicy:'legacy-v1'},catalog).amount,0.002);
 assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1',unit:'عدد'},[{id:'C',code:'EL012',baseUnit:'رول'}]).amount,1);
});
test('ready packing treats product, box and carton piece counts separately and preserves a real roll quantity',()=>{
 const cat=[{id:'B',code:'PA-BF-23',name:'فورسپس',baseUnit:'عدد',isActive:1},{id:'C',code:'EL009',name:'لیبل 8*10',baseUnit:'رول',isActive:1}];
 const src={id:'bulk',catalogItemId:'B',itemCode:'PA-BF-23',itemName:'فورسپس',quantity:'1',unit:'عدد'};
 const line=(id,quantity,unit,notes='')=>({id,catalogItemId:'C',itemCode:'EL009',itemName:'لیبل 8*10',quantity,unit,notes,el009LinePolicy:id===sourceId?'legacy-v1':'owner-500-v1'});
 const bom={id:revision,revisionNo:1,productCode:'PA-BF-23',productActive:true,status:'active',bulkCatalogItemId:'B',lines:[src,line(sourceId,'1','رول',provenance),line('box','1/5','عدد','packingStage:product'),line('carton','1/25','رول','packingStage:carton')]};
 const before=JSON.stringify(bom);const plan=readyBomPlan('PA-BF-23',100,bom,cat);
 assert.equal(plan.lines.find(l=>l.id===sourceId).quantity,0.2);
 assert.equal(plan.lines.find(l=>l.id==='box').quantity,0.04);
 assert.equal(plan.lines.find(l=>l.id==='carton').quantity,4);
 assert.equal(JSON.stringify(bom),before);
});
test('preserved imported count provenance corrects a falsely labelled roll on planning and handoff',async()=>{
 const f=setup({itemCode:'EL009',bomQuantity:'1'});
 try{
  f.sql.exec("UPDATE inventory_catalog SET base_unit='رول' WHERE id='C';UPDATE inventory_items SET unit='رول',current_qty=100 WHERE id='S'");
  f.sql.prepare("INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES(?,'P',3,'available')").run(revision);
  f.sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit,notes) VALUES(?,?,'قطعه واقعی','EL009','C','1','رول',?)").run(sourceId,revision,provenance);
  f.sql.prepare("INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) SELECT 'O3','DT3',plan_id,plan_code,'فورسپس سایز 23',?,3,work_date,target_count,responsible_name,created_by_user_id,created_by_name FROM production_orders WHERE id='O1'").run(revision);
  const before=JSON.stringify(f.sql.prepare('SELECT * FROM bom_lines').all());
  const p=await supplyForOrder(f.db,'O3');assert.equal(p.lines[0].required,80/500);
  assert.equal(calculateHandoffLabelQuantity({...verified,catalogItemId:'C',itemName:'لیبل',quantity:'1',unit:'رول',notes:provenance},15000,catalog,verified.productName).quantity,30);
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM bom_lines').all()),before);
 }finally{f.sql.close();}
});
test('a disappeared label policy aborts a prepared supply allocation',async()=>{
 const f=setup({itemCode:'EL009',bomQuantity:'1 عدد'});try{
  f.sql.exec("UPDATE inventory_catalog SET base_unit='رول' WHERE id='C';UPDATE inventory_items SET unit='رول',current_qty=100 WHERE id='S'");
  const plan=await reserveOrderStatements(f.db,'O1',{id:'u',displayName:'u'});f.sql.exec("DELETE FROM el009_line_policy WHERE line_id='L1'");
  await assert.rejects(()=>f.db.batch(plan.statements));assert.equal(f.sql.prepare('SELECT count(*) n FROM stock_reservations').get().n,0);assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,100);
 }finally{f.sql.close();}
});
