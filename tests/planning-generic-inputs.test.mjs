import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {supplyForOrder} from '../app/lib/production-supply.mjs';
import {readProductionPlanShortages} from '../app/lib/production-plan-shortages.mjs';
import {planningStaplerSources,isCatalogProductionColor} from '../app/lib/planning-generic-inputs.mjs';

const pdfHash='7a0288c60d3551c49f75b905dae6d6cf6220b58122cec5757abb3eb93796455f';
function sourceNotes(row){
 const pin=row===2;
 return JSON.stringify({sourceFile:'BOM-Stapler60P.pdf',sourceSha256:pdfHash,page:1,sourceBom:'BOM1',sourceRow:row,
  sourceItem:pin?'پرچ':'ادوات قفل فایر',sourceCode:pin?'P1-2':'R1-R2-S1-P1',quantityBasis:'pieceCount',sourceQuantity:pin?'4':'1',sourceUnit:'عدد'});
}

test('a specific BOM color and a generic group share each physical lot once, across two products and SI weights',async()=>{
 const {sql,db}=setup();
 try{
  sql.exec(`DELETE FROM production_orders;
   INSERT INTO products(id,code,name) VALUES('CLIP','HMC-L','کلیپس لارج');
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('CR','CLIP',3,'active'),('R3','P',3,'available');
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('RED','EM020','مستربچ قرمز','کیلوگرم'),
   ('BLUE','EM040','رنگ پودری آبی','گرم'),('WRONG','OTHER','رنگ دیوار','کیلوگرم'),('INACTIVE','EM999','مستربچ قرمز قدیمی','گرم');
   UPDATE inventory_catalog SET is_active=0 WHERE id='INACTIVE';
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES
   ('A','assembly','RED','مستربچ قرمز','کیلوگرم',0.15),('B','clean','BLUE','رنگ پودری آبی','گرم',40),
   ('C1','clean','WRONG','رنگ دیوار','کیلوگرم',600),('C2','clean','INACTIVE','مستربچ قرمز قدیمی','گرم',400);
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES
   ('A1','R3','رنگ و مستربچ )گرم(','','','گرم','60'),('A2','R3','مستربچ قرمز','EM020','RED','گرم','50'),
   ('B1','CR','رنگ و مستربچ','','','کیلوگرم','0.04');
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name)
   VALUES('A','A','آذر 1405','تروکار 10 دوقلو','P','R3',3,2,'1405/09/01','1405/09/30','test','آزمون'),
   ('B','B','آذر 1405','کلیپس لارج','CLIP','CR',3,2,'1405/09/01','1405/09/30','test','آزمون');`);
  const changes=sql.prepare('select total_changes() n').get().n;
  const {plans}=await readProductionPlanShortages(db);
  const a=plans.find(p=>p.planId==='A'),b=plans.find(p=>p.planId==='B');
  const pool=p=>p.lines.find(l=>l.itemName==='رنگ و مستربچ');
  assert.equal(a.complete,true);assert.equal(b.complete,true);
  assert.deepEqual([pool(a).required,pool(a).stock,Math.round(pool(a).shortage)],[120,190,30]);
  assert.deepEqual([pool(b).required,Math.round(pool(b).shortage)],[80,80]);
  assert.equal(a.lines.find(l=>l.itemCode==='EM020').shortage,0);
  const direct=await supplyForOrder(db,{id:'A',orderCode:'A',productName:'تروکار 10 دوقلو',bomRevisionId:'R3',bomRevisionNo:3,targetCount:2});
  assert.equal(direct.lines.some(l=>l.itemName==='رنگ و مستربچ'),false);
  assert.equal(sql.prepare('select total_changes() n').get().n,changes);
 }finally{sql.close();}
});

test('generic color stock requires documented production identities and excludes functional additives',()=>{
 for(const [code,name,expected] of [
  ['EM040','رنگ پودری آبی',true],['ITM-CB7958F2','مستر بچ زرد',true],
  ['EM026','مستربچ آنتی استاتیک629',false],['EM027','مستر بچ لیز کننده',false],
  ['EO1075','رنگ مشکی',false],['ES024','محافظ قفل رنگ پودری',false],
 ])assert.equal(isCatalogProductionColor({code,name}),expected,name);
});

