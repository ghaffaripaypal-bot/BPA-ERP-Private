import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
import {shiftMass,stockQuantity} from '../app/lib/injection-material-delivery.mjs';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,beforeBatch,denied=false;
const adapter={prepare(sql){let args=[];return{bind(...a){args=a;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},run(){const s=db.prepare(sql);return s.columns().length?{results:s.all(...args)}:{meta:{changes:s.run(...args).changes}};}};},async batch(ss){beforeBatch?.();beforeBatch=null;db.exec('BEGIN');try{const r=ss.map(s=>s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
const warehouseUser={id:'tester',displayName:'آزمون',roleTitle:'انبار'};
globalThis.__delivery={adapter,user:warehouseUser,manager:true,custody:true,deniedGrants:new Set(),deny(_user,view,action='view'){if(denied||this.deniedGrants.has(view+':'+action))throw Error('ROLE_PERMISSION_DENIED');}};
async function setup(){db?.close();db=new DatabaseSync(':memory:');beforeBatch=null;denied=false;Object.assign(globalThis.__delivery,{user:warehouseUser,manager:true,custody:true,deniedGrants:new Set()});
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec(`INSERT INTO warehouses(id,code,name) VALUES('raw','WH-RAW','مواد');
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('mat','raw','مواد','گرم',10000),('color','raw','رنگ','کیلوگرم',2);
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,approved_kg,status,requested_by_user_id,requested_by_name,color_weight_kg) VALUES('req','REQ','1405/07/30','M','mat','مواد',5,5,'approved','u','متقاضی',0.8);`);
 let s=readFileSync(new URL('app/api/injection-material-requests/route.ts',root),'utf8');
 s=s.replaceAll('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__delivery.adapter;'))).replaceAll('"../../../db/auth"',JSON.stringify(mod('export const requireSessionUser=async()=>globalThis.__delivery.user; export const requireRolePermission=async(...a)=>globalThis.__delivery.deny(...a); export const hasRolePermission=async(...a)=>{try{globalThis.__delivery.deny(...a);return true;}catch{return false;}}; export const isProductionManager=()=>globalThis.__delivery.manager;'))).replaceAll('"../../../db/warehouse-access"',JSON.stringify(mod('export const warehouseActionScope=async()=>globalThis.__delivery.custody;')));
 s=s.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL('app/api/injection-material-requests/route.ts',root)).href));
 return import(mod(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
test('daily entry option references are exact, opt-in, read-only and permission checked',async()=>{
 const api=await setup();
 db.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('mold-exact','mold','TM01','آپرکپ'); INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PART','ET014','قطعهٔ آزمون','عدد')");
 const before=db.prepare('SELECT total_changes() AS n').get().n;
 const request=new Request('http://test/api',{headers:{'X-BPA-Injection-Workbook':'entry'}});
 const normal=await api.GET(new Request('http://test/api'));
 assert.equal(normal.status,200,await normal.clone().text());
 assert.ok(!(await normal.json()).outputCatalogByMold.TM01[0].workbookReference);
 const result=await api.GET(request);
 assert.equal(result.status,200,await result.clone().text());
 assert.match(result.headers.get('Cache-Control'),/private, no-store/);
 const options=(await result.json()).outputCatalogByMold.TM01;
 assert.equal(options[0].id,'PART');
 assert.equal(options[0].workbookReference.partCode,'ET014');
 assert.equal(options[0].workbookReference.moldCode,'TM01');
 assert.equal(db.prepare('SELECT total_changes() AS n').get().n,before);
 globalThis.__delivery.deniedGrants.add('warehouse:injection:view');
 assert.equal((await api.GET(request)).status,403);
});
const payload={action:'deliver',id:'req',deliveredKg:2,deliveredColorGrams:250,colorItemId:'color'};
const post=(api,p=payload,key=p.action==='create'?crypto.randomUUID():'test-key')=>api.POST(new Request('http://test/api',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(p)}));
const qty=id=>db.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(id).n;

const requestAuthor={id:'usr-arefnia',displayName:'اپراتور آزمون',roleTitle:'سرپرست تزریق'};
async function setupCorrection() {
 const api=await setup();
 db.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('CORRECTION-MOLD','mold','M1','قالب آزمایشی'); UPDATE injection_material_requests SET status='requested',mold_code='M1',machine_code='M',approved_kg=0,requested_by_user_id='usr-arefnia' WHERE id='req'");
 globalThis.__delivery.user=requestAuthor;
 return api;
}

async function materialRequest(api) {
 const response=await api.GET(new Request('http://test/api'));
 assert.equal(response.status,200,await response.clone().text());
 return (await response.json()).requests.find(row=>row.id==='req');
}

const editRequest=revision=>({action:'edit-request',id:'req',requestRevision:revision,
 requestDate:'1405/07/30',machineCode:'M',moldCode:'M1',materialItemId:'mat',requestedKg:'۱۰',
 colorType:'مستربچ',colorName:'رنگ آزمایشی',colorWeightGrams:'۱۲۵٫۵',notes:'اصلاح آزمایشی'});

test('the requester’s saved notes reach authorized warehouse reads and survive a correction without a notes field',async()=>{
 const api=await setupCorrection();
 const notes='برای ردیف آزمایشی\nجداگانه تحویل شود';
 const {action:_edit,id:_id,requestRevision:_revision,...form}=editRequest('initial');
 const created=await post(api,{...form,action:'create',notes});
 assert.equal(created.status,201,await created.clone().text());
 const read=async()=>{
  const result=await api.GET(new Request('http://test/api'));
  assert.equal(result.status,200,await result.clone().text());
  return (await result.json()).requests.find(row=>row.id!=='req');
 };
 const own=await read();
 assert.equal(own.notes,notes);
 assert.equal(own.canCorrect,true);
 assert.equal(db.prepare('SELECT notes FROM injection_material_requests WHERE id=?').get(own.id).notes,notes);
 globalThis.__delivery.user=warehouseUser;
 globalThis.__delivery.deniedGrants.add('forms:record');
 const warehouseRow=await read();
 assert.equal(warehouseRow.notes,notes);
 assert.equal(warehouseRow.canCorrect,false);
 globalThis.__delivery.deniedGrants.add('warehouse:injection:view');
 assert.equal((await api.GET(new Request('http://test/api'))).status,403);
 globalThis.__delivery.deniedGrants.clear();
 globalThis.__delivery.user=requestAuthor;
 const {notes:_notes,...change}=form;
 const edit=await post(api,{...change,action:'edit-request',id:own.id,requestRevision:own.requestRevision,requestedKg:6});
 assert.equal(edit.status,201,await edit.clone().text());
 const edited=await read();
 assert.equal(edited.requestedKg,6);
 assert.equal(edited.notes,notes);
 const {before_data,after_data}=db.prepare('SELECT before_data,after_data FROM audit_events WHERE entity_id=?').get(own.id);
 assert.equal(JSON.parse(before_data).notes,notes);
 assert.equal(JSON.parse(after_data).notes,notes);
 const cleared=await post(api,{...change,notes:'',action:'edit-request',id:own.id,requestRevision:edited.requestRevision});
 assert.equal(cleared.status,201,await cleared.clone().text());
 assert.equal((await read()).notes,'');
});

test('only the authorized creator can correct an unresolved material request, with canonical weight and audit but no stock movement',async()=>{
 const api=await setupCorrection();
 globalThis.__delivery.deniedGrants.add('warehouse:edit');
 const before=await materialRequest(api);
 assert.equal(before.canCorrect,true);
 assert.equal(typeof before.requestRevision,'string');
 assert.equal(Object.hasOwn(before,'requesterId'),false);
 const edit=editRequest(before.requestRevision);
 globalThis.__delivery.user={...requestAuthor,id:'other-operator'};
 assert.equal((await materialRequest(api)).canCorrect,false);
 assert.equal((await post(api,edit,crypto.randomUUID())).status,404);
 globalThis.__delivery.user=requestAuthor;
 globalThis.__delivery.deniedGrants.add('warehouse:injection:record');
 assert.equal((await materialRequest(api)).canCorrect,false);
 assert.equal((await post(api,edit,crypto.randomUUID())).status,403);
 globalThis.__delivery.deniedGrants.delete('warehouse:injection:record');
 assert.equal((await post(api,{...edit,requestDate:'1405/07/31'},crypto.randomUUID())).status,400);
 const saved=await post(api,edit,crypto.randomUUID());
 assert.equal(saved.status,201,await saved.clone().text());
 const after=await materialRequest(api);
 assert.equal(after.id,before.id);
 assert.equal(after.requestNo,before.requestNo);
 assert.equal(after.createdAt,before.createdAt);
 assert.equal(after.requestedKg,10);
 assert.equal(after.colorWeightKg,0.1255);
 assert.ok(Math.abs(after.colorPercent-1.255)<1e-12);
 assert.notEqual(after.requestRevision,before.requestRevision);
 assert.equal((await post(api,edit,crypto.randomUUID())).status,409);
 const audit=db.prepare("SELECT action,before_data,after_data,created_by_user_id FROM audit_events WHERE entity_id='req'").all();
 assert.equal(audit.length,1);
 assert.equal(audit[0].action,'edit-request');
 assert.equal(audit[0].created_by_user_id,requestAuthor.id);
 assert.equal(JSON.parse(audit[0].before_data).requestedKg,5);
 assert.equal(JSON.parse(audit[0].after_data).requestedKg,10);
 assert.equal(qty('mat'),10000);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements").get().n,0);
 globalThis.__delivery.user=warehouseUser;
 const approve={action:'approve',id:after.id,approvedKg:5,requestRevision:before.requestRevision};
 assert.equal((await post(api,approve,crypto.randomUUID())).status,409);
 const staleLegacyApproval={action:'approve',id:after.id,approvedKg:5};
 assert.equal((await post(api,staleLegacyApproval,crypto.randomUUID())).status,409);
 assert.equal((await materialRequest(api)).status,'requested');
 const approved=await post(api,{...approve,approvedKg:10,requestRevision:after.requestRevision},crypto.randomUUID());
 assert.equal(approved.status,201,await approved.clone().text());
 assert.equal((await materialRequest(api)).approvedKg,10);
});

test('cancellation keeps the original pending document and audit, and a competing warehouse approval fences changes',async()=>{
 const api=await setupCorrection();
 let row=await materialRequest(api);
 const cancellation={action:'cancel-request',id:row.id,requestRevision:row.requestRevision,reason:'درخواست تکراری آزمایشی'};
 globalThis.__delivery.user={...requestAuthor,id:'other-operator'};
 assert.equal((await post(api,cancellation,crypto.randomUUID())).status,404);
 globalThis.__delivery.user=requestAuthor;
 assert.equal((await post(api,{...cancellation,reason:'  '},crypto.randomUUID())).status,400);
 beforeBatch=()=>db.exec("UPDATE injection_material_requests SET status='approved' WHERE id='req'");
 assert.equal((await post(api,cancellation,crypto.randomUUID())).status,409);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events").get().n,0);
 row=await materialRequest(api);
 assert.equal(row.canCorrect,false);
 assert.equal((await post(api,editRequest(row.requestRevision),crypto.randomUUID())).status,409);
 db.exec("UPDATE injection_material_requests SET status='requested' WHERE id='req'");
 const saved=await post(api,cancellation,crypto.randomUUID());
 assert.equal(saved.status,201,await saved.clone().text());
 row=await materialRequest(api);
 assert.equal(row.status,'cancelled');
 assert.equal(row.requestNo,'REQ');
 assert.equal(row.canCorrect,false);
 assert.equal((await post(api,cancellation,crypto.randomUUID())).status,409);
 const audit=db.prepare("SELECT action,summary,before_data,after_data FROM audit_events WHERE entity_id='req'").all();
 assert.equal(audit.length,1);
 assert.equal(audit[0].action,'cancel-request');
 assert.equal(audit[0].summary,cancellation.reason);
 assert.equal(JSON.parse(audit[0].before_data).status,'requested');
 assert.equal(JSON.parse(audit[0].after_data).status,'cancelled');
 assert.equal(qty('mat'),10000);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements").get().n,0);
});

test('creating and correcting a linked request accepts only the program material and fences lot changes',async()=>{
 const api=await setupCorrection();
 db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
  ('PROGRAM-MATERIAL','MAT-1','ABS','کیلوگرم'),('OTHER-MATERIAL','MAT-2','PP','کیلوگرم');
  UPDATE inventory_items SET item_name='ABS',catalog_item_id='PROGRAM-MATERIAL',lot_number='ABS-OLD' WHERE id='mat';
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES
   ('other-mat','raw','OTHER-MATERIAL','PP','کیلوگرم','PP-1',20),
   ('other-unit','raw','PROGRAM-MATERIAL','ABS','عدد','ABS-COUNT',20),
   ('new-mat','raw','PROGRAM-MATERIAL','ABS','گرم','ABS-NEW',20000);
  INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,status,announced_by_user_id,announced_by_name,machine_code,mold_code,material_name)
   VALUES('linked','هفته','محصول',100,'approved','tester','آزمون','M','M1','ABS');
  INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name)
   VALUES('req','linked','tester','آزمون');`);
 const before=await materialRequest(api);
 const edit={...editRequest(before.requestRevision),programRowId:'linked'};
 for(const materialItemId of ['other-mat','other-unit']){
  const updated=await post(api,{...edit,materialItemId});
  assert.equal(updated.status,409,await updated.clone().text());
  const created=await post(api,{...edit,action:'create',materialItemId});
  assert.equal(created.status,409,await created.clone().text());
 }
 beforeBatch=()=>db.exec("UPDATE inventory_items SET catalog_item_id='OTHER-MATERIAL' WHERE id='new-mat'");
 const concurrent=await post(api,{...edit,materialItemId:'new-mat'});
 assert.equal(concurrent.status,409,await concurrent.clone().text());
 assert.deepEqual(await materialRequest(api),before);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_id='req'").get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 db.exec("UPDATE inventory_items SET catalog_item_id='PROGRAM-MATERIAL' WHERE id='new-mat'");
 const accepted=await post(api,{...edit,materialItemId:'new-mat'});
 assert.equal(accepted.status,201,await accepted.clone().text());
 const after=await materialRequest(api);
 assert.equal(after.materialLot,'ABS-NEW');
 assert.equal(after.programRowId,'linked');
 const created=await post(api,{...edit,action:'create',materialItemId:'new-mat'});
 assert.equal(created.status,201,await created.clone().text());
 assert.equal(qty('new-mat'),20000);
});

test('assigned EW061 can be requested without a lot, and delivery binds a real same-catalog raw lot exactly once',async()=>{
 const api=await setup();
 db.exec(`INSERT INTO master_definitions(id,category,code,name) VALUES('MOLD','mold','M1','قالب آزمون'),('MASTER-PPA2','material','PPA2','PPA2');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PPA2','EW061','PPA2','کیلوگرم'),('PPA','EW016','PPA','کیلوگرم'),('UNASSIGNED','EW999','بدون تخصیص','کیلوگرم'),('NOT-MATERIAL','E999','قلم غیرماده','گرم');
  INSERT INTO warehouse_catalog_assignments(warehouse_id,catalog_item_id) VALUES('raw','PPA2'),('raw','NOT-MATERIAL');
  INSERT INTO warehouses(id,code,name) VALUES('other','WH-OTHER','انبار دیگر');`);
 globalThis.__delivery.user={id:'usr-arefnia',displayName:'عامل آزمون تزریق',roleTitle:'سرپرست تزریق'};
 const before=db.prepare('SELECT total_changes() n').get().n;
 const list=await api.GET(new Request('http://test/api'));
 assert.equal(list.status,200,await list.clone().text());
 const options=(await list.json()).assignedMaterials;
 assert.deepEqual(options.map(row=>[row.id,row.code,row.itemName]),[['PPA2','EW061','PPA2']]);
 assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
 const input={action:'create',machineCode:'M',moldCode:'M1',materialCatalogId:'PPA2',requestedKg:5,requestDate:'1405/07/30'};
 for(const invalid of [{...input,materialItemId:'mat'},{...input,materialCatalogId:'UNASSIGNED'},{...input,materialCatalogId:'NOT-MATERIAL'}]){
  assert.equal((await post(api,invalid)).status,400);
 }
 beforeBatch=()=>db.exec("DELETE FROM warehouse_catalog_assignments WHERE warehouse_id='raw' AND catalog_item_id='PPA2'");
 assert.equal((await post(api,input)).status,409);
 db.exec(`INSERT INTO warehouse_catalog_assignments(warehouse_id,catalog_item_id) VALUES('raw','PPA2');
  INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,status,announced_by_user_id,announced_by_name,machine_code,mold_code,material_name)
  VALUES('plan','هفته','محصول',100,'approved','tester','آزمون','M','M1','PPA');`);
 assert.equal((await post(api,{...input,programRowId:'plan'})).status,409);
 db.exec("UPDATE injection_weekly_plans SET material_name='PPA2' WHERE id='plan'");
 const created=await post(api,{...input,programRowId:'plan'});
 assert.equal(created.status,201,await created.clone().text());
 const request=(await created.json()).requests.find(row=>row.requestedMaterialCatalogId==='PPA2');
 assert.equal(request.programRowId,'plan');
 assert.equal(request.materialItemId,'');
 assert.equal(request.materialLot,'');
 assert.equal(request.materialName,'PPA2');
 assert.equal(request.status,'requested');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_items WHERE catalog_item_id='PPA2'").get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);

 globalThis.__delivery.user=warehouseUser;
 assert.equal((await post(api,{action:'approve',id:request.id,approvedKg:5})).status,201);
 const deliver={action:'deliver',id:request.id,deliveredKg:3,deliveredColorGrams:0,colorItemId:''};
 assert.equal((await post(api,deliver)).status,400);
 db.exec(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES
  ('wrong-catalog','raw','PPA','PPA','کیلوگرم','LOT-OLD-RAW',10),
  ('wrong-wh','other','PPA2','PPA2','کیلوگرم','LOT-OTHER',10),
  ('blank-lot','raw','PPA2','PPA2','کیلوگرم','',10),
  ('wrong-unit','raw','PPA2','PPA2','گرم','LOT-UNIT',10),
  ('real-raw','raw','PPA2','PPA2','کیلوگرم','LOT-PPA2-A',10);
  INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,created_by_user_id,created_by_name)
  VALUES('RECEIPT-PPA2','in','raw','real-raw','PPA2','کیلوگرم',10,'LOT-PPA2-A','1405/07/30','tester','آزمون');`);
 for(const id of ['wrong-catalog','wrong-wh','blank-lot','wrong-unit']){
  assert.equal((await post(api,{...deliver,materialItemId:id})).status,400,id);
 }
 db.exec("DELETE FROM warehouse_catalog_assignments WHERE warehouse_id='raw' AND catalog_item_id='PPA2'");
 assert.equal((await post(api,{...deliver,materialItemId:'real-raw'})).status,400);
 db.exec("INSERT INTO warehouse_catalog_assignments(warehouse_id,catalog_item_id) VALUES('raw','PPA2')");
 beforeBatch=()=>db.exec("UPDATE inventory_items SET catalog_item_id='PPA' WHERE id='real-raw'");
 assert.equal((await post(api,{...deliver,materialItemId:'real-raw'},'catalog-request-deliver')).status,409);
 assert.equal(qty('real-raw'),10);
 db.exec("UPDATE inventory_items SET catalog_item_id='PPA2' WHERE id='real-raw'");
 const delivered=await post(api,{...deliver,materialItemId:'real-raw'},'catalog-request-deliver');
 assert.equal(delivered.status,201,await delivered.clone().text());
 const saved=(await delivered.json()).requests.find(row=>row.id===request.id);
 assert.equal(saved.materialItemId,'real-raw');
 assert.equal(saved.materialLot,'LOT-PPA2-A');
 assert.equal(saved.requestedMaterialCatalogId,'PPA2');
 assert.equal(saved.status,'delivered');
 assert.equal(qty('real-raw'),7);
 assert.equal((await post(api,{...deliver,materialItemId:'real-raw'},'catalog-request-deliver')).status,200);
 assert.equal((await post(api,{...deliver,materialItemId:'blank-lot'},'catalog-request-deliver')).status,409);
 assert.deepEqual(db.prepare("SELECT item_id,quantity,lot_number FROM inventory_movements WHERE movement_type='out'").all().map(row=>[row.item_id,row.quantity,row.lot_number]),[['real-raw',3,'LOT-PPA2-A']]);
});

