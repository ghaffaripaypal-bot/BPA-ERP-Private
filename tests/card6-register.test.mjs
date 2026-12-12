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
const expected=3;
test('registered supply coverage for the same R2 order and counted modules',async()=>{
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
  UPDATE production_orders SET bom_revision_id='R2',bom_revision_no=2,target_count=3 WHERE id='O1';
  UPDATE production_plans SET target_count=3,bom_revision_id='R2',bom_revision_no=2 WHERE id='PLAN';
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
 db.exec("UPDATE inventory_items SET lot_number='LOT-A' WHERE id='COUNTED'");
 db.exec(`INSERT INTO warehouses(id,code,name) VALUES('W','WH-RAW','انبار');INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-abdoli','supply-abdoli','عبدلی','برنامه‌ریزی PPC'),('usr-arefnia','arefnia','آقای عارف‌نیا','اپراتور تزریق');
 INSERT INTO master_definitions(id,category,code,name) VALUES('MD-M','machine','M','دستگاه آزمون'),('MD-MAT','material','MAT','ABS');`);
 const manager={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر تولید',permissions:[{viewId:'purchase:decision',canView:1}]};
 actor=manager;
 const m=await loadMRP('app/api/material-needs/route.ts'),h=await loadInjection();
 async function read(label,expectedValues){
 const response=await m.GET(new Request('http://test/api/material-needs',{headers:{'X-BPA-Material-Projection':'workspace'}}));
 assert.equal(response.status,200,await response.clone().text());
 const [order]=(await response.json()).supplyOrders;
 const inj=order.lines.find(l=>l.itemCode==='ET014'),buy=order.lines.find(l=>l.itemCode==='ET057');
 const {productionSupplyProjection}=await import('../app/lib/production-supply.mjs');
 const [full]=(await productionSupplyProjection(adapter,{stockScope:"all-active"})).orders;
 const {planned,available}=await readInjectionSupplyCoverage(adapter,full,full.lines.find(l=>l.itemCode==='ET014'));
 const {readWeeklyInjectionContext}=await import("../app/lib/injection-weekly-suggest-data.mjs");
 const week=await readWeeklyInjectionContext(adapter,{date:"1405/09/14",today:"1405/09/06"});
 const demand=week.demands.find(row=>row.sourceOrderId==="O1"&&row.sourceCatalogItemId==="C");
 assert.equal(demand?.availableCount??0,available,label);if(available>0)assert.equal(demand.expectedShortage,inj.shortage);
 const values=[inj.shortage,planned,available,buy.shortage,buy.purchaseUncoveredQuantity];
 console.log(label,JSON.stringify(values));assert.deepEqual(values,expectedValues);
 return {order,buy,inj};
 }
 const n=expected,base=[n,0,n,n,n];
 const {order,buy,inj}=await read('start',base);
 const createInj=(size)=>({...body(),lines:[{...body().lines[0],expectedBomRevisionId:'R2',expectedShortage:inj.shortage,targetCount:size}]});
 const createBuy=async(size)=>{const {productionSupplyProjection}=await import('../app/lib/production-supply.mjs');const p=await productionSupplyProjection(adapter,{stockScope:'all-active'});return linked([{catalogItemId:'BOUGHT',itemName:'تایوک چاپدار تروکار سایز 10',unit:'عدد',quantity:size,warehouseId:'W',sourceType:'production_shortage',workOrderIds:['O1'],orderQuantities:[{orderId:'O1',quantity:size}],expectedShortage:buy.shortage,readRevision:p.orders[0].readRevision}]);};
 const check=async(r,status)=>{assert.equal(r.status,status,await r.clone().text());return r.json()};
 await check(await draft(h,createInj(n+1)),409);await check(await createBuy(n+1),409);
 const stale=createInj(1);stale.lines[0].expectedBomRevisionId="R1";await check(await draft(h,stale),409);
 const id=(await check(await draft(h,createInj(n)),201)).documentId;
 const doc=await docFrom(await createBuy(n));
 await read('full',[n,n,0,n,0]);
 await check(await draft(h,createInj(1)),409);await check(await createBuy(1),409);
 await check(await draft(h,{action:'cancel-draft',id,editComment:'آزمون لغو برنامه'}),200);
 await check(await post({action:'reject',id:doc.id,approvalComment:'آزمون رد درخواست'}),200);
 await read('cancelled/rejected',base);
 const oldId=(await check(await draft(h,createInj(2)),201)).documentId;
 const partial=await docFrom(await createBuy(2));
 await read('two prior claims',[n,2,n-2,n,n-2]);
 db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(partial.id);
 actor={id:'usr-ghavamzadeh',displayName:'آزمون',roleTitle:'انباردار کل',permissions:[{viewId:'purchase:receive',canView:1}]};
 const key=crypto.randomUUID(),receive=()=>post({action:'mark-received',id:partial.id,receiptLines:[{lineId:stored(partial.id)[0].lineId,quantity:1,lotNumber:'LOT'}]},key);
 await check(await receive(),200); await check(await receive(),200);
 assert.equal(db.prepare('select count(*) n from purchase_receipts').get().n,1);
 await read('one received',[n,2,n-2,n-1,n-2]);
 ctx.sql.prepare("UPDATE injection_weekly_plans SET status='in_progress' WHERE id=?").run(oldId);
 ctx.sql.exec(`INSERT INTO master_definitions(id,category,code,name) VALUES('MAT2','material','MAT2','PC');
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,delivered_kg,delivery_original_kg,status,requested_by_user_id,requested_by_name) VALUES('HIST-REQ','HIST-REQ','1405/08/01','M','MAT','ABS',1,1,1,'delivered','usr-arefnia','عارف‌نیا');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,injection_material_request_id,total_count,accepted_count,created_by_user_id,created_by_name) VALUES('HIST-WF','injection','','','','1405/08/01','قطعه واقعی','HIST-REQ',1,1,'usr-arefnia','عارف‌نیا');
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name) VALUES('HIST-Q','HIST-Q','injection','HIST-WF','clean','قطعه واقعی',1,'','usr-arefnia','عارف‌نیا');`);
 ctx.sql.prepare('INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES(?,?,?,?)').run('HIST-REQ',oldId,'usr-arefnia','عارف‌نیا');
 await read('one pending QC',[n,2,n-2,n-1,n-2]);
 // Fixture states for counted injection handoff and removal from available stock.
 db.exec(`UPDATE quality_releases SET status='received' WHERE id='HIST-Q';
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('HANDOFF','clean','C','قطعه واقعی','عدد',1,'HIST-LOT');`);
 await read('one received each',[n-1,1,n-2,n-1,n-2]);
 db.exec("UPDATE inventory_items SET current_qty=0 WHERE id='HANDOFF' OR (warehouse_id='W' AND catalog_item_id='BOUGHT')");
 await read('remove received stock only',[n,1,n-1,n,n-1]);
 db.exec("UPDATE inventory_items SET current_qty=1 WHERE id='HANDOFF' OR (warehouse_id='W' AND catalog_item_id='BOUGHT')");
 await read('return both to physical stock',[n-1,1,n-2,n-1,n-2]);
 db.close();
});
