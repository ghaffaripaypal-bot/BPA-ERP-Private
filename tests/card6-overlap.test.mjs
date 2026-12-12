import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');let db,actor,denied='',beforeCommit,beforeCoverageRead,batchTail=Promise.resolve();
const adapter={prepare(sql){let args=[];return{sql,bind(...v){args=v;return this},async first(){return db.prepare(sql).get(...args)||null},async all(){if(beforeCoverageRead&&sql.includes('SELECT c.catalog_item_id,c.unit,c.order_id,c.line_id,c.active')){const f=beforeCoverageRead;beforeCoverageRead=null;await f();}return{results:db.prepare(sql).all(...args)}},async run(){return db.prepare(sql).run(...args)}}},async batch(ss){const prior=batchTail;let release;batchTail=new Promise(r=>{release=r});await prior;try{if(beforeCommit&&ss.some(s=>s.sql.includes('INSERT INTO operation_requests'))){let f=beforeCommit;beforeCommit=null;f()}db.exec('BEGIN');try{let out=[];for(const s of ss)out.push(await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run()));db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}finally{release()}}};
globalThis.__shortagePurchase={adapter,get actor(){return actor},allow:(v,a)=>`${v}:${a}`!==denied};
const auth=data(`export const requireSessionUser=async()=>{if(!globalThis.__shortagePurchase.actor)throw Error('AUTH_REQUIRED');return globalThis.__shortagePurchase.actor};export const hasRolePermission=async(u,v,a)=>globalThis.__shortagePurchase.allow(v,a);export const requireRolePermission=async(u,v,a)=>{if(!globalThis.__shortagePurchase.allow(v,a))throw Error('ROLE_PERMISSION_DENIED')};export const permissionsForUser=async u=>u.id==='usr-milad-zamani'?[{viewId:'purchase',canView:1},{viewId:'purchase:decision',canView:1}]:[];export const canCreatePurchaseRequest=()=>true;export const isProductionManager=u=>u.id==='usr-milad-zamani'||u.roleTitle.includes('مدیر تولید');export const isProductionPlanner=isProductionManager;export const isPurchaser=u=>u.id==='usr-saghian';export const isPurchaseWarehouseReceiver=u=>u.id==='usr-ghavamzadeh';`);
const scope=data(ts.transpileModule(readFileSync(new URL('db/purchase-access.ts',root),'utf8').replace("'./auth'",JSON.stringify(auth)),{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText);
async function load(path){let s=readFileSync(new URL(path,root),'utf8').replace(/(['"])cloudflare:workers\1/,JSON.stringify(data('export const env={}'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/auth\1/,JSON.stringify(auth)).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/purchase-access\1/,JSON.stringify(scope)).replace(/(['"])\.\.\/\.\.\/\.\.\/db(?:\/runtime-schema)?\1/,JSON.stringify(data('export const getD1=()=>globalThis.__shortagePurchase.adapter;export const getRuntimeD1=getD1;export const runtimeSchemaErrorMessage=()=>null;'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/files\1/,JSON.stringify(data('export const storePrivateAttachment=async(c,n,t,d)=>d;'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/sms\1/,JSON.stringify(data('export const sendWorkflowSms=async()=>({sent:false});export const workflowSmsDateTime=()=>"test";'))).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL(path,root)).href));return import(data(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText))}
// Explicit test-only authenticated actor; no session or original data is used.
const api=await load('app/api/purchase-requests/route.ts');
const post=(payload,key=crypto.randomUUID())=>api.POST(new Request('http://localhost/api/purchase-requests',{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(payload)}));
const stored=id=>JSON.parse(db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(id).items);
const linked=(items,key)=>post({action:'create',sourceType:'production_shortage',items},key);
const docFrom=async r=>{assert.equal(r.status,201,await r.clone().text());return (await r.json()).purchaseRequest};
let ctx; const mod=data,moduleUrl=data;
globalThis.__supplyInjection={get db(){return ctx.db;},get user(){return ctx.user;}};
async function loadInjection(path='app/api/injection-weekly-plans/route.ts'){let s=readFileSync(new URL(path,root),'utf8');s=s.replaceAll('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__supplyInjection.db;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(mod('export const getRuntimeD1=()=>globalThis.__supplyInjection.db;'))).replaceAll('"../../../db/auth"',JSON.stringify(mod(`export const requireSessionUser=async()=>globalThis.__supplyInjection.user;export const requireRolePermission=async(u,v,a='view')=>{if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED');};export const hasRolePermission=async(u,v,a='view')=>!u.accessResolved||!!u.permissions?.find(row=>row.viewId===v)?.['can'+a[0].toUpperCase()+a.slice(1)];export const isProductionManager=u=>u.id==='usr-milad-zamani';`)));s=s.replaceAll('"../../../db/warehouse-access"',JSON.stringify(mod('export const warehouseActionScope=async()=>false;')));s=s.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL('app/api/injection-weekly-plans/route.ts',root)).href));return import(mod(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
const body=()=>({action:'create-batch',saveDraft:true,weekLabel:'پیش‌نویس کسری',machineCode:'دستگاه آزمون',lines:[{sourceOrderId:'O1',sourceCatalogItemId:'C',expectedBomRevisionId:'R1',expectedShortage:80,startDate:'1405/08/01',endDate:'1405/08/03',moldCode:'TM01',targetCount:80,materialName:'ABS'}]});
const draft=(handler,p,key=crypto.randomUUID())=>handler.POST(new Request('http://test/api/injection-weekly-plans',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(p)}));
import {setup} from './helpers/production-supply-db.mjs';import{readInjectionSupplyCoverage}from'../app/lib/injection-supply.mjs';
const runtimeSchemaExport='export {runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';';
globalThis.__supplyApi={get db(){return ctx.db;},get user(){return ctx.user;},permission(u,view,action){if(ctx.denied||(!['usr-abdoli','usr-milad-zamani'].includes(u.id)&&action!=='view'))throw Error('ROLE_PERMISSION_DENIED');}};
async function loadMRP(path){let s=readFileSync(new URL(path,root),'utf8');s=s.replace("'../../../db/purchase-access'",JSON.stringify(moduleUrl('export const purchaseReadScope=async()=>({sql:"0",args:[]});')));s=s.replaceAll('"../../../db"',JSON.stringify(moduleUrl('export const getD1=()=>globalThis.__supplyApi.db;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(moduleUrl(runtimeSchemaExport+'export const getRuntimeD1=()=>globalThis.__supplyApi.db;'))).replaceAll('"../../../db/auth"',JSON.stringify(moduleUrl(`export const requireSessionUser=async()=>{const u=globalThis.__supplyApi.user;if(!u)throw Error('AUTH_REQUIRED');return u;};export const requireRolePermission=async(u,v,a)=>globalThis.__supplyApi.permission(u,v,a);export const hasRolePermission=async()=>false;export const isProductionPlanner=u=>['usr-abdoli','usr-milad-zamani'].includes(u.id);export const isProductionManager=u=>u.id==='usr-milad-zamani';`)));s=s.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL(path,root)).href));return import(moduleUrl(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
function fixture(itemCode='ET-REAL'){ctx?.sql.close();ctx={...setup({itemCode}),user:{id:'usr-abdoli',displayName:'عبدلی',roleTitle:'برنامه‌ریزی PPC',permissions:[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}]},denied:false};ctx.sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-yazdan','supply-yazdan','یزدان','سرپرست تولید');INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/08','تروکار 10 دوقلو',1000,'1405/08/01','1405/08/30','usr-milad-zamani','مدیر');`);}
 const independent=`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
 ('C2','ET015','آپرکپ ۱۰','عدد'),('BOX','EO065','کارتن تروکار سایز 10/12 قدیم','عدد');
 INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES
 ('INDEP-INJ','R2','آپرکپ ۱۰','ET015','عدد','1'),('INDEP-BOX','R2','کارتن تروکار سایز 10/12 قدیم','EO065','عدد','1');
 INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
 ('TREE','direct-inj','trocar','آپرکپ ۱۰','raw','C2','ET015','عدد','linked'),
 ('TREE','direct-box','trocar','کارتن تروکار سایز 10/12 قدیم','raw','BOX','EO065','عدد','linked');
 INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
 ('TREE','root','direct-inj',1,4),('TREE','root','direct-box',1,5);`;
 const output=`INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes)
   VALUES('REAL','1405/08/01','آزمون','ماژول اول سایز 10','تروکار 10 دوقلو','DT1',1,1,'08:00','09:00',60);
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number)
   VALUES('ASMOUT-REAL','assembly','ماژول اول سایز 10','assembly_module','عدد',1,'LOT-B');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('ASMOUT-REAL','TREE','stage');`;
 const dup=`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,item_category,lot_number) VALUES('COUNT2','assembly','COUNT','شمارش ماژول','عدد',1,'assembly_count_baseline','LOT-A');
 INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('COUNT2','TREE','count-baseline:stage');`;
 const rival=`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) SELECT 'O3','DT3',plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name FROM production_orders WHERE id='O1'; UPDATE production_plans SET target_count=6;`;
 const hold=who=>`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,needed_date,created_by_user_id,created_by_name) VALUES('H','assembly','COUNT','شمارش ماژول','production_order','${who}','H',1,'','usr-abdoli','آزمون');
 INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,unit) VALUES('H','COUNTED','R2','module','count-baseline:stage','عدد');`;
 for(const [label,prep,base,after] of [
 ['held-self',hold('O1'),[5],[4]],['held-rival',rival+hold('O3'),[5,6],[4,6]],
 ['single','',[5],[3]],['mixed',output,[4],[2]],['same-lot',output.replace('LOT-B','LOT-A'),[4],[null]],
 ['double-count',dup,[5],[null]],['mixed-rivals',output+rival,[4,6],[2,6]],
 ['same-lot-rivals',output.replace('LOT-B','LOT-A')+rival,[4,6],[null,null]],
 ['missing-lot',"UPDATE inventory_items SET lot_number='' WHERE id='COUNTED'",[5],[null]],
 ['independent-empty',"UPDATE inventory_items SET lot_number='' WHERE id='COUNTED'",[5],[null]],
 ['independent-duplicate',dup,[5],[null]],
 ['mixed-empty',output+"UPDATE inventory_items SET lot_number='' WHERE id='COUNTED'",[4],[null]],
 ['rivals',rival+"UPDATE inventory_items SET current_qty=8 WHERE id='COUNTED'",[5,6],[0,3]]
 ])test('module LOT and linked supply: '+label,async()=>{
 fixture('ET014');
 ctx.sql.exec(`DELETE FROM production_orders WHERE id='O2';
  UPDATE inventory_items SET current_qty=1 WHERE id='S';
  INSERT INTO master_definitions(id,category,code,name) VALUES('TM01','mold','TM01','آپرکپ');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('BOUGHT','ET057','تایوک چاپدار تروکار سایز 10','عدد'),('COUNT','SYN-COUNT','شمارش ماژول','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,item_category) VALUES
   ('RAW-BOUGHT','clean','BOUGHT','تایوک چاپدار تروکار سایز 10','عدد',1,''),
   ('COUNTED','assembly','COUNT','شمارش ماژول','عدد',2,'assembly_count_baseline');
  INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity)
   VALUES('BUY-LINE','R2','تایوک چاپدار تروکار سایز 10','ET057','عدد','2');
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('TREE','HASH','1405/08/01','آزمون','test','آزمون');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
   ('TREE','root','trocar','بسته بندی سایز 10 دوقلو','ready','','','عدد','linked'),
   ('TREE','stage','trocar','ماژول اول سایز 10','module','','','عدد','linked'),
   ('TREE','count-baseline:stage','trocar','ماژول اول سایز 10','module','COUNT','SYN-COUNT','عدد','approved_count_baseline'),
   ('TREE','injection','trocar','قطعه واقعی','raw','C','ET014','عدد','linked'),
   ('TREE','bought','trocar','تایوک چاپدار تروکار سایز 10','raw','BOUGHT','ET057','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
   ('TREE','root','stage',2,1),('TREE','stage','injection',1,2),('TREE','stage','bought',1,3);
  INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key)
   VALUES('COUNTED','TREE','count-baseline:stage');`);
 db=ctx.sql;
 db.exec(`INSERT INTO warehouses(id,code,name) VALUES('W','WH-RAW','انبار');INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-abdoli','supply-abdoli','عبدلی','برنامه‌ریزی PPC'),('usr-arefnia','arefnia','آقای عارف‌نیا','اپراتور تزریق');
 INSERT INTO master_definitions(id,category,code,name) VALUES('MD-M','machine','M','دستگاه آزمون'),('MD-MAT','material','MAT','ABS');`);
 const manager={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر تولید',permissions:[{viewId:'purchase:decision',canView:1}]};
 actor=manager;
 const m=await loadMRP('app/api/material-needs/route.ts'),h=await loadInjection();

 const {productionSupplyProjection}=await import('../app/lib/production-supply.mjs');
 const project=()=>productionSupplyProjection(adapter,{stockScope:"all-active"});
 const {readProductionPlanShortages}=await import('../app/lib/production-plan-shortages.mjs');
 const {readWeeklyInjectionContext}=await import('../app/lib/injection-weekly-suggest-data.mjs');
 db.exec("UPDATE inventory_items SET lot_number='LOT-A' WHERE id='COUNTED'");
 if(label.startsWith('independent'))db.exec(independent);
 db.exec(`  UPDATE production_orders SET bom_revision_id='R2',bom_revision_no=2,target_count=3 WHERE id='O1';
  UPDATE production_plans SET target_count=3,bom_revision_id='R2',bom_revision_no=2 WHERE id='PLAN';
`);
 db.exec(prep);
 try{
 const p=await project(),month=(await readProductionPlanShortages(adapter)).plans[0];
 const get=async()=> (await (await m.GET(new Request('http://test/api/material-needs',{headers:{'X-BPA-Material-Projection':'workspace'}}))).json()).supplyOrders;
 const orders=await get(),amounts=orders.map(o=>o.lines.find(l=>l.itemCode==='ET014').shortage);
 const week=await readWeeklyInjectionContext(adapter,{date:'1405/09/14',today:'1405/09/06'});
 const weekly=week.demands.filter(d=>d.sourceCatalogItemId==='C').map(d=>d.availableCount);
 console.log(label,JSON.stringify({amounts,weekly,month:month.lines.map(l=>l.shortage),alloc:p.orders.map(o=>o.allocations.map(a=>[a.itemId,a.quantity]))}));
 assert.deepEqual(amounts,after);
 assert.deepEqual(orders.map(o=>o.lines.find(l=>l.itemCode==='ET057').shortage),amounts);
 const total=amounts.some(x=>x===null)?null:amounts.reduce((sum,x)=>sum+x,0);
 for(const code of ['ET014','ET057'])assert.equal(month.lines.find(l=>l.itemCode===code).shortage,total,code);
 assert.deepEqual(weekly,amounts.filter(v=>v!==0));
 const n=amounts[0]??base[0];
 const inj={shortage:n},buy=inj;
 const createInj=(size)=>({...body(),lines:[{...body().lines[0],expectedBomRevisionId:'R2',expectedShortage:inj.shortage,targetCount:size}]});
 const createBuy=async(size)=>{const {productionSupplyProjection}=await import('../app/lib/production-supply.mjs');const p=await productionSupplyProjection(adapter,{stockScope:'all-active'});return linked([{catalogItemId:'BOUGHT',itemName:'تایوک چاپدار تروکار سایز 10',unit:'عدد',quantity:size,warehouseId:'W',sourceType:'production_shortage',workOrderIds:['O1'],orderQuantities:[{orderId:'O1',quantity:size}],expectedShortage:buy.shortage,readRevision:p.orders[0].readRevision}]);};
 const check=async(r,status)=>{assert.equal(r.status,status,await r.clone().text());return r.json()};

 if(label.startsWith('independent')){
   const freeInj=orders[0].lines.find(l=>l.itemCode==='ET015'),freeBox=orders[0].lines.find(l=>l.itemCode==='EO065');
   assert.deepEqual([freeInj.shortage,freeBox.shortage,freeBox.purchaseEligible],[3,3,true]);
   assert.equal(week.demands.find(d=>d.sourceCatalogItemId==='C2')?.availableCount,3);
   const payload=createInj(3);
   Object.assign(payload.lines[0],{sourceCatalogItemId:'C2',expectedShortage:3});
   const box=async()=>linked([{catalogItemId:'BOX',itemName:'کارتن تروکار سایز 10/12 قدیم',unit:'عدد',quantity:3,warehouseId:'W',sourceType:'production_shortage',workOrderIds:['O1'],orderQuantities:[{orderId:'O1',quantity:3}],expectedShortage:3,readRevision:(await project()).orders[0].readRevision}]);
   const id=(await check(await draft(h,payload),201)).documentId;
   const doc=await docFrom(await box());
   await check(await draft(h,payload),409);await check(await box(),409);
   assert.equal((await get())[0].lines.find(l=>l.itemCode==='EO065').purchaseUncoveredQuantity,0);
   await check(await draft(h,{action:'cancel-draft',id,editComment:'آزمون لغو برنامه'}),200);
   await check(await post({action:'reject',id:doc.id,approvalComment:'آزمون رد درخواست'}),200);
   assert.equal((await get())[0].lines.find(l=>l.itemCode==='EO065').purchaseUncoveredQuantity,3);
   console.log(label,'independent ET015 / EO065 201, duplicates 409, cancelled and rejected');
 }
 const plansBefore=db.prepare('select count(*) n from injection_weekly_plans').get().n;
 const before=db.prepare('select count(*) n from purchase_requests').get().n;
 if(label==='single'){
   const invalidate=()=>db.exec("UPDATE inventory_items SET lot_number='' WHERE id='COUNTED'");
   const reset=()=>db.exec("UPDATE inventory_items SET lot_number='LOT-A' WHERE id='COUNTED'");
   const batch=ctx.db.batch.bind(ctx.db);
   ctx.db.batch=async statements=>{ctx.db.batch=batch;invalidate();return batch(statements)};
   await check(await draft(h,createInj(1)),409);
   assert.equal(db.prepare("SELECT lot_number lot FROM inventory_items WHERE id='COUNTED'").get().lot,'');
   reset();
   beforeCommit=invalidate;
   await check(await createBuy(1),409);
   assert.equal(db.prepare("SELECT lot_number lot FROM inventory_items WHERE id='COUNTED'").get().lot,'');
   reset();
   assert.equal(db.prepare('select count(*) n from purchase_requests').get().n,before);
   assert.equal(db.prepare('select count(*) n from injection_weekly_plans').get().n,plansBefore);
   console.log(label,'concurrent lot invalidation 409,409');
 }
 const r1=await draft(h,createInj(1)),r2=await createBuy(1);
 console.log(label,'direct',r1.status,r2.status);
 if(amounts[0]===0){
   assert.equal(r1.status,409);assert.equal(r2.status,409);
   assert.equal(db.prepare('select count(*) n from purchase_requests').get().n,before);
   assert.equal(db.prepare('select count(*) n from injection_weekly_plans').get().n,plansBefore);
 }else if(amounts[0]===null){
  assert.ok(weekly.every(v=>v==null));
  assert.ok(week.demands.filter(d=>d.sourceCatalogItemId==='C').every(d=>d.reasonCode==='stock-unknown'));assert.equal(r1.status,409);assert.equal(r2.status,409);
  assert.equal(db.prepare('select count(*) n from purchase_requests').get().n,before);
  assert.equal(db.prepare('select count(*) n from injection_weekly_plans').get().n,plansBefore);
 }else{
 const id=(await check(r1,201)).documentId,doc=await docFrom(r2);
 const remaining=async()=>[(await get())[0].lines.find(l=>l.itemCode==='ET057').purchaseUncoveredQuantity,(await readWeeklyInjectionContext(adapter,{date:'1405/09/14',today:'1405/09/06'})).demands.find(d=>d.sourceOrderId==='O1'&&d.sourceCatalogItemId==='C')?.availableCount??0];
 assert.deepEqual(await remaining(),[n-1,n-1]);
 await check(await draft(h,{action:'cancel-draft',id,editComment:'آزمون لغو برنامه'}),200);
 await check(await post({action:'reject',id:doc.id,approvalComment:'آزمون رد درخواست'}),200);
 assert.deepEqual(await remaining(),[n,n]);console.log(label,'restored',n-1,n);
 }
 }finally{db.close();ctx=null}
});
