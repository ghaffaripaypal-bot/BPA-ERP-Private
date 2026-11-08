import test from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';import ts from'typescript';import{setup}from'./helpers/production-supply-db.mjs';
import{injectionExecutionGuardStatements,injectionSupplyStatements}from'../app/lib/injection-supply.mjs';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');let ctx;
globalThis.__supplyInjection={get db(){return ctx.db;},get user(){return ctx.user;}};
async function api(path='app/api/injection-weekly-plans/route.ts'){let s=readFileSync(new URL(path,root),'utf8');s=s.replaceAll('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__supplyInjection.db;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(mod('export const getRuntimeD1=()=>globalThis.__supplyInjection.db;'))).replaceAll('"../../../db/auth"',JSON.stringify(mod(`export const requireSessionUser=async()=>globalThis.__supplyInjection.user;export const requireRolePermission=async()=>{};export const hasRolePermission=async(u,v,a='view')=>!u.accessResolved||!!u.permissions?.find(row=>row.viewId===v)?.['can'+a[0].toUpperCase()+a.slice(1)];export const isProductionManager=u=>u.id==='usr-milad-zamani';`)));s=s.replaceAll('"../../../db/warehouse-access"',JSON.stringify(mod('export const warehouseActionScope=async()=>false;')));s=s.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL('app/api/injection-weekly-plans/route.ts',root)).href));return import(mod(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
function fixture(itemCode='ET014'){ctx?.sql.close();ctx={...setup({itemCode}),user:{id:'usr-abdoli',displayName:'عبدلی',roleTitle:'برنامه‌ریزی PPC'}};ctx.sql.exec(`UPDATE inventory_items SET current_qty=0;INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-abdoli','supply-abdoli','عبدلی','برنامه‌ریزی PPC'),('usr-yazdan','supply-yazdan','یزدان','سرپرست تولید'),('usr-arefnia','arefnia','آقای عارف‌نیا','اپراتور تزریق');INSERT INTO master_definitions(id,category,code,name) VALUES('MD-M','machine','M','دستگاه آزمون'),('MD-MOLD','mold','TM01','آپرکپ'),('MD-MAT','material','MAT','ABS');`);}
const body=()=>({action:'create-batch',saveDraft:true,weekLabel:'پیش‌نویس کسری',machineCode:'دستگاه آزمون',lines:[{sourceOrderId:'O1',sourceCatalogItemId:'C',expectedBomRevisionId:'R1',expectedShortage:80,startDate:'1405/08/01',endDate:'1405/08/03',moldCode:'TM01',targetCount:80,materialName:'ABS'}]});
const post=(handler,p,key=crypto.randomUUID())=>handler.POST(new Request('http://test/api/injection-weekly-plans',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(p)}));

test('an exact linked draft replay needs the current shortage stage, even with a manual grant',async()=>{
 fixture();const handler=await api(),payload=body(),key=crypto.randomUUID();
 const saved=await post(handler,payload,key);assert.equal(saved.status,201,await saved.clone().text());
 const root={viewId:'injection-plan',canView:1,canRecord:1},manual={viewId:'injection-plan:manual',canView:1},shortage={viewId:'injection-plan:shortage',canView:1};
 ctx.user={...ctx.user,accessResolved:true,permissions:[root,manual]};
 const denied=await post(handler,payload,key);assert.equal(denied.status,403,await denied.clone().text());
 ctx.user.permissions.push(shortage);
 const replay=await post(handler,payload,key);assert.equal(replay.status,200);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
 assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,1);
});

test('completed injection held in its own warehouse stays cleanroom-transit coverage and never hides actual assembly shortage',async()=>{
 fixture();const handler=await api(),id=(await(await post(handler,body())).json()).documentId;
 ctx.sql.prepare("UPDATE injection_weekly_plans SET status='completed' WHERE id=?").run(id);
 ctx.sql.exec(`INSERT INTO warehouses(id,code,name) VALUES('INJ','WH-INJECTION','تزریق');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('INJ-OUT','INJ','C','قطعه واقعی','عدد',80,'INJ-LOT');
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name) VALUES('TRANSIT-REQ','TRANSIT-REQ','1405/08/01','M','MAT','ABS',1,'usr-arefnia','عارف‌نیا');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,injection_material_request_id,total_count,accepted_count,created_by_user_id,created_by_name) VALUES('TRANSIT-WF','injection','','','','1405/08/01','قطعه واقعی','TRANSIT-REQ',80,80,'usr-arefnia','عارف‌نیا');
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name) VALUES('TRANSIT-Q','TRANSIT-Q','injection','TRANSIT-WF','clean','قطعه واقعی',80,'INJ-LOT','usr-arefnia','عارف‌نیا');
 INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_by_user_id,created_by_name) VALUES('TRANSIT-WF','INJ','C','INJ-OUT',80,'usr-arefnia','عارف‌نیا');`);
 ctx.sql.prepare('INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES(?,?,?,?)').run('TRANSIT-REQ',id,'usr-arefnia','عارف‌نیا');
 // The input snapshot remains actual shortage80: merely holding output at injection
 // must not make it assembly stock, and open QRL80 prevents scheduling it again.
 await assert.rejects(()=>injectionSupplyStatements(ctx.db,body().lines,ctx.user),/هدف تزریق/);
 assert.equal(ctx.sql.prepare("SELECT quantity,status,target_warehouse_id FROM quality_releases WHERE id='TRANSIT-Q'").get().status,'pending_qc');
});