test('a first count with an unassigned lot cannot be selected or delivered by raw stock ID',async()=>{
 const api=await setup();
 db.exec(`INSERT INTO master_definitions(id,category,code,name) VALUES('MOLD','mold','M1','قالب آزمون'),('MASTER-PPA2','material','PPA2','PPA2');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PPA2','EW061','PPA2','کیلوگرم');
  INSERT INTO warehouse_catalog_assignments(warehouse_id,catalog_item_id) VALUES('raw','PPA2');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
   VALUES('unassigned-opening','raw','PPA2','PPA2','کیلوگرم','',10);
  INSERT INTO inventory_counts(id,count_no,warehouse_id,warehouse_name,count_date,status,created_by_user_id,created_by_name)
   VALUES('opening-count','OPENING-NO','raw','مواد','1405/07/30','approved','tester','آزمون');
  INSERT INTO inventory_count_history(id,count_id,action,detail,created_by_user_id,created_by_name)
   VALUES('opening-history','opening-count','manual_adjustment','{"firstStock":true,"itemId":"unassigned-opening","lotNumber":""}','tester','آزمون');
  INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
   VALUES('opening-movement','count_adjustment_in','raw','unassigned-opening','PPA2','کیلوگرم',10,'','1405/07/30','OPENING-NO','tester','آزمون');`);
 const list=await api.GET(new Request('http://test/api'));
 assert.equal(list.status,200,await list.clone().text());
 const {materials,assignedMaterials}=await list.json();
 assert.ok(materials.some(row=>row.id==='mat'));
 assert.ok(!materials.some(row=>row.id==='unassigned-opening'));
 assert.ok(assignedMaterials.some(row=>row.id==='PPA2'));

 globalThis.__delivery.user={id:'usr-arefnia',displayName:'عامل آزمون تزریق',roleTitle:'سرپرست تزریق'};
 const direct=await post(api,{action:'create',machineCode:'M',moldCode:'M1',materialItemId:'unassigned-opening',requestedKg:5,requestDate:'1405/07/30'});
 assert.equal(direct.status,400,await direct.clone().text());
 globalThis.__delivery.user=warehouseUser;
 const attemptedColor=await post(api,{...payload,colorItemId:'unassigned-opening'});
 assert.equal(attemptedColor.status,400,await attemptedColor.clone().text());
 db.exec("UPDATE injection_material_requests SET material_item_id='unassigned-opening',material_name='PPA2' WHERE id='req'");
 const legacyDelivery=await post(api,{...payload,colorItemId:'',deliveredColorGrams:0});
 assert.equal(legacyDelivery.status,400,await legacyDelivery.clone().text());
 assert.equal(qty('unassigned-opening'),10);
 assert.equal(qty('mat'),10000);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE movement_type='out'").get().n,0);
});

