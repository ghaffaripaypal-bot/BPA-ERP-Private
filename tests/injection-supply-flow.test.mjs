import {todayInTehran} from '../app/lib/factory-integrity.mjs';
import {addIsoDays,isoToJalali,jalaliToIso} from '../app/lib/task-dates.mjs';
import {weeklyInjectionDays} from '../app/lib/injection-weekly-suggest.mjs';
import {readWeeklyInjectionContext} from '../app/lib/injection-weekly-suggest-data.mjs';
import test from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';import ts from'typescript';import{setup}from'./helpers/production-supply-db.mjs';
import{injectionExecutionGuardStatements,injectionSupplyStatements}from'../app/lib/injection-supply.mjs';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');let ctx;
globalThis.__supplyInjection={get db(){return ctx.db;},get user(){return ctx.user;}};
async function api(path='app/api/injection-weekly-plans/route.ts'){let s=readFileSync(new URL(path,root),'utf8');s=s.replaceAll('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__supplyInjection.db;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(mod('export const getRuntimeD1=()=>globalThis.__supplyInjection.db;'))).replaceAll('"../../../db/auth"',JSON.stringify(mod(`export const requireSessionUser=async()=>globalThis.__supplyInjection.user;export const requireRolePermission=async(u,v,a='view')=>{if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED');};export const hasRolePermission=async(u,v,a='view')=>!u.accessResolved||!!u.permissions?.find(row=>row.viewId===v)?.['can'+a[0].toUpperCase()+a.slice(1)];export const isProductionManager=u=>u.id==='usr-milad-zamani';`)));s=s.replaceAll('"../../../db/warehouse-access"',JSON.stringify(mod('export const warehouseActionScope=async()=>false;')));s=s.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL('app/api/injection-weekly-plans/route.ts',root)).href));return import(mod(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
function fixture(itemCode='ET014'){ctx?.sql.close();ctx={...setup({itemCode}),user:{id:'usr-abdoli',displayName:'عبدلی',roleTitle:'برنامه‌ریزی PPC'}};ctx.sql.exec(`UPDATE inventory_items SET current_qty=0;INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-abdoli','supply-abdoli','عبدلی','برنامه‌ریزی PPC'),('usr-yazdan','supply-yazdan','یزدان','سرپرست تولید'),('usr-arefnia','arefnia','آقای عارف‌نیا','اپراتور تزریق');INSERT INTO master_definitions(id,category,code,name) VALUES('MD-M','machine','M','دستگاه آزمون'),('MD-MOLD','mold','TM01','آپرکپ'),('MD-MAT','material','MAT','ABS');`);}
const body=()=>({action:'create-batch',saveDraft:true,weekLabel:'پیش‌نویس کسری',machineCode:'دستگاه آزمون',lines:[{sourceOrderId:'O1',sourceCatalogItemId:'C',expectedBomRevisionId:'R1',expectedShortage:80,startDate:'1405/08/01',endDate:'1405/08/03',moldCode:'TM01',targetCount:80,materialName:'ABS'}]});
const post=(handler,p,key=crypto.randomUUID())=>handler.POST(new Request('http://test/api/injection-weekly-plans',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(p)}));