test('stapler P1-2 derived identities require exact raw pins at both stages and lock with blade',()=>{
 const revision='BOM-PDF-20261031-STP-60P-1';
 const parts=[['پین پرچ بغل','ES018'],['پین پرچ کارتریج','ES018'],['قفل','ES008'],['تیغ استپلر','ES015']];
 const stages=['پرچ بغل','پرچ نهایی هولدر و فک فلزی','پیش تولید تیغ'];
 const entity=(name,kind,code)=>({name,kind,catalog_id:code,catalog_code:code,entity_key:'stapler:'+name,family:'stapler',unit:'عدد',stock_status:'linked'});
 const entities=[...parts.map(([name,code])=>entity(name,'raw',code)),...stages.map(name=>entity(name,'module',''))];
 const edge=(p,c,quantity)=>({parent_key:'stapler:'+p,component_key:'stapler:'+c,quantity});
 const edges=[edge(stages[0],parts[0][0],2),edge(stages[1],stages[0],1),edge(stages[1],parts[1][0],2),edge(stages[2],parts[2][0],1),edge(stages[2],parts[3][0],1)];
 const catalog=['ES018','ES008','ES015','ES024'].map(code=>({id:code,code,baseUnit:'عدد'}));
 const line=(n,itemName,quantity)=>({id:revision+'-ROW-'+n,itemName,quantity,unit:'عدد',section:'قطعه فلزی',notes:sourceNotes(Number(n)),itemCode:'',catalogItemId:''});
 const pin=line('002','پرچ','4'),lock=line('011','ادوات قفل فایر','1'),flow={entities,edges};
 const resolved=(l,f=flow,p='STP-60P')=>planningStaplerSources(p,[l],catalog,f)[0];
 assert.equal(resolved(pin).itemCode,'ES018');
 assert.equal(resolved(lock).itemCode,'ES008');
 assert.equal(resolved(pin,{entities,edges:edges.slice(1)}).itemCode,'');
 assert.equal(resolved(lock,{entities,edges:edges.slice(0,-1)}).itemCode,'');
 assert.equal(resolved({...pin,quantity:'5'}).itemCode,'');
 assert.equal(resolved({...lock,id:'cloned-line-id'}).itemCode,'ES008');
 assert.equal(resolved({...pin,notes:pin.notes.replace(pdfHash,'other-source')}).itemCode,'');
 assert.equal(resolved({...pin,catalogItemId:'other-id',itemCode:'OTHER'}).itemCode,'OTHER');
 assert.equal(resolved(pin,flow,'OTHER').itemCode,'');
 assert.deepEqual(planningStaplerSources('STP-60P',[pin,{...pin,id:'duplicate'}],catalog,flow).map(l=>l.itemCode),['','']);

});

test('on the planning entry point each completed side rivet covers two pins once even with its legacy raw ledger ID',async()=>{
 const {sql,db}=setup(),revision='BOM-PDF-20261031-STP-60P-1';
 try{
  sql.exec(`DELETE FROM production_orders;
   INSERT INTO products(id,code,name) VALUES('STP-SOURCE','STP-60P','استپلر 60P');
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('${revision}','STP-SOURCE',2,'active');
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PIN','ES018','پین پرچ بغل','عدد'),('BLADE','ES015','تیغ استپلر','عدد'),('LOCK','ES008','قفل استپلر','عدد');
   INSERT INTO bom_lines(id,bom_revision_id,section,item_name,unit,quantity) VALUES('${revision}-ROW-002','${revision}','قطعه فلزی','پرچ','عدد','4'),('${revision}-ROW-011','${revision}','قطعه فلزی','ادوات قفل فایر','عدد','1');
   INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,unit,quantity) VALUES('BLADE-LINE','${revision}','قطعه فلزی','تیغ استپلر','ES015','BLADE','عدد','1');
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('S-V','HASH','1405/08/01','آزمون','test','آزمون');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES
   ('RAW','assembly','PIN','پین پرچ بغل','عدد',12),('SIDE','assembly','PIN','پرچ بغل','عدد',4),('PRE-BLADE','assembly','','پیش تولید تیغ','عدد',3);
  `);
  for(const [suffix,number] of [['002',2],['011',11]]){
   sql.prepare('UPDATE bom_lines SET notes=? WHERE id=?').run(sourceNotes(number),revision+'-ROW-'+suffix);
  }
  const raw=[['پین پرچ بغل','PIN','ES018','linked'],['پین پرچ کارتریج','','','unit_or_code_missing'],['تیغ استپلر','BLADE','ES015','linked'],['قفل','LOCK','ES008','linked']];
  const stages=['پرچ بغل','پرچ نهایی هولدر و فک فلزی','پیش تولید تیغ'];
  const insert=sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('S-V',?,'stapler',?,?,?,?,?,?)");
  for(const [name,id,code,status] of raw)insert.run('stapler:'+name,name,'raw',id,code,'عدد',status);
  for(const name of stages)insert.run('stapler:'+name,name,'module','','','عدد','linked');
  const edge=sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('S-V',?,?,?,1)");
  for(const [parent,child,qty] of [[stages[0],raw[0][0],2],[stages[1],stages[0],1],[stages[1],raw[1][0],2],[stages[2],raw[2][0],1],[stages[2],raw[3][0],1]])edge.run('stapler:'+parent,'stapler:'+child,qty);
  sql.exec(`INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('SIDE','S-V','stapler:پرچ بغل'),('PRE-BLADE','S-V','stapler:پیش تولید تیغ');
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name)
   VALUES('STP-P','STP-P','آذر 1405','استپلر 60P','STP-SOURCE','${revision}',2,6,'1405/09/01','1405/09/30','test','آزمون');`);
  const before=sql.prepare('select total_changes() n').get().n;
  const {plans}=await readProductionPlanShortages(db);
  const plan=plans.find(p=>p.planId==='STP-P');assert.equal(plan.complete,true,JSON.stringify(plan.issues));
  const pin=plan.lines.find(l=>l.itemCode==='ES018'),lock=plan.lines.find(l=>l.itemCode==='ES008');
  assert.deepEqual([pin.required,pin.stock,pin.moduleOffset,pin.allocated,pin.shortage],[24,12,8,12,4]);
  assert.deepEqual([lock.required,lock.moduleOffset,lock.shortage],[6,3,3]);
  assert.equal(sql.prepare('select total_changes() n').get().n,before);
 }finally{sql.close();}
});