test('actual material kg and color grams persist separately and convert to actual stock units',async()=>{const api=await setup();const res=await post(api);assert.equal(res.status,201,await res.clone().text());assert.equal(qty('mat'),8000);assert.equal(qty('color'),1.75);const r=(await res.json()).requests[0];assert.equal(r.deliveredColorGrams,250);assert.equal(r.colorWeightKg,0.8);assert.equal(r.deliveredColorItemId,'color');assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,2);});
test('paged historical injection delivery request report stays readable',async()=>{
 const api=await setup();
 const response=await api.GET(new Request('http://test/api?report=1'));
 assert.equal(response.status,200,await response.clone().text());
 assert.deepEqual((await response.json()).requests.map(row=>row.requestNo),['REQ']);
});
test('requested and approved 25 kg allow actual 22 kg with one audited movement under concurrent delivery',async()=>{
 const api=await setup();
 db.exec("UPDATE inventory_items SET current_qty=100000,lot_number='LOT-TEST-MATERIAL' WHERE id='mat'; UPDATE injection_material_requests SET requested_kg=25,approved_kg=0,status='requested',material_lot='LOT-TEST-MATERIAL' WHERE id='req'");
 assert.equal((await post(api,{action:'approve',id:'req',approvedKg:25})).status,201);
 const actual={action:'deliver',id:'req',deliveredKg:'۲۲',deliveredColorGrams:'۰',colorItemId:''};
 const results=await Promise.all([post(api,actual,'actual-25-22'),post(api,actual,'actual-25-22')]);
 assert.equal(results.filter(r=>r.status===201).length,1);
 assert.ok(results.every(r=>[200,201,409].includes(r.status)),results.map(r=>r.status).join(','));
 const replay=await post(api,actual,'actual-25-22');
 assert.equal(replay.status,200);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
 const row=(await replay.json()).requests.find(r=>r.id==='req');
 assert.equal(row.requestedKg,25);assert.equal(row.approvedKg,25);assert.equal(row.deliveredKg,22);assert.equal(row.deliveryOriginalKg,22);assert.equal(row.consumedKg,0);assert.equal(row.status,'delivered');
 assert.equal(row.deliveryUserId,warehouseUser.id);assert.equal(row.deliveredByName,warehouseUser.displayName);assert.ok(row.approvedAt);assert.ok(row.deliveredAt);
 assert.equal(qty('mat'),78000);assert.equal(qty('color'),2);
 const movements=db.prepare('SELECT movement_type,warehouse_id,item_id,unit,quantity,lot_number,reference_no,created_by_user_id,created_by_name,created_at FROM inventory_movements').all();
 assert.equal(movements.length,1);const movement=movements[0];
 assert.equal(movement.movement_type,'out');assert.equal(movement.warehouse_id,'raw');assert.equal(movement.item_id,'mat');assert.equal(movement.unit,'گرم');assert.equal(movement.quantity,22000);assert.equal(movement.lot_number,'LOT-TEST-MATERIAL');assert.equal(movement.reference_no,'REQ');assert.equal(movement.created_by_user_id,warehouseUser.id);assert.equal(movement.created_by_name,warehouseUser.displayName);assert.ok(movement.created_at);
});
test('actual 22 kg rejects insufficient stock, approval excess and identity races without partial delivery',async()=>{
 const actual={action:'deliver',id:'req',deliveredKg:22,deliveredColorGrams:0,colorItemId:''};
 for(const scenario of ['shortage','approval','lot-race','unit-race','warehouse-race']){
  const api=await setup();db.exec("UPDATE inventory_items SET current_qty=100000 WHERE id='mat'; UPDATE injection_material_requests SET requested_kg=25,approved_kg=25 WHERE id='req'");
  if(scenario==='shortage')db.exec("UPDATE inventory_items SET current_qty=21000 WHERE id='mat'");
  if(scenario==='approval')db.exec("UPDATE injection_material_requests SET approved_kg=21 WHERE id='req'");
  if(scenario==='lot-race')beforeBatch=()=>db.exec("UPDATE inventory_items SET lot_number='LOT-CHANGED' WHERE id='mat'");
  if(scenario==='unit-race')beforeBatch=()=>db.exec("UPDATE inventory_items SET unit='کیلوگرم' WHERE id='mat'");
  if(scenario==='warehouse-race')beforeBatch=()=>db.exec("UPDATE warehouses SET is_active=0 WHERE id='raw'");
  const response=await post(api,actual);assert.equal(response.status,scenario.endsWith('race')?409:400,scenario);
  assert.equal(qty('mat'),scenario==='shortage'?21000:100000,scenario);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0,scenario);
  const row=db.prepare("SELECT requested_kg,delivered_kg,delivery_original_kg,status FROM injection_material_requests WHERE id='req'").get();
  assert.equal(row.requested_kg,25);assert.equal(row.delivered_kg,0);assert.equal(row.delivery_original_kg,null);assert.equal(row.status,'approved');
 }
});
test('invalid quantities and unresolved or unsupported color stock reject with zero writes',async()=>{for(const p of [{deliveredKg:0},{deliveredKg:'x'},{deliveredColorGrams:-1},{deliveredColorGrams:undefined},{colorItemId:''},{colorItemId:'missing'},{colorItemId:'mat'}]){const api=await setup();assert.equal((await post(api,{...payload,...p})).status,400,JSON.stringify(p));assert.equal(qty('mat'),10000);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);}const api=await setup();db.exec("UPDATE inventory_items SET unit='عدد' WHERE id='color'");assert.equal((await post(api)).status,400);});
test('exact retry replays, changed payload conflicts, existing legacy delivery is preserved',async()=>{const api=await setup();assert.equal((await post(api)).status,201);assert.equal((await post(api)).status,200);assert.equal((await post(api,{...payload,deliveredColorGrams:251})).status,409);assert.equal(qty('color'),1.75);assert.equal((await post(api,payload,'other')).status,409);});
test('zero actual color is explicit and does not invent a stock movement',async()=>{const api=await setup();assert.equal((await post(api,{...payload,deliveredColorGrams:0,colorItemId:''})).status,201);assert.equal(qty('color'),2);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);});
test('stock or request race and downstream movement failure roll back whole delivery',async()=>{for(const race of [()=>db.exec("UPDATE inventory_items SET current_qty=0 WHERE id='color'"),()=>db.exec("UPDATE injection_material_requests SET status='closed' WHERE id='req'")]){const api=await setup();beforeBatch=race;assert.equal((await post(api)).status,409);assert.equal(qty('mat'),10000);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);}const api=await setup();db.exec("CREATE TRIGGER fail_color BEFORE INSERT ON inventory_movements WHEN NEW.item_id='color' BEGIN SELECT RAISE(ABORT,'TEST_COLOR_FAILURE'); END");assert.equal((await post(api)).status,500);assert.equal(qty('mat'),10000);assert.equal(qty('color'),2);assert.equal(db.prepare('SELECT status FROM injection_material_requests').get().status,'approved');});
test('exact decimal mass shifts and remainder preserve the original delivery receipt',async()=>{assert.equal(shiftMass(1.001,3),1001);assert.equal(stockQuantity(250,'kg'),0.25);const api=await setup();await post(api);db.exec('UPDATE injection_material_requests SET consumed_kg=1');assert.equal((await post(api,{action:'return-remainder',id:'req'})).status,201);assert.equal(qty('mat'),9000);assert.equal((await post(api)).status,200);assert.equal(qty('mat'),9000);assert.equal(qty('color'),1.75);});
test('legacy delivery is unknown color and cannot be overwritten; permissions and reads are safe',async()=>{const api=await setup();denied=true;assert.equal((await post(api)).status,403);denied=false;db.exec("UPDATE injection_material_requests SET status='delivered',delivered_kg=3");const before=db.prepare('SELECT total_changes() n').get().n;const response=await api.GET(new Request('http://test/api'));const r=(await response.json()).requests[0];assert.equal(r.deliveredColorGrams,null);assert.equal(r.deliveredKg,3);assert.equal(db.prepare('SELECT total_changes() n').get().n,before);assert.equal((await post(api)).status,409);assert.equal(qty('mat'),10000);});
test('host additive initializer runs twice and keeps legacy request values',async()=>{await setup();const local=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&f<'0082').sort())local.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));local.exec("INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,delivered_kg,status,requested_by_user_id,requested_by_name) VALUES('legacy','old','','','','',4,3,'delivered','','')");const server=readFileSync(new URL('deployment/node-host/server.mjs',root),'utf8');const source=server.slice(server.indexOf(' const injectionColumns='),server.indexOf('\n}).immediate();',server.indexOf(' const injectionColumns=')));const apply=new Function('DB',source);apply({database:local});apply({database:local});const r=local.prepare('SELECT * FROM injection_material_requests').get();assert.equal(r.delivered_kg,3);assert.equal(r.delivered_color_grams,null);local.close();});
test('explicit material-request grant works across titles; inherited forms alone and missing raw custody fail closed',async()=>{
 const api=await setup(),session=globalThis.__delivery;
 session.user={...warehouseUser,id:'test-explicit',roleTitle:'کارمند اداری'};session.manager=false;session.custody=false;
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('test-explicit','fixture','آزمون','کارمند اداری'); INSERT INTO master_definitions(id,category,code,name,is_active) VALUES('mold-test','mold','M1','قالب آزمون',1)");
 const create={action:'create',machineCode:'M',moldCode:'M1',materialItemId:'mat',requestedKg:2};
 assert.equal((await post(api,create)).status,403);
 db.exec("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('test-explicit','warehouse:injection',1,1,0,0,'test-explicit')");
 const granted=await post(api,create);assert.equal(granted.status,201,await granted.clone().text());
 assert.deepEqual((await granted.json()).capabilities,{canCreate:true,canApprove:false,canReturn:false,canVoid:false});
 assert.equal((await post(api)).status,403);assert.equal(qty('mat'),10000);
 session.custody=true;session.deniedGrants.add('warehouse:edit');
 const flags=(await (await api.GET(new Request('http://test/api'))).json()).capabilities;
 assert.deepEqual(flags,{canCreate:true,canApprove:true,canReturn:false,canVoid:false});
 assert.equal((await post(api)).status,201);assert.equal(qty('mat'),8000);
 assert.equal((await post(api,{action:'return-remainder',id:'req'})).status,403);assert.equal(qty('mat'),8000);
});