test('injection draft validates shortage net of physical stock in every active warehouse',async()=>{
 fixture();ctx.sql.exec("INSERT INTO warehouses(id,code,name) VALUES('INJ','WH-INJECTION','تزریق'); INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('INJ-STOCK','INJ','C','قطعه واقعی','عدد',30)");
 const input={...body().lines[0],expectedShortage:50,targetCount:50};
 const statements=await injectionSupplyStatements(ctx.db,[input],ctx.user);
 await ctx.db.batch(statements);
});
test('ambiguous preproduction unit blocks injection draft',async()=>{
 fixture();ctx.sql.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/08/01','آزمون','T','آزمون');
 INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V','raw','trocar','قطعه','raw','C','ET014','عدد','linked'),('V','mod','trocar','ماژول','module','','','عدد','linked');
 INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','mod','raw',1,1);
 INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty) VALUES('MOD-UNIT','assembly','ماژول','assembly_module','رول',10);
 INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('MOD-UNIT','V','mod');`);
 await assert.rejects(()=>injectionSupplyStatements(ctx.db,body().lines,ctx.user),/کسری/);
 const response=await post(await api(),body());assert.equal(response.status,409,await response.clone().text());
 assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,0);
});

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

test('completed injection stock is counted once and a stale shortage cannot start another program',async()=>{
 fixture();const handler=await api(),id=(await(await post(handler,body())).json()).documentId;
 ctx.sql.prepare("UPDATE injection_weekly_plans SET status='completed' WHERE id=?").run(id);
 ctx.sql.exec(`INSERT INTO warehouses(id,code,name) VALUES('INJ','WH-INJECTION','تزریق');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('INJ-OUT','INJ','C','قطعه واقعی','عدد',80,'INJ-LOT');
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name) VALUES('TRANSIT-REQ','TRANSIT-REQ','1405/08/01','M','MAT','ABS',1,'usr-arefnia','عارف‌نیا');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,injection_material_request_id,total_count,accepted_count,created_by_user_id,created_by_name) VALUES('TRANSIT-WF','injection','','','','1405/08/01','قطعه واقعی','TRANSIT-REQ',80,80,'usr-arefnia','عارف‌نیا');
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name) VALUES('TRANSIT-Q','TRANSIT-Q','injection','TRANSIT-WF','clean','قطعه واقعی',80,'INJ-LOT','usr-arefnia','عارف‌نیا');
 INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_by_user_id,created_by_name) VALUES('TRANSIT-WF','INJ','C','INJ-OUT',80,'usr-arefnia','عارف‌نیا');`);
 ctx.sql.prepare('INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES(?,?,?,?)').run('TRANSIT-REQ',id,'usr-arefnia','عارف‌نیا');
 // The factory shortage now includes physical stock in injection; the older
 // cleanroom-only shortage must be rejected instead of scheduling it twice.
 await assert.rejects(()=>injectionSupplyStatements(ctx.db,body().lines,ctx.user),/کسری/);
 assert.equal(ctx.sql.prepare("SELECT quantity,status,target_warehouse_id FROM quality_releases WHERE id='TRANSIT-Q'").get().status,'pending_qc');
});

test('replacement plan does not subtract in-transit output already allocated from injection stock twice',async()=>{
 fixture();const handler=await api(),id=(await(await post(handler,body())).json()).documentId;
 ctx.sql.prepare("UPDATE injection_weekly_plans SET status='in_progress' WHERE id=?").run(id);
 ctx.sql.exec(`INSERT INTO warehouses(id,code,name) VALUES('INJ','WH-INJECTION','تزریق');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('INJ-OUT','INJ','C','قطعه واقعی','عدد',30,'INJ-LOT');
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name) VALUES('REQ-PART','REQ-PART','1405/08/01','M','MAT','ABS',1,'usr-arefnia','عارف‌نیا');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,injection_material_request_id,total_count,accepted_count,created_by_user_id,created_by_name) VALUES('WF-PART','injection','','','','1405/08/01','قطعه واقعی','REQ-PART',30,30,'usr-arefnia','عارف‌نیا');
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name) VALUES('Q-PART','Q-PART','injection','WF-PART','clean','قطعه واقعی',30,'INJ-LOT','usr-arefnia','عارف‌نیا');
 INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_by_user_id,created_by_name) VALUES('WF-PART','INJ','C','INJ-OUT',30,'usr-arefnia','عارف‌نیا');`);
 ctx.sql.prepare('INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES(?,?,?,?)').run('REQ-PART',id,'usr-arefnia','عارف‌نیا');
 const input={...body().lines[0],expectedShortage:50,targetCount:50};
 await ctx.db.batch(await injectionSupplyStatements(ctx.db,[input],ctx.user,{supersedingProgramIds:[id]}));
 await assert.rejects(()=>injectionSupplyStatements(ctx.db,[{...input,targetCount:51}],ctx.user,{supersedingProgramIds:[id]}),/هدف تزریق/);
});

test('superseded injection keeps old in-transit output without counting its old target twice',async()=>{
 fixture();const handler=await api(),oldId=(await(await post(handler,body())).json()).documentId;
 ctx.sql.prepare("UPDATE injection_weekly_plans SET status='in_progress' WHERE id=?").run(oldId);
 ctx.sql.exec(`INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name) VALUES('OLD-REQ','OLD-REQ','1405/08/01','M','MAT','ABS',1,'usr-arefnia','عارف‌نیا');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,injection_material_request_id,total_count,accepted_count,created_by_user_id,created_by_name) VALUES('OLD-WF','injection','','','','1405/08/01','قطعه واقعی','OLD-REQ',30,30,'usr-arefnia','عارف‌نیا');
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name) VALUES('OLD-Q','OLD-Q','injection','OLD-WF','clean','قطعه واقعی',30,'','usr-arefnia','عارف‌نیا');`);
 ctx.sql.prepare('INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES(?,?,?,?)').run('OLD-REQ',oldId,'usr-arefnia','عارف‌نیا');
 const line={...body().lines[0],targetCount:50};
 await assert.rejects(()=>injectionSupplyStatements(ctx.db,[line],ctx.user),/هدف تزریق/);
 const guards=await injectionSupplyStatements(ctx.db,[line],ctx.user,{supersedingProgramIds:[oldId]});
 await ctx.db.batch(guards);
 await assert.rejects(()=>injectionSupplyStatements(ctx.db,[line],ctx.user,{excludeProgramIds:[oldId],supersedingProgramIds:[oldId]}),/موجودی در راه/);
 const old=ctx.sql.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(oldId);
 ctx.sql.prepare(`INSERT INTO injection_weekly_plans(id,week_label,plan_id,product_name,target_count,announced_by_user_id,announced_by_name,status) VALUES('NEXT',?,?,?,?,?,?,'in_progress')`).run(old.week_label,old.plan_id,old.product_name,50,old.announced_by_user_id,old.announced_by_name);
 ctx.sql.prepare(`INSERT INTO injection_supply_links(program_row_id,order_id,bom_revision_id,catalog_item_id,source_shortage,source_lines,source_snapshot,created_by_user_id,created_by_name) SELECT 'NEXT',order_id,bom_revision_id,catalog_item_id,source_shortage,source_lines,source_snapshot,created_by_user_id,created_by_name FROM injection_supply_links WHERE program_row_id=?`).run(oldId);
 ctx.sql.prepare("UPDATE injection_weekly_plans SET status='superseded' WHERE id=?").run(oldId);
 ctx.sql.prepare("INSERT INTO injection_plan_successions(old_program_id,new_program_id,created_by_user_id,created_by_name) VALUES(?,'NEXT','usr-abdoli','عبدلی')").run(oldId);
 await assert.rejects(()=>injectionSupplyStatements(ctx.db,[{...line,targetCount:1}],ctx.user),/هدف تزریق/);
 ctx.sql.exec(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,injection_material_request_id,total_count,accepted_count,created_by_user_id,created_by_name) VALUES('NEXT-WF','injection','','','','1405/08/02','قطعه واقعی','OLD-REQ',20,20,'usr-arefnia','عارف‌نیا');
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,status,created_by_user_id,created_by_name) VALUES('NEXT-Q','NEXT-Q','injection','NEXT-WF','clean','قطعه واقعی',20,'','received','usr-arefnia','عارف‌نیا');
 INSERT INTO injection_workflow_program_links(workflow_record_id,program_row_id,created_by_user_id,created_by_name) VALUES('NEXT-WF','NEXT','usr-arefnia','عارف‌نیا');`);
 const later=await injectionSupplyStatements(ctx.db,[{...line,targetCount:20}],ctx.user);await ctx.db.batch(later);
 assert.throws(()=>ctx.sql.exec("DELETE FROM injection_workflow_program_links WHERE workflow_record_id='NEXT-WF'"),/IMMUTABLE/);
 assert.throws(()=>ctx.sql.prepare("UPDATE injection_plan_successions SET new_program_id='x' WHERE old_program_id=?").run(oldId),/IMMUTABLE/);
 assert.throws(()=>ctx.sql.prepare("DELETE FROM injection_plan_successions WHERE old_program_id=?").run(oldId),/IMMUTABLE/);
 assert.equal(ctx.sql.prepare("SELECT program_row_id FROM injection_material_program_links WHERE request_id='OLD-REQ'").get().program_row_id,oldId);
});