test('a packaging shortage cannot become injection merely by selecting an active mold',async()=>{
 fixture('EP023');
 const r=await post(await api(),body());assert.equal(r.status,409,await r.clone().text());assert.match((await r.json()).error,/قالب/);
 assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,0);
});

test('wrong compatible-part mold, replacement mold and disguised steel pin are rejected',async()=>{
 fixture();ctx.sql.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('OTHER','mold','TM02','U')");const handler=await api();
 let p=body();p.lines[0].moldCode='TM02';assert.equal((await post(handler,p)).status,409);
 p=body();p.lines[0].replacementMoldCode='TM02';p.lines[0].replacementTargetCount=1;p.lines[0].replacementMaterialName='ABS';assert.equal((await post(handler,p)).status,409);
 fixture('ET018');assert.equal((await post(handler,body())).status,409);
 assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,0);
});

test('linked draft edit and every approval boundary revalidate the exact active mold',async()=>{
 fixture();const handler=await api(),id=(await(await post(handler,body())).json()).documentId;
 ctx.sql.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('OTHER','mold','TM02','U')");
 const edit={...body(),...body().lines[0],action:'update',id,productName:'U',partName:'U',moldCode:'TM02',editComment:'تغییر قالب'};
 assert.equal((await post(handler,edit)).status,409);assert.equal(ctx.sql.prepare('SELECT mold_code FROM injection_weekly_plans WHERE id=?').get(id).mold_code,'TM01');
 ctx.sql.exec("UPDATE master_definitions SET is_active=0 WHERE code='TM01'");assert.equal((await post(handler,{action:'submit-batch',id})).status,409);
 ctx.sql.exec("UPDATE master_definitions SET is_active=1 WHERE code='TM01'");assert.equal((await post(handler,{action:'submit-batch',id})).status,200);
 ctx.user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};
 ctx.sql.exec("UPDATE master_definitions SET name='قالب دیگر' WHERE code='TM01'");assert.equal((await post(handler,{action:'approve',id})).status,409);
 ctx.sql.exec("UPDATE master_definitions SET name='آپرکپ' WHERE code='TM01'");assert.equal((await post(handler,{action:'approve',id})).status,200);
 ctx.user={id:'usr-arefnia',displayName:'آقای عارف‌نیا',roleTitle:'اپراتور تزریق'};
 ctx.sql.exec("UPDATE master_definitions SET is_active=0 WHERE code='TM01'");assert.equal((await post(handler,{action:'start',id})).status,409);
 assert.equal(ctx.sql.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(id).status,'approved');
});