test('new material request derives color percent from Persian gram input and preserves existing kg rows', async () => {
  const api = await setup();
  db.exec("INSERT INTO master_definitions(id,category,code,name,is_active) VALUES('mold-test','mold','M1','قالب آزمون',1)");
  const create = {action:'create', machineCode:'M', moldCode:'M1', materialItemId:'mat', requestedKg:'۵'};
  const response = await post(api, {...create, colorType:'نرم‌کننده', colorWeightGrams:'۱۲۵٫۵', colorWeightKg:99, colorPercent:99});
  assert.equal(response.status, 201, await response.clone().text());
  const saved = db.prepare("SELECT color_type AS type,color_weight_kg AS kg,color_percent AS percent FROM injection_material_requests WHERE id<>'req'").get();
  assert.equal(saved.type, 'نرم‌کننده');
  assert.equal(saved.kg, 0.1255);
  assert.ok(Math.abs(saved.percent - 2.51) < 1e-12);
  const prior = db.prepare("SELECT color_weight_kg AS kg FROM injection_material_requests WHERE id='req'").get();
  assert.equal(prior.kg, 0.8);
  assert.equal((await post(api, {...create, colorWeightKg:0.2, colorPercent:7})).status, 201);
  assert.equal(db.prepare('SELECT color_percent AS n FROM injection_material_requests WHERE color_weight_kg=0.2').get().n, 7);
  assert.equal(qty('color'), 2);
});