test('linked started program closes with injected quantity, cancels remaining, and keeps prior request and transit',async()=>{
 fixture();const handler=await api(),oldId=(await(await post(handler,body())).json()).documentId;
 ctx.sql.prepare("UPDATE injection_weekly_plans SET status='in_progress' WHERE id=?").run(oldId);
 ctx.sql.exec(`INSERT INTO master_definitions(id,category,code,name) VALUES('MAT2','material','MAT2','PC');
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,delivered_kg,delivery_original_kg,status,requested_by_user_id,requested_by_name) VALUES('HIST-REQ','HIST-REQ','1405/08/01','M','MAT','ABS',1,1,1,'delivered','usr-arefnia','عارف‌نیا');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,injection_material_request_id,total_count,accepted_count,created_by_user_id,created_by_name) VALUES('HIST-WF','injection','','','','1405/08/01','قطعه واقعی','HIST-REQ',30,30,'usr-arefnia','عارف‌نیا');
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name) VALUES('HIST-Q','HIST-Q','injection','HIST-WF','clean','قطعه واقعی',30,'','usr-arefnia','عارف‌نیا');`);
 ctx.sql.prepare('INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES(?,?,?,?)').run('HIST-REQ',oldId,'usr-arefnia','عارف‌نیا');
 const payload={...body(),...body().lines[0],action:'update',id:oldId,productName:'آپرکپ',partName:'آپرکپ',materialName:'PC',targetCount:50,confirmRemaining:true,editComment:'تغییر ماده و لغو باقیمانده'};
 const key=crypto.randomUUID(),saved=await post(handler,payload,key);assert.equal(saved.status,200,await saved.clone().text());const data=await saved.json();
 assert.equal(data.documentId,oldId);assert.equal(data.remainingCancelled,true);assert.equal(data.injectedQuantity,30);assert.equal(data.cancelledRemaining,50);
 assert.equal(ctx.sql.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(oldId).status,'completed');
 assert.deepEqual({...ctx.sql.prepare('SELECT material_name,target_count,status FROM injection_weekly_plans WHERE id=?').get(oldId)},{material_name:'ABS',target_count:80,status:'completed'});
 assert.equal(ctx.sql.prepare('SELECT program_row_id FROM injection_material_program_links WHERE request_id=?').get('HIST-REQ').program_row_id,oldId);
 assert.equal(ctx.sql.prepare('SELECT quantity FROM quality_releases WHERE id=?').get('HIST-Q').quantity,30);
 assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_plan_successions').get().n,0);
 assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,1);
 assert.equal(ctx.sql.prepare('SELECT catalog_item_id FROM injection_supply_links WHERE program_row_id=?').get(oldId).catalog_item_id,'C');
 const event=ctx.sql.prepare("SELECT summary,after_data,created_by_user_id FROM audit_events WHERE entity_id=? AND action='update' ORDER BY rowid DESC").get(oldId);
 assert.match(event.summary,/لغو باقی‌مانده/);assert.equal(event.created_by_user_id,'usr-abdoli');
 const after=JSON.parse(event.after_data);assert.equal(after.injectedQuantity,30);assert.equal(after.cancelledRemaining,50);assert.equal(after.closedWithoutSuccessor,true);
 const replay=await post(handler,payload,key);assert.equal(replay.status,200);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');assert.equal((await replay.json()).status,'completed');
 assert.equal((await post(handler,payload)).status,409);assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_plan_successions').get().n,0);assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,1);
 // Remaining coverage is cancelled, so the planner can register a new plan for the un-injected quantity.
 const next=body();next.lines[0].targetCount=50;next.lines[0].startDate='1405/08/10';next.lines[0].endDate='1405/08/12';const created=await post(handler,next);assert.equal(created.status,201,await created.clone().text());
 const tooMuch=body();tooMuch.lines[0].targetCount=51;tooMuch.lines[0].startDate='1405/08/13';tooMuch.lines[0].endDate='1405/08/15';assert.equal((await post(handler,tooMuch)).status,409);
})

