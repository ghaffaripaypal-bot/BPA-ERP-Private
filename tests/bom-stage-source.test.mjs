import {ensureBomRuntimeColumns} from './helpers/bom-runtime-columns.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {supplyForOrder,reserveOrderStatements} from '../app/lib/production-supply.mjs';
import {assemblyConversionStatements} from '../app/lib/assembly-flow.mjs';
import {approvedBomSource} from '../app/lib/bom-source-approvals.mjs';
const owner={id:'usr-abdoli',displayName:'عبدلی'};
function fixture({references=true,conflict=false}={}){
 const f=setup(),{sql}=f;
 ensureBomRuntimeColumns(sql);
 sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PIN','ES018','پرچ بغل','عدد'),('H','ES002','اچ کوچک','عدد'),('SL','ES013','اسلایدر','عدد'),('SP','ES004','فنر کارتریج','عدد');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('PIN-STOCK','assembly','PIN','پرچ بغل','عدد',100),('H-STOCK','assembly','H','اچ کوچک','عدد',100),('SL-STOCK','assembly','SL','اسلایدر','عدد',100),('SP-STOCK','assembly','SP','فنر کارتریج','عدد',100);
 INSERT INTO products(id,code,name) VALUES('STP','STP-60P','استپلر 60P');INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('BOM-STP-60P-1','STP',1,'active');
 INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES
 ('LINE-STP-60P-20','BOM-STP-60P-1','پیش تولید اچ','اچ استپلر سایز کوچک','ES002','H','1 عدد',''),
 ('LINE-STP-60P-11','BOM-STP-60P-1','مونتاژ هولدر فلزی محصول نهایی','اسلایدر استپلر 60P','ES013','SL','1 عدد',''),
 ('LINE-STP-60P-9','BOM-STP-60P-1','مونتاژ هولدر فلزی محصول نهایی','فنر کارتریج','','SP','2 عدد',''),
 ('LINE-STP-60P-34','BOM-STP-60P-1','پرچ بغل','پین پرچ بغل','','','2 عدد',''),
 ('LINE-STP-60P-37','BOM-STP-60P-1','پرچ نهایی هولدر و فک فلزی','پین پرچ کارتریج','','','2 عدد','');
 ${references?`INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES
 ('LINE-STP-60P-35','BOM-STP-60P-1','پرچ نهایی هولدر و فک فلزی','پرچ بغل','${conflict?'ES019':''}','PIN','1 عدد',''),
 ('LINE-STP-60P-36','BOM-STP-60P-1','پرچ نهایی هولدر و فک فلزی','مونتاژ هولدر فلزی محصول نهایی','','','1 عدد','');`:''}
 INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر');
 INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
 ('V','stapler:پین پرچ بغل','stapler','پین پرچ بغل','raw','PIN','ES018','عدد','linked'),
 ('V','stapler:پین پرچ کارتریج','stapler','پین پرچ کارتریج','raw','','','','unit_or_code_missing'),
 ('V','stapler:اچ کوچک','stapler','اچ کوچک','raw','H','ES002','عدد','linked'),
 ('V','stapler:اسلایدر','stapler','اسلایدر','raw','SL','ES013','عدد','linked'),
 ('V','stapler:فنر کارتریج','stapler','فنر کارتریج','raw','SP','ES004','عدد','linked'),
 ('V','stapler:پیش تولید اچ','stapler','پیش تولید اچ','module','','','عدد','linked'),
 ('V','stapler:مونتاژ فک فلزی','stapler','مونتاژ فک فلزی','module','','','عدد','linked'),
 ('V','stapler:پرچ بغل','stapler','پرچ بغل','module','','','عدد','linked'),
 ('V','stapler:مونتاژ هولدر فلزی محصول نهایی','stapler','مونتاژ هولدر فلزی محصول نهایی','module','','','عدد','linked'),
 ('V','stapler:پرچ نهایی هولدر و فک فلزی','stapler','پرچ نهایی هولدر و فک فلزی','module','','','عدد','linked');
 INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
 ('V','stapler:پیش تولید اچ','stapler:اچ کوچک',1,21),
 ('V','stapler:مونتاژ فک فلزی','stapler:پیش تولید اچ',2,27),
 ('V','stapler:پرچ بغل','stapler:مونتاژ فک فلزی',1,34),
 ('V','stapler:پرچ بغل','stapler:پین پرچ بغل',2,35),
 ('V','stapler:مونتاژ هولدر فلزی محصول نهایی','stapler:اسلایدر',1,12),
 ('V','stapler:مونتاژ هولدر فلزی محصول نهایی','stapler:فنر کارتریج',2,10),
 ('V','stapler:پرچ نهایی هولدر و فک فلزی','stapler:پرچ بغل',1,37),
 ('V','stapler:پرچ نهایی هولدر و فک فلزی','stapler:مونتاژ هولدر فلزی محصول نهایی',1,38),
 ('V','stapler:پرچ نهایی هولدر و فک فلزی','stapler:پین پرچ کارتریج',2,39);
 INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES('OSTP','DSTP','PLAN','PLAN','استپلر 60P','BOM-STP-60P-1',1,'1405/08/01',10,'یزدان','usr-abdoli','عبدلی');`);
 return f;
}
const line=(p,code)=>p.lines.find(l=>l.itemCode===code);
test('source module references do not become a fifth pin or a fabricated catalogue item',async()=>{
 const {sql,db}=fixture(),before=JSON.stringify(sql.prepare('SELECT * FROM bom_lines ORDER BY id').all()),p=await supplyForOrder(db,'OSTP');
 assert.equal(p.issues.length,0,JSON.stringify(p.issues));assert.equal(line(p,'ES018').required,40);assert.equal(line(p,'ES002').required,20);assert.equal(line(p,'ES004').required,20);assert.equal(line(p,'ES013').required,10);
 assert.equal(JSON.stringify(sql.prepare('SELECT * FROM bom_lines ORDER BY id').all()),before);assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_catalog WHERE code LIKE 'WIP%'").get().n,0);sql.close();
});
test('existing side-rivet and holder modules offset represented parts once and reservation does not deduct stock',async()=>{
 const {sql,db}=fixture();sql.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('SIDE','assembly','پرچ بغل','عدد',2),('HOLDER','assembly','مونتاژ هولدر فلزی محصول نهایی','عدد',3);INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('SIDE','V','stapler:پرچ بغل'),('HOLDER','V','stapler:مونتاژ هولدر فلزی محصول نهایی');`);
 const result=await reserveOrderStatements(db,'OSTP',owner);await db.batch(result.statements);const p=result.projection;
 assert.equal(p.issues.length,0);assert.equal(line(p,'ES018').rawRequired,36);assert.equal(line(p,'ES002').rawRequired,16);assert.equal(line(p,'ES013').rawRequired,7);assert.equal(line(p,'ES004').rawRequired,14);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='PIN-STOCK'").get().current_qty,100);assert.equal(p.allocations.filter(a=>a.kind==='module').length,2);sql.close();
});
test('final rivet consumes whole prior modules and only its own two cartridge pins',async()=>{
 const {sql,db}=fixture();sql.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('SIDE','assembly','پرچ بغل','عدد',1),('HOLDER','assembly','مونتاژ هولدر فلزی محصول نهایی','عدد',1);INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('SIDE','V','stapler:پرچ بغل'),('HOLDER','V','stapler:مونتاژ هولدر فلزی محصول نهایی');`);
 await db.batch(await assemblyConversionStatements(db,{recordId:'FINAL',productName:'استپلر 60P',moduleName:'پرچ نهایی هولدر و فک فلزی',workOrder:'',workDate:'1405/08/01',totalCount:1,healthyCount:1,userId:'usr-azizi',userName:'عزیزی',wasteRows:[]}));
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='PIN-STOCK'").get().current_qty,98);assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='H-STOCK'").get().current_qty,100);assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='SIDE'").get().current_qty,0);assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-FINAL'").get().current_qty,1);sql.close();
});
test('an explicit conflicting reference is held rather than silently reinterpreted as a module',async()=>{
 const {sql,db}=fixture({conflict:true}),p=await supplyForOrder(db,'OSTP');assert.ok(p.issues.some(i=>i.lineId==='LINE-STP-60P-35'));assert.equal(p.complete,false);sql.close();
});
test('source authenticity mappings are exact and do not replace a conflicting, missing or duplicate master',()=>{
 for(const [revision,id,section,code]of [['BOM-d285ba45','LINE-1e6c342d','بسته‌بندی','EL002'],['BOM-HMC-XL-1','LINE-HMC-XL-9','بسته‌بندی XLarge','EL008']]){
  const name=code==='EL002'?'لیبل اصالت کالا':'برچسب اصالت',row={id,section,itemName:name,itemCode:'/',catalogItemId:'',quantity:'1 عدد',unit:''},catalog=[{id:'C',code,baseUnit:'عدد'}],order={bomRevisionId:revision};
  const r=approvedBomSource(order,[row],catalog);assert.equal(r.lines[0].catalogItemId,'C');assert.equal(r.approvals[0].code,code);assert.equal(row.catalogItemId,'');
  for(const bad of [[],[...catalog,{id:'D',code:code.toLowerCase(),baseUnit:'عدد'}]])assert.ok(approvedBomSource(order,[row],bad).lines[0].sourceIssue);
  assert.ok(approvedBomSource(order,[{...row,itemCode:'FOREIGN'}],catalog).lines[0].sourceIssue);assert.equal(approvedBomSource({bomRevisionId:'OTHER'},[row],catalog).approvals.length,0);
 }
});
test('changed module count, missing graph and renamed stage never silently remove a BOM need',async()=>{
 const {sql}=fixture(),order={bomRevisionId:'BOM-STP-60P-1'},catalog=sql.prepare('SELECT id,code,base_unit baseUnit FROM inventory_catalog WHERE is_active=1').all(),all=sql.prepare('SELECT id,section,item_name itemName,item_code itemCode,catalog_item_id catalogItemId,quantity,unit FROM bom_lines WHERE bom_revision_id=?').all(order.bomRevisionId),flow={entities:sql.prepare('SELECT * FROM assembly_flow_entities').all(),edges:sql.prepare('SELECT * FROM assembly_flow_inputs').all()},ref=all.find(l=>l.id==='LINE-STP-60P-35');
 for(const changed of [{quantity:'2 عدد'},{quantity:'1/'},{section:'مرحله دیگر'},{quantity:'1 رول',unit:'رول'},{quantity:'1 کیلوگرم',unit:'کیلوگرم'}])assert.ok(approvedBomSource(order,[{...ref,...changed}],catalog,flow).lines[0].sourceIssue,JSON.stringify(changed));
 assert.ok(approvedBomSource(order,[ref],catalog).lines[0].sourceIssue);sql.close();
});
test('approved cartridge-pin consumption records the identity decision and rejects a catalog race atomically',async()=>{
 for(const mode of ['audit','race']){
 const {sql,db}=fixture();sql.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('SIDE','assembly','پرچ بغل','عدد',1),('HOLDER','assembly','مونتاژ هولدر فلزی محصول نهایی','عدد',1);INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('SIDE','V','stapler:پرچ بغل'),('HOLDER','V','stapler:مونتاژ هولدر فلزی محصول نهایی');`);
 const p={recordId:'RACE',productName:'استپلر 60P',moduleName:'پرچ نهایی هولدر و فک فلزی',workOrder:'',workDate:'1405/08/01',totalCount:1,healthyCount:1,userId:'usr-azizi',userName:'عزیزی',wasteRows:[]},statements=await assemblyConversionStatements(db,p);
 if(mode==='race'){sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('DUP','es018','تکراری','عدد')");await assert.rejects(()=>db.batch(statements));assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='PIN-STOCK'").get().current_qty,100);assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='SIDE'").get().current_qty,1);assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE id='ASMOUT-RACE'").get().n,0);}
 else{await db.batch(statements);const movement=sql.prepare("SELECT notes FROM inventory_movements WHERE item_id='PIN-STOCK'").get();assert.match(movement.notes,/تأیید مدیر/);}
 sql.close();
 }
});