test('softener grams are independent of color and legacy requests remain unspecified', async () => {
  const api=await setup();
  db.exec("INSERT INTO master_definitions(id,category,code,name,is_active) VALUES('mold-test','mold','M1','قالب آزمون',1)");
  const create={action:'create',machineCode:'M',moldCode:'M1',materialItemId:'mat',requestedKg:'۵',colorType:'پیگمنت',colorWeightGrams:'۲۵',softenerWeightGrams:'۱۲۵٫۵'};
  const response=await post(api,create);assert.equal(response.status,201,await response.clone().text());
  const rows=(await response.json()).requests,saved=rows.find(x=>x.id!=='req'),legacy=rows.find(x=>x.id==='req');
  assert.equal(saved.colorType,'پیگمنت');assert.equal(saved.colorWeightKg,0.025);assert.equal(saved.softenerWeightGrams,125.5);assert.equal(legacy.softenerWeightGrams,null);
  assert.equal(qty('mat'),10000);assert.equal(qty('color'),2);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
  for(const invalid of ['-1','abc',true,null,'1e400'])assert.equal((await post(api,{...create,softenerWeightGrams:invalid})).status,400,String(invalid));
});

test('new gram input rejects invalid values before writes and accepts an optional blank', async () => {
  const api = await setup();
  db.exec("INSERT INTO master_definitions(id,category,code,name,is_active) VALUES('mold-test','mold','M1','قالب آزمون',1)");
  const create = {action:'create', machineCode:'M', moldCode:'M1', materialItemId:'mat', requestedKg:5};
  const before = db.prepare('SELECT total_changes() AS n').get().n;
  for (const invalid of ['-1', 'نامعتبر', true, null, '1e400']) {
    const response = await post(api, {...create, colorWeightGrams:invalid});
    assert.equal(response.status, 400, String(invalid));
  }
  assert.equal(db.prepare('SELECT total_changes() AS n').get().n, before);
  assert.equal((await post(api, {...create, colorWeightGrams:''})).status, 201);
  const saved = db.prepare("SELECT color_weight_kg AS kg,color_percent AS percent FROM injection_material_requests WHERE id<>'req'").get();
  assert.equal(saved.kg, 0);
  assert.equal(saved.percent, 0);
});