test('linked identity change closes the old plan without requiring a new BOM catalog choice or successor',async()=>{
 fixture();const handler=await api();
 ctx.sql.exec(`INSERT INTO master_definitions(id,category,code,name) VALUES('M21','mold','TM21','پین و شفت');
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C51','ET051','شفت ۱۰','عدد'),('C52','ET052','شفت ۵','عدد');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('S51','clean','C51','شفت ۱۰','عدد',0),('S52','clean','C52','شفت ۵','عدد',0);
 INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R3','P',3,'archived');
 INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,unit,quantity) VALUES('L30','R3','قطعات','قطعه واقعی','ET014','C','عدد','1'),('L51','R3','قطعات','شفت ۱۰','ET051','C51','عدد','1'),('L52','R3','قطعات','شفت ۵','ET052','C52','عدد','1');
 UPDATE production_orders SET bom_revision_id='R3',bom_revision_no=3 WHERE id='O1';`);
 const initial=body();initial.lines[0].expectedBomRevisionId='R3';const created=await post(handler,initial);assert.equal(created.status,201,await created.clone().text());const oldId=(await created.json()).documentId;
 ctx.sql.prepare("UPDATE injection_weekly_plans SET status='in_progress' WHERE id=?").run(oldId);
 const p={...initial,...initial.lines[0],action:'update',id:oldId,moldCode:'TM21',partName:'پین و شفت',productName:'پین و شفت',targetCount:20,confirmRemaining:true,editComment:'تغییر قطعه',sourceCatalogItemId:''};
 const saved=await post(handler,p);assert.equal(saved.status,200,await saved.clone().text());const data=await saved.json();
 assert.equal(data.documentId,oldId);assert.equal(data.remainingCancelled,true);assert.equal(data.sourceChoices,undefined);
 assert.equal(ctx.sql.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(oldId).status,'completed');
 assert.equal(ctx.sql.prepare('SELECT mold_code,part_name FROM injection_weekly_plans WHERE id=?').get(oldId).mold_code,'TM01');
 assert.equal(ctx.sql.prepare('SELECT catalog_item_id FROM injection_supply_links WHERE program_row_id=?').get(oldId).catalog_item_id,'C');
 assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_plan_successions').get().n,0);assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,1);
})

test('a packaging shortage cannot become injection merely by selecting an active mold',async()=>{
 fixture('EP023');
 const r=await post(await api(),body());assert.equal(r.status,409,await r.clone().text());assert.match((await r.json()).error,/قالب/);
 assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,0);
});