test('a mold changed between validation and commit rolls back all writes',async()=>{
 fixture();const statements=await injectionSupplyStatements(ctx.db,body().lines,ctx.user);
 ctx.sql.exec("UPDATE master_definitions SET is_active=0 WHERE code='TM01'");
 await assert.rejects(()=>ctx.db.batch([...statements,ctx.db.prepare("UPDATE inventory_items SET current_qty=99 WHERE id='S'")]));
 assert.equal(ctx.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,0);
});
test('legacy Abdoli read-only override is migrated once with audit and keeps approval disabled',()=>{
 fixture();ctx.sql.exec("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('usr-abdoli','injection-plan',1,0,0,0,'usr-milad-zamani')");const migration=readFileSync(new URL('drizzle/0093_injection_draft_access.sql',root),'utf8');ctx.sql.exec(migration);ctx.sql.exec(migration);
 const row=ctx.sql.prepare("SELECT * FROM user_permission_overrides WHERE user_id='usr-abdoli' AND view_id='injection-plan'").get();assert.equal(row.can_record,1);assert.equal(row.can_edit,1);assert.equal(row.can_approve,0);assert.equal(ctx.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE id='migration-0093-abdoli-injection-draft'").get().n,1);
 ctx.sql.exec("UPDATE user_permission_overrides SET can_edit=0 WHERE user_id='usr-abdoli' AND view_id='injection-plan'");ctx.sql.exec(migration);assert.equal(ctx.sql.prepare("SELECT can_edit n FROM user_permission_overrides WHERE user_id='usr-abdoli' AND view_id='injection-plan'").get().n,0);
});
test('execution cannot redirect a source-linked injection requirement into another catalog item',async()=>{
 fixture();const handler=await api(),id=(await(await post(handler,body())).json()).documentId;
 ctx.sql.exec(`UPDATE injection_weekly_plans SET status='approved' WHERE id='${id}';INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,mold_code,part_name,material_item_id,material_name,material_lot,requested_kg,requested_by_user_id,requested_by_name) VALUES('REQ','REQ','1405/07/30','دستگاه آزمون','TM01','آپرکپ','MAT','ABS','',5,'usr-arefnia','عارف نیا');INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES('REQ','${id}','usr-arefnia','عارف نیا');`);
 await assert.rejects(()=>injectionExecutionGuardStatements(ctx.db,'REQ','کالای دیگر'),/قطعهٔ خروج/);
 const checks=await injectionExecutionGuardStatements(ctx.db,'REQ','قطعه واقعی');await ctx.db.batch(checks);
 ctx.sql.exec(`UPDATE injection_weekly_plans SET status='cancelled' WHERE id='${id}'`);
 await assert.rejects(()=>ctx.db.batch(checks));
 assert.deepEqual(await injectionExecutionGuardStatements(ctx.db,'legacy','کالای دیگر'),[]);
});
test('Abdoli drafts exact shortage once, Yazdan approves, then Arefnia alone executes without changing source BOM',async()=>{
 fixture();const handler=await api(),key=crypto.randomUUID();let r=await post(handler,body(),key);assert.equal(r.status,201,await r.clone().text());const d=await r.json(),id=d.documentId;assert.equal(d.status,'draft');assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,0);assert.equal(ctx.sql.prepare('SELECT bom_revision_id FROM injection_supply_links WHERE program_row_id=?').get(id).bom_revision_id,'R1');await post(handler,body(),key);assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,1);
 r=await post(handler,{action:'submit-batch',id});assert.equal(r.status,200,await r.clone().text());assert.equal(ctx.sql.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id='usr-yazdan'").get().n,1);
 ctx.user={id:'usr-arefnia',displayName:'آقای عارف‌نیا',roleTitle:'اپراتور تزریق'};assert.equal((await post(handler,{action:'start',id})).status,409);
 ctx.user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};r=await post(handler,{action:'approve',id});assert.equal(r.status,200,await r.clone().text());
 ctx.user={id:'usr-arefnia',displayName:'آقای عارف‌نیا',roleTitle:'اپراتور تزریق'};assert.equal((await post(handler,{action:'start',id})).status,200);assert.equal((await post(handler,{action:'update',id,...body().lines[0]})).status,403);
});
test('stale shortage, duplicate planned demand and wrong BOM are rejected without draft rows',async()=>{
 fixture();const handler=await api();let p=body();p.lines[0].expectedShortage=100;assert.equal((await post(handler,p)).status,409);p=body();p.lines[0].expectedBomRevisionId='R2';assert.equal((await post(handler,p)).status,409);assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,0);assert.equal((await post(handler,body())).status,201);assert.equal((await post(handler,body())).status,409);
});
test('cancelled source order cannot be approved or executed through an old injection draft',async()=>{
 fixture();const handler=await api(),id=(await(await post(handler,body())).json()).documentId;assert.equal((await post(handler,{action:'submit-batch',id})).status,200);
 ctx.sql.exec("UPDATE production_orders SET status='cancelled' WHERE id='O1'");ctx.user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};
 assert.equal((await post(handler,{action:'approve',id})).status,409);assert.equal(ctx.sql.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(id).status,'pending_approval');
});
test('Yazdan cannot approve a shortage that was supplied after draft submission',async()=>{
 fixture();const handler=await api(),id=(await(await post(handler,body())).json()).documentId;await post(handler,{action:'submit-batch',id});ctx.sql.exec("UPDATE inventory_items SET current_qty=130 WHERE id='S'");ctx.user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};assert.equal((await post(handler,{action:'approve',id})).status,409);
});
test('material request binds the exact approved injection row and keeps draft requests out',async()=>{
 fixture();const handler=await api();const draft=await(await post(handler,body())).json(),id=draft.documentId;
 ctx.sql.exec("INSERT INTO warehouses(id,code,name) VALUES('RAW','WH-RAW','مواد');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('MAT','RAW','ABS','کیلوگرم',100)");
 ctx.user={id:'usr-arefnia',displayName:'آقای عارف‌نیا',roleTitle:'اپراتور تزریق'};const materials=await api('app/api/injection-material-requests/route.ts'),request={action:'create',programRowId:id,requestDate:'1405/07/30',machineCode:'دستگاه آزمون',moldCode:'TM01',materialItemId:'MAT',requestedKg:5};
 assert.equal((await post(materials,request)).status,409);
 ctx.user={id:'usr-abdoli',displayName:'عبدلی',roleTitle:'PPC'};assert.equal((await post(handler,{action:'submit-batch',id})).status,200);ctx.user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};assert.equal((await post(handler,{action:'approve',id})).status,200);
 ctx.user={id:'usr-arefnia',displayName:'آقای عارف‌نیا',roleTitle:'اپراتور تزریق'};assert.equal((await post(materials,{...request,programRowId:''})).status,409);const r=await post(materials,request);assert.equal(r.status,201,await r.clone().text());assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_material_program_links WHERE program_row_id=?').get(id).n,1);
});