async function setupReportReturn(){
 const api=await setup();
 db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','EA','مواد','گرم')");
 db.exec("UPDATE inventory_items SET catalog_item_id='C',lot_number='LOT1' WHERE id='mat';UPDATE injection_material_requests SET material_lot='LOT1' WHERE id='req'");
 assert.equal((await post(api,{...payload,deliveredColorGrams:0,colorItemId:''})).status,201);
 db.exec(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,material_name,injection_material_request_id,created_by_user_id,created_by_name) VALUES('REPORT','injection','','','','قطعه','1405/08/17','مواد','req','operator','اپراتور');
 INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('REPORT','production','{"injection":{"returnedMaterialKg":0.25,"returnDeclarationVersion":1,"returnMaterialCatalogId":"C"}}');`);
 return api;
}
test('warehouse confirmation of report return preserves the source and Lot and moves its real mass once',async()=>{
 const api=await setupReportReturn();
 const command={action:'confirm-report-return',reportId:'REPORT',materialRequestId:'req',returnedKg:'۰٫۲۵'};
 const key=crypto.randomUUID();
 globalThis.__delivery.custody=false;
 assert.equal((await post(api,command,key)).status,403);
 globalThis.__delivery.custody=true;
 globalThis.__delivery.deniedGrants.add('warehouse:injection:edit');
 assert.equal((await post(api,{...command,returnedKg:'0.3'},key)).status,409);
 beforeBatch=()=>db.exec("UPDATE injection_material_requests SET consumed_kg=2 WHERE id='req'");
 assert.equal((await post(api,command,key)).status,409);
 assert.equal(qty('mat'),8000);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE movement_type='return'").get().n,0);
 db.exec("UPDATE injection_material_requests SET consumed_kg=0 WHERE id='req'");
 const first=await post(api,command,key);
 assert.equal(first.status,201,await first.clone().text());
 assert.deepEqual({...db.prepare("SELECT delivered_kg,consumed_kg,delivery_original_kg,status FROM injection_material_requests WHERE id='req'").get()},{delivered_kg:1.75,consumed_kg:0,delivery_original_kg:2,status:'delivered'});
 assert.equal(qty('mat'),8250);
 const move=()=>db.prepare("SELECT quantity,lot_number,reference_no FROM inventory_movements WHERE movement_type='return'").all();
 assert.deepEqual(move().map(x=>({...x})),[{quantity:250,lot_number:'LOT1',reference_no:'REQ'}]);
 assert.equal((await post(api,command,key)).status,200);
 assert.equal((await post(api,command,crypto.randomUUID())).status,409);
 assert.equal(qty('mat'),8250);assert.equal(move().length,1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='confirm_report_return' AND entity_id='REPORT'").get().n,1);
});
test('a known-Lot report return after month closing shares the balance with direct returns',async()=>{
 const api=await setupReportReturn();
 const original=db.prepare("SELECT * FROM injection_material_requests WHERE id='req'").get();
 db.exec(`INSERT INTO monthly_closings(id,close_no,plan_month,status,snapshot_json,closed_by_user_id,closed_by_name)
  VALUES('CLOSE','CLOSE','مهر 1405','closed','{}','tester','آزمون');`);
 const reported={action:'confirm-report-return',reportId:'REPORT',materialRequestId:'req',returnedKg:0.25};
 const key=crypto.randomUUID();
 const result=await post(api,reported,key);
 assert.equal(result.status,201,await result.clone().text());
 assert.equal((await result.json()).requests[0].deliveredKg,1.75);
 assert.equal((await post(api,reported,key)).status,200);
 assert.equal((await post(api,{action:'return-remainder',id:'req',returnedKg:2},crypto.randomUUID())).status,409);
 const remainder=await post(api,{action:'return-remainder',id:'req',returnedKg:1.75},crypto.randomUUID());
 assert.equal(remainder.status,201,await remainder.clone().text());
 assert.deepEqual(db.prepare("SELECT * FROM injection_material_requests WHERE id='req'").get(),original);
 assert.equal((await remainder.json()).requests[0].status,'closed');
 assert.equal(qty('mat'),10000);
 const moves=db.prepare("SELECT quantity,unit,lot_number,reference_no FROM inventory_movements WHERE movement_type='return' ORDER BY rowid").all();
 assert.deepEqual(moves.map(m=>[m.quantity,m.unit,m.lot_number,m.reference_no]),[[250,'گرم','LOT1','REQ'],[1750,'گرم','LOT1','REQ']]);
});

test('approval-only warehouse corrects actual return with reason and one immutable movement',async()=>{
 const api=await setupReportReturn();
 const original=db.prepare("SELECT details_json FROM record_operation_details WHERE record_id='REPORT'").get().details_json;
 const command={action:'confirm-report-return',reportId:'REPORT',materialRequestId:'req',returnedKg:'۰٫۲۰',correctionReason:'  وزن ثبت‌شده پس از توزین  '};
 globalThis.__delivery.deniedGrants.add('warehouse:injection:approve');
 assert.equal((await post(api,command,crypto.randomUUID())).status,403);
 globalThis.__delivery.deniedGrants.delete('warehouse:injection:approve');
 globalThis.__delivery.deniedGrants.add('warehouse:injection:edit');
 for(const correctionReason of [undefined,'   '])assert.equal((await post(api,{...command,correctionReason},crypto.randomUUID())).status,409);
 for(const correctionReason of [{},'x'.repeat(1001)])assert.equal((await post(api,{...command,correctionReason},crypto.randomUUID())).status,400);
 assert.equal((await post(api,{...command,returnedKg:[0.2]},crypto.randomUUID())).status,400);
 assert.equal((await post(api,{...command,returnedKg:2.01},crypto.randomUUID())).status,409);
 db.exec("UPDATE injection_material_requests SET delivered_kg=1000000000,delivery_original_kg=1000000000 WHERE id='req'");
 assert.equal((await post(api,{...command,returnedKg:'0.00000001'},crypto.randomUUID())).status,409);
 assert.equal(db.prepare("SELECT delivered_kg FROM injection_material_requests WHERE id='req'").get().delivered_kg,1000000000);
 assert.equal(qty('mat'),8000);
 db.exec("UPDATE injection_material_requests SET delivered_kg=2,delivery_original_kg=2 WHERE id='req'");
 db.exec("UPDATE inventory_items SET lot_number='OTHER-LOT' WHERE id='mat'");
 assert.equal((await post(api,command,crypto.randomUUID())).status,409);
 db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('OTHER','OTHER','مادهٔ دیگر','گرم'); UPDATE inventory_items SET lot_number='LOT1',catalog_item_id='OTHER' WHERE id='mat'");
 assert.equal((await post(api,command,crypto.randomUUID())).status,409);
 db.exec("UPDATE inventory_items SET catalog_item_id='C' WHERE id='mat'; UPDATE injection_material_requests SET consumed_kg=1.8 WHERE id='req'");
 db.exec(`CREATE TRIGGER deny_return_audit BEFORE INSERT ON audit_events WHEN NEW.id='INJECTION-REPORT-RETURN-REPORT'
  BEGIN SELECT RAISE(ABORT,'synthetic return audit failure'); END;`);
 assert.equal((await post(api,command,crypto.randomUUID())).status,500);
 assert.equal(db.prepare("SELECT delivered_kg FROM injection_material_requests WHERE id='req'").get().delivered_kg,2);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE movement_type='return'").get().n,0);
 assert.equal(qty('mat'),8000);
 db.exec('DROP TRIGGER deny_return_audit');
 const keys=[crypto.randomUUID(),crypto.randomUUID()];
 const concurrent=await Promise.all(keys.map(key=>post(api,command,key)));
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409]);
 const key=keys[concurrent.findIndex(r=>r.status===201)];
 const audit=db.prepare("SELECT * FROM audit_events WHERE action='confirm_report_return' AND entity_id='REPORT'").get();
 const after=JSON.parse(audit.after_data),before=JSON.parse(audit.before_data);
 assert.equal(audit.created_by_user_id,warehouseUser.id);
 assert.equal(audit.created_by_name,warehouseUser.displayName);
 assert.ok(audit.created_at);
 assert.equal(before.declaredKg,0.25);
 assert.deepEqual([after.declaredKg,after.actualKg,after.correctionReason,after.lot],[0.25,0.2,'وزن ثبت‌شده پس از توزین','LOT1']);
 assert.equal(qty('mat'),8200);
 assert.deepEqual({...db.prepare("SELECT delivered_kg,consumed_kg,delivery_original_kg,status FROM injection_material_requests WHERE id='req'").get()},{delivered_kg:1.8,consumed_kg:1.8,delivery_original_kg:2,status:'closed'});
 const movements=db.prepare("SELECT id,quantity,lot_number,reference_no FROM inventory_movements WHERE movement_type='return'").all();
 assert.deepEqual(movements.map(x=>({...x})),[{id:after.movementId,quantity:200,lot_number:'LOT1',reference_no:'REQ'}]);
 assert.equal(db.prepare("SELECT details_json FROM record_operation_details WHERE record_id='REPORT'").get().details_json,original);
 assert.equal((await post(api,command,key)).status,200);
 assert.equal((await post(api,{...command,correctionReason:'علت دیگر'},key)).status,409);
 assert.equal((await post(api,command,crypto.randomUUID())).status,409);
 globalThis.__delivery.custody=false;
 assert.equal((await post(api,command,key)).status,403);
 assert.equal(qty('mat'),8200);
});

async function setupPooledReportReturn(){
 const api=await setupReportReturn();
 db.exec(`UPDATE injection_material_requests SET delivered_at='2026-11-01 10:00:00' WHERE id='req';
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,catalog_item_id,lot_number) VALUES('mat-b','raw','مواد','گرم',9000,'C','LOT2');
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,material_lot,requested_kg,approved_kg,status,requested_by_user_id,requested_by_name,delivered_kg,delivery_original_kg,delivered_at)
 VALUES('req-b','REQ-B','1405/08/15','M','mat-b','مواد','LOT2',2,2,'delivered','u','متقاضی',2,2,'2026-11-03 10:00:00')`);
 return api;
}
test('unlotted aggregate injection return makes one physical receipt and books two deliveries separately',async()=>{
 const api=await setupPooledReportReturn();
 const request={action:'confirm-report-return',returnMode:'unknown-lot',reportId:'REPORT',returnedKg:'۳',correctionReason:'وزن واقعی برگشت تجمعی'};
 const key=crypto.randomUUID(),before=db.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get('REPORT').details_json;
 assert.equal((await post(api,{...request,materialRequestId:'req'},crypto.randomUUID())).status,400);
 globalThis.__delivery.custody=false;
 assert.equal((await post(api,request,crypto.randomUUID())).status,403);
 globalThis.__delivery.custody=true;
 db.exec("UPDATE injection_material_requests SET delivered_at='2099-01-01 10:00:00' WHERE id='req-b'");
 assert.equal((await post(api,request,crypto.randomUUID())).status,409);
 db.exec("UPDATE injection_material_requests SET delivered_at='2026-11-03 10:00:00' WHERE id='req-b'");
 beforeBatch=()=>db.exec("UPDATE injection_material_requests SET consumed_kg=0.5 WHERE id='req-b'");
 assert.equal((await post(api,request,crypto.randomUUID())).status,409);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE movement_type='return'").get().n,0);
 assert.equal(db.prepare("SELECT delivered_kg FROM injection_material_requests WHERE id='req'").get().delivered_kg,2);
 assert.equal(db.prepare("SELECT consumed_kg FROM injection_material_requests WHERE id='req-b'").get().consumed_kg,0.5);
 db.exec("UPDATE injection_material_requests SET consumed_kg=0 WHERE id='req-b'");
 const first=await post(api,request,key);
 assert.equal(first.status,201,await first.clone().text());
 assert.equal((await post(api,request,key)).status,200);
 assert.equal((await post(api,request,crypto.randomUUID())).status,409);
 assert.deepEqual([qty('mat'),qty('mat-b')],[8000,9000]);
 assert.deepEqual(db.prepare('SELECT delivered_kg FROM injection_material_requests ORDER BY id').all().map(row=>row.delivered_kg),[0,1]);
 const move=db.prepare("SELECT * FROM inventory_movements WHERE movement_type='return'").all();
 assert.equal(move.length,1);
 assert.deepEqual([move[0].quantity,move[0].lot_number,move[0].supplier],[3000,'','']);
 const origin=db.prepare('SELECT item_id,return_audit_id FROM injection_return_stock_origins').get();
 assert.equal(origin.item_id,move[0].item_id);
 assert.throws(()=>db.prepare("UPDATE inventory_items SET lot_number='FAKE' WHERE id=?").run(origin.item_id),/INJECTION_RETURN_PHYSICAL_IDENTITY/);
 db.prepare(`INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,material_lot,requested_kg,approved_kg,status,requested_by_user_id,requested_by_name)
 VALUES('tiny','TINY','1405/08/17','M',?,'مواد','',1,1,'approved','u','متقاضی')`).run(origin.item_id);
 const itemBefore=qty(origin.item_id);
 assert.equal((await post(api,{...payload,id:'tiny',deliveredKg:'0.000000000000000001',deliveredColorGrams:0,colorItemId:''},crypto.randomUUID())).status,400);
 assert.equal(qty(origin.item_id),itemBefore);
 assert.equal(db.prepare("SELECT status FROM injection_material_requests WHERE id='tiny'").get().status,'approved');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE reference_no='TINY'").get().n,0);
 beforeBatch=()=>db.prepare('UPDATE inventory_items SET current_qty=current_qty+1 WHERE id=?').run(origin.item_id);
 assert.equal((await post(api,{...payload,id:'tiny',deliveredKg:1,deliveredColorGrams:0,colorItemId:''},crypto.randomUUID())).status,409);
 assert.equal(qty(origin.item_id),itemBefore+1);
 assert.equal(db.prepare("SELECT status FROM injection_material_requests WHERE id='tiny'").get().status,'approved');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE reference_no='TINY'").get().n,0);
 const audit=JSON.parse(db.prepare('SELECT after_data FROM audit_events WHERE id=?').get(origin.return_audit_id).after_data);
 assert.equal(audit.physicalLotStatus,'unknown');
 assert.equal(audit.physicalStockItemId,origin.item_id);
 assert.deepEqual(audit.settlements.map(line=>[line.requestId,line.bookKg]),[['req',2],['req-b',1]]);
 assert.equal(db.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get('REPORT').details_json,before);
 db.prepare(`INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,material_lot,requested_kg,approved_kg,status,requested_by_user_id,requested_by_name,delivered_kg,delivery_original_kg,delivered_at)
 VALUES('reissued','REISSUED','1405/08/17','M',?,'مواد','',1,1,'delivered','u','متقاضی',1,1,'2026-11-05 10:00:00')`).run(origin.item_id);
 db.exec(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,material_name,injection_material_request_id,created_by_user_id,created_by_name)
 VALUES('REISSUED-REPORT','injection','','','','قطعه','1405/08/17','مواد','reissued','operator','اپراتور');
 INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('REISSUED-REPORT','production','{"injection":{"returnedMaterialKg":0.5,"returnDeclarationVersion":1,"returnMaterialCatalogId":"C"}}');`);
 const again={action:'confirm-report-return',reportId:'REISSUED-REPORT',returnedKg:0.5};
 assert.equal((await post(api,{...again,materialRequestId:'req-b'},crypto.randomUUID())).status,409);
 const q=await api.GET(new Request('http://test/api'));
 assert.equal((await q.json()).returnDeclarations.find(row=>row.id==='REISSUED-REPORT').requiresUnknownLot,true);
 assert.equal((await post(api,{...again,returnMode:'unknown-lot'},crypto.randomUUID())).status,201);
 assert.equal(db.prepare("SELECT delivered_kg FROM injection_material_requests WHERE id='req-b'").get().delivered_kg,1);
 assert.equal(db.prepare("SELECT delivered_kg FROM injection_material_requests WHERE id='reissued'").get().delivered_kg,0.5);
});
test('aggregate injection return cannot settle against a different linked program for the same material',async()=>{
 const api=await setupPooledReportReturn();
 db.exec(`INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,announced_by_user_id,announced_by_name)
 VALUES('P1','هفته','قطعه',10,'p','برنامه‌ریز'),('P2','هفته','قطعه',10,'p','برنامه‌ریز');
 INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name)
 VALUES('req','P1','p','برنامه‌ریز'),('req-b','P2','p','برنامه‌ریز');
 INSERT INTO injection_workflow_program_links(workflow_record_id,program_row_id,created_by_user_id,created_by_name)
 VALUES('REPORT','P1','p','برنامه‌ریز')`);
 const request={action:'confirm-report-return',returnMode:'unknown-lot',reportId:'REPORT',returnedKg:3,correctionReason:'مقدار واقعی برگشت'};
 assert.equal((await post(api,request,crypto.randomUUID())).status,409);
 assert.deepEqual(db.prepare('SELECT delivered_kg FROM injection_material_requests ORDER BY id').all().map(row=>row.delivered_kg),[2,2]);
 const success=await post(api,{...request,returnedKg:2},crypto.randomUUID());
 assert.equal(success.status,201,await success.clone().text());
 assert.deepEqual(db.prepare('SELECT delivered_kg FROM injection_material_requests ORDER BY id').all().map(row=>row.delivered_kg),[0,2]);
});