test('mold change waits for the pending request, partial delivery, and a request approved during closing',async()=>{
 fixture();
 const handler=await api(),id=(await(await post(handler,body())).json()).documentId;
 ctx.sql.prepare("UPDATE injection_weekly_plans SET status='in_progress' WHERE id=?").run(id);
 const edit={...body(),...body().lines[0],action:'update',id,productName:'قالب دیگر',partName:'قالب دیگر',
  moldCode:'TM02',confirmRemaining:true,editComment:'تغییر قالب'};
 const insert=(requestId,status,approvedKg,deliveredKg)=> {
  ctx.sql.prepare(`INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,
   approved_kg,delivered_kg,delivery_original_kg,status,requested_by_user_id,requested_by_name)
   VALUES(?,?,'1405/08/01','M','MAT','ABS',60,?,?,?,?,'usr-arefnia','عارف‌نیا')`)
   .run(requestId,requestId,approvedKg,deliveredKg,deliveredKg||null,status);
  ctx.sql.prepare("INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES(?,?,'usr-arefnia','عارف‌نیا')").run(requestId,id);
 };
 const check=async(requestNo,undeliveredKg)=>{
  const response=await post(handler,edit);
  assert.equal(response.status,409,await response.clone().text());
  assert.deepEqual((await response.json()).materialBlockers,[{requestNo,undeliveredKg}]);
  assert.equal(ctx.sql.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(id).status,'in_progress');
 };
 insert('MR-60','requested',0,0);
 await check('MR-60',60);
 ctx.sql.exec("UPDATE injection_material_requests SET approved_kg=60,delivered_kg=20,delivery_original_kg=20,status='delivered' WHERE id='MR-60'");
 await check('MR-60',40);
 const settle=requestId=>ctx.sql.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name)
  VALUES(?,'injection','settle-undelivered','injection_material_request',?,'تغییر قالب','warehouse','انبار')`).run('injection-undelivered:'+requestId,requestId);
 settle('MR-60');
 const batch=ctx.db.batch.bind(ctx.db);
 ctx.db.batch=async statements=>{
  ctx.db.batch=batch;
  insert('MR-RACE','approved',60,0);
  return batch(statements);
 };
 await check('MR-RACE',60);
 settle('MR-RACE');
 const closed=await post(handler,edit);
 assert.equal(closed.status,200,await closed.clone().text());
 assert.equal((await closed.json()).status,'completed');
 assert.equal(ctx.sql.prepare("SELECT delivered_kg FROM injection_material_requests WHERE id='MR-60'").get().delivered_kg,20);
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


test('weekly suggestion uses exact warehouse stock and measured injection, then saves an atomic editable draft only',async()=>{
  fixture();
  const week=weeklyInjectionDays(isoToJalali(addIsoDays(jalaliToIso(todayInTehran()),7)),todayInTehran());
  const [firstDay,secondDay]=week.days.map(row=>row.date);
  ctx.sql.exec(`INSERT INTO warehouses(id,code,name) VALUES('INJ','WH-INJECTION','تزریق'),('RAW','WH-RAW','مواد اولیه');
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','MAT','ABS','کیلوگرم');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES
      ('ASSEMBLY-STOCK','assembly','C','قطعه واقعی','عدد',5),('INJECTION-STOCK','INJ','C','قطعه واقعی','عدد',15),
      ('INJECTION-OLD-STOCK','INJ','C','قطعه واقعی','عدد',0),
      ('RESIN-STOCK','RAW','MAT','ABS','کیلوگرم',1.5),('ASSEMBLY-RESIN','assembly','MAT','ABS','کیلوگرم',8);
    UPDATE inventory_items SET current_qty=10 WHERE id='S';
    INSERT INTO master_definitions(id,category,code,name) VALUES
      ('OTHER-COLOR','color','RED','قرمز'),('MD-M2','machine','M2','دستگاه دوم'),('MD-MOLD2','mold','TM02','U');
    INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,mold_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name)
      VALUES('SUG-REQ','SUG-REQ','1405/08/01','M','TM01','RESIN-STOCK','ABS',1,'usr-arefnia','عارف‌نیا'),
      ('SUG-OLD-REQ','SUG-OLD-REQ','1405/07/28','M2','TM01','RESIN-STOCK','ABS',1,'usr-arefnia','عارف‌نیا');
    INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,machine_code,mold_code,material_name,
      injection_material_request_id,total_count,accepted_count,cycle_seconds,material_kg,end_time,created_by_user_id,created_by_name)
      VALUES('SUG-WF','injection','','','','1405/08/01','آپرکپ','M','TM01','ABS','SUG-REQ',20,20,30,.3,'15:00','usr-arefnia','عارف‌نیا'),
      ('SUG-OLD-WF','injection','','','','1405/07/28','آپرکپ','M2','TM01','ABS','SUG-OLD-REQ',20,20,30,.9,'15:00','usr-arefnia','عارف‌نیا'),
      ('SUG-OTHER-MOLD','injection','','','','1405/07/29','U','M2','TM02','','',20,20,30,0,'15:00','usr-arefnia','عارف‌نیا');
    INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_by_user_id,created_by_name)
      VALUES('SUG-WF','INJ','C','INJECTION-STOCK',20,'usr-arefnia','عارف‌نیا'),
      ('SUG-OLD-WF','INJ','C','INJECTION-OLD-STOCK',20,'usr-arefnia','عارف‌نیا');
    INSERT INTO record_operation_details(record_id,record_type,details_json)
      VALUES('SUG-WF','production','{"injection":{"colorName":"","consumption":{"version":1,"cavities":4,"shots":5,"pieceWeightGrams":10,"materialUsedKg":0.3}}}'),
      ('SUG-OLD-WF','production','{"injection":{"colorName":"","consumption":{"version":1,"cavities":4,"shots":5,"pieceWeightGrams":10,"materialUsedKg":0.9}}}');
  `);
  const upcoming=()=>readWeeklyInjectionContext(ctx.db,{date:'1405/09/14',today:'1405/09/06'});
  const budget=context=>context.demands.find(row=>row.sourceOrderId==='O1')?.materialBudgetKg;
  assert.equal(budget(await upcoming()),.78);
  ctx.sql.exec('SAVEPOINT preweek_mold_claim');
  try {
    ctx.sql.exec(`INSERT INTO injection_weekly_plans
      (id,week_label,plan_id,product_name,target_count,machine_code,mold_code,start_date,end_date,status,announced_by_user_id,announced_by_name)
      VALUES('SUG-CLAIM','تعهد قبلی','','آپرکپ',10,'M2','TM01','1405/09/08','1405/09/08','announced','usr-abdoli','عبدلی')`);
    const claimed=await upcoming();
    assert.equal(claimed.mounted.some(row=>row.moldCode==='TM01'),false,'a pre-week announced move leaves either device unverified');
    assert.equal(budget(claimed),.5,'the old unprofiled pair must not inflate its gross allocation');
  } finally {
    ctx.sql.exec('ROLLBACK TO preweek_mold_claim; RELEASE preweek_mold_claim');
  }

  const handler=await api();
  const actual=await handler.GET(new Request('http://test/api/injection-weekly-plans?suggestion='+firstDay));
  assert.equal(actual.status,200,await actual.clone().text());
  const observed=await actual.json();
  assert.equal(observed.rows[0]?.setupMinutes,0,JSON.stringify(observed.held));
  assert.equal(observed.rows[0]?.startDate,firstDay,'actual same mold is ready without a changeover profile');
  ctx.sql.prepare(`INSERT INTO injection_weekly_plans
    (id,week_label,plan_id,product_name,target_count,machine_code,mold_code,start_date,end_date,status,announced_by_user_id,announced_by_name)
    VALUES('SUG-BUSY','تعهد قبلی','','آپرکپ',10,'M','TM01',?,?,'approved','usr-abdoli','عبدلی')`).run(firstDay,firstDay);

  const query=new URLSearchParams({suggestion:secondDay,planningMonth:'1405/08',planningProduct:'تروکار 10 دوقلو'});
  const get=()=>handler.GET(new Request('http://test/api/injection-weekly-plans?'+query));
  const count=()=>ctx.sql.prepare("SELECT COUNT(*) n FROM injection_weekly_plans WHERE status='draft'").get().n;
  const originalUser=ctx.user;
  ctx.user={...originalUser,accessResolved:true,permissions:[{viewId:'injection-plan',canView:1,canRecord:1},{viewId:'injection-plan:shortage',canView:1}]};
  assert.equal((await get()).status,403,'planner also needs material-needs view');
  ctx.user=originalUser;
  const aggregate=(await(await get()).json()).rows.find(row=>row.sourceOrderId==='O1');
  assert.deepEqual(aggregate.coverage,[{warehouseCode:'',kind:'raw',quantity:30}],
    'shortage planning without warehouse scope does not expose individual warehouses');
  ctx.sql.exec(`INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view)
    VALUES('SUG-ACL-1','assembly','usr-abdoli',1),('SUG-ACL-2','clean','usr-abdoli',1),('SUG-ACL-3','INJ','usr-abdoli',1);`);
  const beforeRead=ctx.sql.prepare('SELECT total_changes() n').get().n;
  const preview=await get();
  assert.equal(preview.status,200,await preview.clone().text());
  const data=await preview.json();
  assert.equal(data.weekStart,firstDay);
  assert.equal(ctx.sql.prepare('SELECT total_changes() n').get().n,beforeRead,'preview is read-only');
  const row=data.rows.find(row=>row.sourceOrderId==='O1');
  assert.ok(row,JSON.stringify(data.held));
  assert.equal(row.startDate,secondDay,'legacy machine code occupies the first day');
  assert.equal(row.expectedShortage,50);
  assert.equal(row.expectedBomRevisionId,'R1');
  assert.deepEqual(row.coverage.sort((a,b)=>a.quantity-b.quantity),[
    {warehouseCode:'WH-ASSEMBLY',kind:'raw',quantity:5},
    {warehouseCode:'WH-CLEAN',kind:'raw',quantity:10},
    {warehouseCode:'WH-INJECTION',kind:'raw',quantity:15},
  ]);
  assert.equal(row.setupMinutes,0);
  assert.equal(row.cavities,4);
  assert.deepEqual(row.options,[{machineCode:'دستگاه آزمون',moldCode:'TM01'}],
    'a verified rate on another machine must not make an impossible unprofiled pair selectable');
  assert.deepEqual(data.rows.map(row=>[row.targetCount,row.materialKg]),[[50,.78],[48,.72]],
    'an unreachable unprofiled high-use pair must not reserve shared resin ahead of the eligible pair');

  const draft={...body(),suggestion:{weekStart:data.weekStart,revision:data.revision,month:'1405/08',product:'تروکار 10 دوقلو'},lines:[{...row,targetCount:8,colorName:'قرمز',estimatedHours:999}]};
  const rejected=await post(handler,{...draft,lines:[{...draft.lines[0],startDate:firstDay,endDate:firstDay}]});
  assert.equal(rejected.status,409,await rejected.clone().text());
  assert.equal((await rejected.json()).code,'INJECTION_SUGGESTION_INVALID');
  assert.equal(count(),0);

  const batch=ctx.db.batch.bind(ctx.db);
  ctx.db.batch=async statements=>{
    ctx.sql.exec(`INSERT INTO injection_changeover_times(machine_id,machine_definition_code,machine_name,mold_id,mold_code,mold_name,remove_minutes,setup_minutes,revision,actor_user_id,actor_name)
      VALUES('MD-M','M','دستگاه آزمون','MD-MOLD','TM01','آپرکپ',8,13,1,'usr-arefnia','عارف‌نیا');`);
    return batch(statements);
  };
  const race=await post(handler,draft);
  ctx.db.batch=batch;
  assert.equal(race.status,409,await race.clone().text());
  assert.equal((await race.json()).code,'INJECTION_SUGGESTION_STALE');
  assert.equal(count(),0);
  assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,0);

  const updated=await(await get()).json();
  assert.notEqual(updated.revision,data.revision,'a related changeover revision stales the proposal');
  ctx.sql.exec('UPDATE operation_revision SET revision=revision+1 WHERE id=1');
  const unrelated=await(await get()).json();
  assert.equal(unrelated.revision,updated.revision,'unrelated ERP writes do not force a new preview');
  draft.suggestion.revision=updated.revision;
  const key=crypto.randomUUID(),saved=await post(handler,draft,key);
  assert.equal(saved.status,201,await saved.clone().text());
  const result=await saved.json();
  assert.equal(result.status,'draft');
  assert.equal(result.plans[0].targetCount,8);
  assert.equal(result.plans[0].estimatedMinutes,1);
  assert.equal(result.plans[0].colorName,'');
  assert.equal(result.plans[0].sourceBomRevisionId,'R1');
  assert.equal(count(),1);
  assert.equal((await post(handler,draft,key)).headers.get('Idempotency-Status'),'replayed');
  assert.equal((await post(handler,draft)).status,409,'a different operation cannot reuse a stale proposal');
  assert.equal(count(),1);
});


test('an intervening elapsed job cannot prove the last observed mold stayed mounted', async()=>{
  fixture();
  ctx.sql.exec(`INSERT INTO master_definitions(id,category,code,name) VALUES('MD-MOLD-U','mold','TM02','U');
    INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,machine_code,mold_code,
      total_count,accepted_count,end_time,created_by_user_id,created_by_name)
      VALUES('MOUNT-REPORT','injection','','','','1405/09/05','آپرکپ','M','TM01',20,20,'16:00','usr-arefnia','عارف‌نیا');
    INSERT INTO injection_weekly_plans(id,week_label,plan_id,product_name,target_count,machine_code,mold_code,start_date,end_date,status,announced_by_user_id,announced_by_name)
      VALUES('MOUNT-PROGRAM','هفته نمونه','','U',10,'M','TM02','1405/09/06','1405/09/06','completed','usr-abdoli','عبدلی');`);
  const read=(date,today)=>readWeeklyInjectionContext(ctx.db,{date,today});
  const latest=()=>read('1405/09/07','1405/09/07');
  const mounted=context=>context.mounted.find(row=>row.machineCode==='دستگاه آزمون')?.moldCode;
  assert.equal(mounted(await latest()),undefined,'an elapsed plan for a different mold after the physical report leaves opening mold unknown');
  ctx.sql.exec("UPDATE injection_weekly_plans SET mold_code='TM01' WHERE id='MOUNT-PROGRAM'");
  assert.equal(mounted(await latest()),'TM01','an elapsed plan for the only mold already observed does not introduce a conflict');
  ctx.sql.exec("UPDATE injection_weekly_plans SET replacement_mold_code='TM02' WHERE id='MOUNT-PROGRAM'");
  assert.equal(mounted(await latest()),undefined,'an unverified replacement can invalidate the prior mounted state');
  ctx.sql.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('MD-M2','machine','M2','دستگاه دوم'); UPDATE injection_weekly_plans SET machine_code='M2',replacement_mold_code='' WHERE id='MOUNT-PROGRAM'");
  assert.equal(mounted(await latest()),undefined,'an intervening booking of the same physical mold on another machine invalidates the old state');
  ctx.sql.exec("UPDATE injection_weekly_plans SET machine_code='M',mold_code='TM02',start_date='1405/09/04',end_date='1405/09/04' WHERE id='MOUNT-PROGRAM'");
  assert.equal(mounted(await latest()),'TM01','a newer physical report is authoritative');
  ctx.sql.exec("UPDATE injection_weekly_plans SET start_date='1405/09/07',end_date='1405/09/07',status='in_progress' WHERE id='MOUNT-PROGRAM'");
  assert.equal(mounted(await latest()),undefined,'the unelapsed portion of today cannot prove which mold is mounted tomorrow');
  assert.equal(mounted(await read('1405/09/14','1405/09/06')),'TM02','a confirmed future slot predicts the mount for a later week');
  const preweek=()=>read('1405/09/14','1405/09/06');
  ctx.sql.exec("UPDATE injection_weekly_plans SET machine_code='M2',mold_code='TM01',status='draft' WHERE id='MOUNT-PROGRAM'");
  assert.equal(mounted(await preweek()),'TM01','a draft on the other machine is not transfer evidence');
  ctx.sql.exec("UPDATE injection_weekly_plans SET status='approved' WHERE id='MOUNT-PROGRAM'");
  assert.deepEqual((await preweek()).mounted.map(row=>[row.machineCode,row.moldCode]),[['دستگاه دوم','TM01']],
    'one unambiguous confirmed later slot can move the mold');
  ctx.sql.exec(`INSERT INTO master_definitions(id,category,code,name) VALUES('MD-M3','machine','M3','دستگاه سوم');
    INSERT INTO injection_weekly_plans(id,week_label,plan_id,product_name,target_count,machine_code,mold_code,start_date,end_date,status,announced_by_user_id,announced_by_name)
      VALUES('MOUNT-OVERLAP','هفته نمونه','','آپرکپ',20,'M3','TM01','1405/09/07','1405/09/08','in_progress','usr-abdoli','عبدلی');`);
  assert.deepEqual((await preweek()).mounted,[],'both overlapping confirmations are uncertain, even with different end dates');
});


test('PPC can schedule the same pinned clip component across recode from an already-issued six-unit BOM',async()=>{
 for(const [mold,size,oldCode,code,id] of [['CM01','M','HPA-M','EC001','CAT-6F8CE2D3-F'],['CM04','L','HPA-L','EC002','CAT-1C49E196-B'],['CM07','XL','HPA-XL','EC003','CAT-34145F52-F']]){
  fixture('SYNTH-OTHER');
  ctx.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,'قطعه کلیپس آزمون','عدد')").run(id,oldCode);
  ctx.sql.exec("INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('CLIP-ISSUED','P',3,'archived')");
  ctx.sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES('CLIP-LINE','CLIP-ISSUED','قطعه کلیپس آزمون',?,?,'عدد','6')").run(oldCode,id);
  ctx.sql.exec(`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
   VALUES('CLIP-ORDER','CLIP-ORDER','PLAN','PLAN','تروکار 10 دوقلو','CLIP-ISSUED',3,'1405/08/01',80,'یزدان','usr-abdoli','عبدلی')`);
  ctx.sql.prepare("INSERT INTO master_definitions(id,category,code,name) VALUES(?,'mold',?,?)").run(mold,mold,`کلیپس ${size}`);
  ctx.sql.exec(`INSERT INTO warehouses(id,code,name) VALUES('INJ','WH-INJECTION','تزریق'),('RAW','WH-RAW','مواد اولیه');
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','MAT','ABS','کیلوگرم');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES
    ('CLIP-STOCK','INJ','${id}','قطعه کلیپس آزمون','عدد',0,'OLD-CLIP-LOT'),('RESIN','RAW','MAT','ABS','کیلوگرم',5,'RAW-LOT');
   INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,mold_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name)
    VALUES('REQ','REQ','1405/08/01','M','${mold}','RESIN','ABS',1,'usr-arefnia','عارف‌نیا');
   INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,machine_code,mold_code,material_name,
    injection_material_request_id,total_count,accepted_count,cycle_seconds,material_kg,end_time,created_by_user_id,created_by_name)
    VALUES('CLIP-REPORT','injection','','','','1405/08/01','کلیپس','M','${mold}','ABS','REQ',20,20,30,.02,'15:00','usr-arefnia','عارف‌نیا');
   INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_by_user_id,created_by_name)
    VALUES('CLIP-REPORT','INJ','${id}','CLIP-STOCK',20,'usr-arefnia','عارف‌نیا');`);
  // The Large source sheet has cavities but no verified grams-per-piece; the
  // isolated fixture gives it recorded inputs rather than borrowing a size.
  if(size==='L')ctx.sql.exec(`INSERT INTO record_operation_details(record_id,record_type,details_json)
   VALUES('CLIP-REPORT','production','{"injection":{"consumption":{"version":1,"cavities":4,"shots":5,"pieceWeightGrams":0.3,"materialUsedKg":0.02}}}');`);
  const week=weeklyInjectionDays(isoToJalali(addIsoDays(jalaliToIso(todayInTehran()),7)),todayInTehran());
  const handler=await api();
  const suggest=async()=>{
   const response=await handler.GET(new Request('http://test/api/injection-weekly-plans?suggestion='+week.days[0].date));
   assert.equal(response.status,200,await response.clone().text());
   const data=await response.json(),row=data.rows.find(row=>row.sourceOrderId==='CLIP-ORDER');
   assert.ok(row,JSON.stringify(data.held));
   assert.deepEqual([row.sourceCatalogItemId,row.moldCode,row.cavities,row.expectedShortage],[id,mold,4,480]);
   return {...body(),suggestion:{weekStart:data.weekStart,revision:data.revision},lines:[{...row,targetCount:8}]};
  };
  const oldProposal=await suggest();
  const input={...body().lines[0],sourceOrderId:'CLIP-ORDER',expectedBomRevisionId:'CLIP-ISSUED',sourceCatalogItemId:id,expectedShortage:480,targetCount:480,moldCode:mold};
  await ctx.db.batch(await injectionSupplyStatements(ctx.db,[input],ctx.user));
  ctx.sql.prepare('UPDATE inventory_catalog SET code=? WHERE id=?').run(code,id);
  ctx.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('FINISHED',?,'محصول نهایی','عدد')").run(oldCode);
  await ctx.db.batch(await injectionSupplyStatements(ctx.db,[input],ctx.user));
  await assert.rejects(()=>injectionSupplyStatements(ctx.db,[{...input,sourceCatalogItemId:'FINISHED'}],ctx.user),/کسری/);
  const freshProposal=await suggest(),stale=await post(handler,oldProposal);
  assert.equal(stale.status,409,await stale.clone().text());
  const saved=await post(handler,freshProposal);
  assert.equal(saved.status,201,await saved.clone().text());
  const link=ctx.sql.prepare('SELECT catalog_item_id,bom_revision_id FROM injection_supply_links').get();
  assert.deepEqual({...link},{catalog_item_id:id,bom_revision_id:'CLIP-ISSUED'});
  const historical=ctx.sql.prepare("SELECT item_code,catalog_item_id,quantity FROM bom_lines WHERE id='CLIP-LINE'").get();
  assert.deepEqual({...historical},{item_code:oldCode,catalog_item_id:id,quantity:'6'});
 }
});