function addSoftenerStock() {
 db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('softener-cat','EM030','نرم کننده آزمون','کیلوگرم');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number)
 VALUES('softener','raw','softener-cat','نرم کننده آزمون','کیلوگرم',1.5,'S1');
 UPDATE injection_material_requests SET softener_weight_grams=140 WHERE id='req';`);
}
test('delivery tracks actual softener grams independently, converts quantity and replays the original receipt',async()=>{
 const api=await setup();addSoftenerStock();
 const data=await (await api.GET(new Request('http://test/api'))).json();
 assert.equal(data.materials.find(x=>x.id==='softener').isSoftener,1);
 assert.equal(data.materials.find(x=>x.id==='color').isSoftener,0);
 assert.equal((await post(api,payload)).status,400);
 const deliver={...payload,deliveredSoftenerGrams:'۱۲۵٫۵',softenerItemId:'softener'};
 const response=await post(api,deliver);assert.equal(response.status,201,await response.clone().text());
 const row=(await response.json()).requests[0];
 assert.deepEqual([row.softenerWeightGrams,row.deliveredSoftenerGrams,row.deliveredSoftenerItemId,row.deliveredSoftenerName,row.deliveredSoftenerLot],[140,125.5,'softener','نرم کننده آزمون','S1']);
 assert.equal(qty('softener'),1.3745);
 assert.deepEqual({...db.prepare("SELECT quantity,unit,lot_number FROM inventory_movements WHERE item_id='softener'").get()},{quantity:.1255,unit:'کیلوگرم',lot_number:'S1'});
 assert.equal((await post(api,deliver)).status,200);assert.equal((await post(api,{...deliver,deliveredSoftenerGrams:'10'})).status,409);
 assert.equal((await post(api,payload)).status,409);assert.equal(qty('softener'),1.3745);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,3);
});
test('zero is explicit, old deliveries remain unknown, and invalid/insufficient softener cannot consume other inputs',async()=>{
 const api=await setup();addSoftenerStock();
 for(const patch of [{deliveredSoftenerGrams:10,softenerItemId:'mat'}, {deliveredSoftenerGrams:10,softenerItemId:'color'}, {deliveredSoftenerGrams:2000,softenerItemId:'softener'}, {deliveredSoftenerGrams:10}, {deliveredSoftenerGrams:0,softenerItemId:'softener'}])
   assert.equal((await post(api,{...payload,...patch})).status,400);
 db.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='softener-cat'");
 assert.equal((await post(api,{...payload,deliveredSoftenerGrams:10,softenerItemId:'softener'})).status,400);
 assert.equal(qty('mat'),10000);assert.equal(qty('softener'),1.5);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 const response=await post(api,{...payload,deliveredSoftenerGrams:0});assert.equal(response.status,201);
 assert.equal((await response.json()).requests[0].deliveredSoftenerGrams,0);
 assert.equal((await post(api,{...payload,deliveredSoftenerGrams:0})).status,200);
 assert.equal(qty('softener'),1.5);
});

const owner={...warehouseUser,roleTitle:'ممیز جامع سامانه',permissions:[{viewId:'admin',canView:true},{viewId:'admin:system-owner',canView:true}]};
test('voiding an undelivered injection issue restores precisely the original stock rows and keeps all evidence',async()=>{
 const api=await setup();assert.equal((await post(api)).status,201);
 globalThis.__delivery.user=owner;
 const body={action:'void-delivery',id:'req',reason:'مواد و رنگ تحویل نشده‌اند'};
 const res=await post(api,body);assert.equal(res.status,201,await res.clone().text());
 const request=db.prepare("SELECT status,delivered_kg,delivery_original_kg FROM injection_material_requests WHERE id='req'").get();
 assert.deepEqual({...request},{status:'cancelled',delivered_kg:0,delivery_original_kg:2});
 assert.equal(qty('mat'),10000);assert.equal(qty('color'),2);
 const audit=db.prepare("SELECT * FROM audit_events WHERE action='void-delivery'").get();
 assert.equal(audit.summary,body.reason);assert.equal(audit.created_by_user_id,warehouseUser.id);
 for(const line of JSON.parse(audit.before_data).lines){
  const source=db.prepare('SELECT * FROM inventory_movements WHERE id=?').get(line.movementId);
  const reversal=db.prepare('SELECT * FROM inventory_movements WHERE id=?').get('MOV-VOID-'+line.movementId);
  for(const key of ['warehouse_id','item_id','quantity','unit','reference_no','lot_number'])assert.equal(source[key],reversal[key]);
 }
 assert.equal((await post(api)).status,409);assert.equal((await post(api,body)).status,200);assert.equal((await post(api,{...body,reason:'توضیح دیگر'})).status,409);
 assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,4);
});
test('delivery void refuses missing authority, evidence, consumption and concurrent changes without any partial reversal',async()=>{
 for(const scenario of ['access','custody','reason','missing-color','extra','linked-program','consumed','concurrent-lot','audit-failure']){
  const api=await setup();assert.equal((await post(api)).status,201);
  if(scenario!=='access')globalThis.__delivery.user=owner;
  if(scenario==='custody')globalThis.__delivery.custody=false;
  if(scenario==='missing-color')db.exec("DELETE FROM inventory_movements WHERE item_id='color'");
  if(scenario==='extra')db.exec("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,requester_name,deliverer_name,keeper_name,reference_no,notes,created_by_user_id,created_by_name,created_at) SELECT 'extra',movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,requester_name,deliverer_name,keeper_name,reference_no,notes,created_by_user_id,created_by_name,created_at FROM inventory_movements LIMIT 1");
  if(scenario==='linked-program')beforeBatch=()=>db.exec("INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,announced_by_user_id,announced_by_name) VALUES('fixture-program','w','fixture',1,'tester','آزمون'); INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES('req','fixture-program','tester','آزمون');");
  if(scenario==='consumed')beforeBatch=()=>db.exec("UPDATE injection_material_requests SET consumed_kg=0.01");
  if(scenario==='concurrent-lot')beforeBatch=()=>db.exec("UPDATE inventory_items SET lot_number='changed' WHERE id='color'");
  if(scenario==='audit-failure')db.exec("CREATE TRIGGER fail_void_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'simulated'); END");
  const res=await post(api,{action:'void-delivery',id:'req',reason:scenario==='reason'?'':'ثبت آزمایشی'});
  assert.ok(res.status>=400,scenario);assert.equal(qty('mat'),8000,scenario);assert.equal(qty('color'),1.75,scenario);
  assert.equal(db.prepare("SELECT count(*) n FROM inventory_movements WHERE movement_type='return'").get().n,0);
 }
});

test('voiding a three-line issue retains and reverses its softener movement and original receipt',async()=>{
 const api=await setup();addSoftenerStock();
 const delivery=await post(api,{...payload,deliveredSoftenerGrams:125.5,softenerItemId:'softener'});
 assert.equal(delivery.status,201,await delivery.clone().text());assert.equal(qty('softener'),1.3745);
 globalThis.__delivery.user=owner;
 const res=await post(api,{action:'void-delivery',id:'req',reason:'هیچ‌کدام تحویل نشده'});
 assert.equal(res.status,201,await res.clone().text());assert.equal(qty('softener'),1.5);assert.equal(qty('color'),2);assert.equal(qty('mat'),10000);
 assert.equal(db.prepare('SELECT grams FROM injection_softener_deliveries').get().grams,125.5);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE movement_type='return'").get().n,3);
});
