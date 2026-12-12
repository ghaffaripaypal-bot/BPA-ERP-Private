import test from 'node:test';import assert from 'node:assert/strict';import ts from'typescript';import{readFileSync}from'node:fs';
import{setup}from'./helpers/production-supply-db.mjs';
import{materialsKeeperRole,warehouseExistingNetworkReadScope}from'../app/lib/jk4-access-names.mjs';
const root=new URL('../',import.meta.url),moduleUrl=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');let ctx;
const runtimeSchemaExport='export {runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';';
globalThis.__supplyApi={get db(){return ctx.db;},get user(){return ctx.user;},permission(u,view,action){if(ctx.denied||(!['usr-abdoli','usr-milad-zamani'].includes(u.id)&&action!=='view'))throw Error('ROLE_PERMISSION_DENIED');}};
async function load(path){let s=readFileSync(new URL(path,root),'utf8');s=s.replace("'../../../db/purchase-access'",JSON.stringify(moduleUrl('export const purchaseReadScope=async()=>({sql:"0",args:[]});')));s=s.replaceAll('"../../../db"',JSON.stringify(moduleUrl('export const getD1=()=>globalThis.__supplyApi.db;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(moduleUrl(runtimeSchemaExport+'export const getRuntimeD1=()=>globalThis.__supplyApi.db;'))).replaceAll('"../../../db/auth"',JSON.stringify(moduleUrl(`export const requireSessionUser=async()=>{const u=globalThis.__supplyApi.user;if(!u)throw Error('AUTH_REQUIRED');return u;};export const requireRolePermission=async(u,v,a)=>globalThis.__supplyApi.permission(u,v,a);export const hasRolePermission=async()=>false;export const isProductionPlanner=u=>['usr-abdoli','usr-milad-zamani'].includes(u.id);export const isProductionManager=u=>u.id==='usr-milad-zamani';`)));s=s.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL(path,root)).href));return import(moduleUrl(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
function fixture(itemCode='ET-REAL'){ctx?.sql.close();ctx={...setup({itemCode}),user:{id:'usr-abdoli',displayName:'عبدلی',roleTitle:'برنامه‌ریزی PPC',permissions:[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}]},denied:false};ctx.sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-yazdan','supply-yazdan','یزدان','سرپرست تولید');INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/08','تروکار 10 دوقلو',1000,'1405/08/01','1405/08/30','usr-milad-zamani','مدیر');`);}
const post=(api,body,key=crypto.randomUUID())=>api.POST(new Request('http://test/api/production-supply',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)}));

test('both APIs suppress all derived uncertain quantities and hidden stock identity',async()=>{
 fixture();ctx.sql.exec(`UPDATE inventory_items SET current_qty=0 WHERE id='S';
  INSERT INTO warehouses(id,code,name) VALUES('HIDDEN-W','HIDDEN-CODE','انبار مخفی 947');
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V-H','HASH','1405/08/01','آزمون','T','آزمون');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V-H','raw','trocar','قطعه','raw','C','ET-REAL','عدد','linked'),('V-H','mod','trocar','ماژول','module','','','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V-H','mod','raw',1,1);
  INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number) VALUES('SECRET-ID','HIDDEN-W','نام اختصاصی 947','assembly_module','رول',30,'SECRET-LOT');
  INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('SECRET-ID','V-H','mod');`);
 ctx.user={id:'unprivileged',roleTitle:'کارمند اداری',permissions:[{viewId:'material-needs',canView:1}]};
 for(const variant of ['wrong-unit','unmapped-content']){
  if(variant==='unmapped-content')ctx.sql.exec("UPDATE inventory_items SET unit='عدد' WHERE id='SECRET-ID';DROP TRIGGER assembly_flow_entity_no_update;UPDATE assembly_flow_entities SET stock_status='unmapped' WHERE version_id='V-H' AND entity_key='raw'");
  for(const [path,view] of [['material-needs','app/api/material-needs/route.ts'],['production-supply','app/api/production-supply/route.ts']]){
  const response=await(await load(view)).GET(new Request('http://test/api/'+path));assert.equal(response.status,200,await response.clone().text());const data=await response.json();
  const serialized=JSON.stringify(data);for(const secret of ['HIDDEN-W','HIDDEN-CODE','انبار مخفی 947','SECRET-ID','نام اختصاصی 947','SECRET-LOT'])assert.ok(!serialized.includes(secret),secret);
  const numbers=value=>typeof value==='number'?[value]:Array.isArray(value)?value.flatMap(numbers):value&&typeof value==='object'?Object.values(value).flatMap(numbers):[];
  assert.ok(!numbers(data).includes(30),'hidden stock quantity leaked separately');
  const line=(data.supplyOrders||data.orders).find(o=>o.id==='O1').lines[0];
  for(const field of ['moduleOffset','rawRequired','allocated','shortage','stock','reserved','physicalStockCeiling','preproductionCeiling','purchaseUncoveredQuantity','purchaseGlobalUncoveredQuantity','expectedShortage','orderCoverage'])assert.equal(line[field],null,field);
  assert.equal(line.purchaseEligible,false);
  if(data.rows){const row=data.rows.find(x=>x.catalogItemId==='C');for(const field of ['moduleOffset','rawRequired','allocated','shortage','purchaseUncoveredQuantity','expectedShortage','orderCoverage'])assert.equal(row[field],null,field);}
  }
 }
});

test('MRP nets stock across authorized active warehouses once for competing orders',async()=>{
 fixture();
 ctx.sql.exec(`INSERT INTO warehouses(id,code,name,is_active) VALUES('WHL','WH-LABEL','لیبل',1),('WHOLD','WH-OLD','قدیمی',0);
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES
 ('LABEL','WHL','C','قطعه واقعی','عدد',25,'LABEL-1'),('OLD','WHOLD','C','قطعه واقعی','عدد',500,'OLD-1');`);
 const api=await load('app/api/material-needs/route.ts');
 ctx.user={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر تولید',permissions:[{viewId:'material-needs',canView:1}]};
 const before=ctx.sql.prepare('SELECT total_changes() n').get().n;
 const res=await api.GET(new Request('http://test/api/material-needs'));assert.equal(res.status,200,await res.clone().text());
 const data=await res.json(),a=data.supplyOrders.find(o=>o.id==='O1').lines[0],b=data.supplyOrders.find(o=>o.id==='O2').lines[0];
 assert.equal(a.stock,125);assert.equal(a.shortage,0);assert.equal(b.shortage,5);
 assert.equal(ctx.sql.prepare('SELECT total_changes() n').get().n,before);
});

test('two users of one permitted role receive the same aggregate without private warehouse details',async()=>{
 fixture();ctx.sql.exec(`INSERT INTO warehouses(id,code,name,is_active) VALUES('PRIVATE','WH-PRIVATE','خصوصی',1);
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('PRIVATE-ROW','PRIVATE','C','قطعه واقعی','عدد',25);`);
 const api=await load('app/api/material-needs/route.ts'),read=async id=>{ctx.user={id,roleTitle:'نقش تست',permissions:[{viewId:'material-needs',canView:1}]};const res=await api.GET(new Request('http://test/api/material-needs'));assert.equal(res.status,200);return res.json();};
 const first=await read('test-person-a'),second=await read('test-person-b');
 for(const result of [first,second]){
  const [a,b]=['O1','O2'].map(id=>result.supplyOrders.find(o=>o.id===id).lines[0]);
  assert.equal(a.stock,125);assert.equal(a.shortage,0);assert.equal(b.shortage,5);
  assert.ok(!JSON.stringify(result).includes('WH-PRIVATE'));assert.ok(!JSON.stringify(result).includes('PRIVATE-ROW'));
 }
});

test('planning role alone does not grant a purchase destination warehouse',async()=>{
 fixture();const {purchaseSourceWarehouses}=await import('../app/lib/purchase-shortage-source.mjs');
 const permissions=[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}];
 for(const id of ['usr-abdoli','second-planner'])assert.deepEqual(await purchaseSourceWarehouses(ctx.db,{id,roleTitle:'برنامه‌ریزی PPC',permissions},false),[]);
 const restricted=await purchaseSourceWarehouses(ctx.db,{id:'usr-abdoli',roleTitle:'نقش بدون دسترسی',permissions:[]},false);
 assert.deepEqual(restricted,[]);
});

test('role sees aggregate shortage while raw stock rows of other warehouses remain private',async()=>{
 fixture();
 ctx.sql.exec(`UPDATE warehouses SET code='WH-OLD-TEST' WHERE id='assembly';
  INSERT INTO warehouses(id,code,name,is_active) VALUES
  ('WHS-WH-ASSEMBLY','WH-ASSEMBLY','مونتاژ',1),
  ('WHS-CDF2A3F3','WH01','قدیمی',0),
  ('unexpected','OTHER','خارج از مجوز',1);
  UPDATE inventory_items SET warehouse_id='WHS-WH-ASSEMBLY' WHERE id='S';
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES
  ('ARCHIVED','WHS-CDF2A3F3','C','قطعه واقعی','عدد',200,'ARCHIVED'),
  ('OTHER','unexpected','C','قطعه واقعی','عدد',300,'OTHER');`);
 ctx.user={id:'synthetic-warehouse',roleTitle:materialsKeeperRole,permissions:[
  {viewId:'warehouse',canView:1},{viewId:'material-needs',canView:1},
  {viewId:warehouseExistingNetworkReadScope,canView:1}]};
 const material=await load('app/api/material-needs/route.ts'),supply=await load('app/api/production-supply/route.ts');
 const read=async(api,path)=>{
  const response=await api.GET(new Request('http://test/api/'+path));
  assert.equal(response.status,200);
  return response.json();
 };
 let result=await read(material,'material-needs');
 assert.deepEqual(result.items.map(({id})=>id),['S']);
 assert.equal(result.catalogItems.find(({id})=>id==='C').onHandQty,100);
 assert.equal(result.parentPlanVisible,false);
 assert.ok(result.supplyOrders.length>0);
 assert.ok(result.supplyOrders.every(order=>!Object.hasOwn(order,'planMonth')));
 const projected=await read(supply,'production-supply?orderId=O1');
 assert.equal(projected.orders[0].lines[0].stock,400);
 assert.ok(!JSON.stringify(projected).includes('unexpected'));
 assert.ok(!JSON.stringify(projected).includes('خارج از مجوز'));
 assert.equal(projected.canEditPriority,false);
 assert.equal(projected.canCancelOrder,false);
 ctx.user.permissions.pop();
 result=await read(material,'material-needs');
 assert.deepEqual(result.items,[]);
 assert.equal((await read(supply,'production-supply?orderId=O1')).orders[0].lines[0].stock,400);
});

test('MRP supplies exact mold choices without dropping other needs or writing data',async()=>{
 fixture('ET014');ctx.sql.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('TM01','mold','TM01','آپرکپ')");
 const api=await load('app/api/material-needs/route.ts'),before=ctx.sql.prepare('SELECT total_changes() n').get().n;
 let response=await api.GET(new Request('http://test/api/material-needs'));assert.equal(response.status,200,await response.clone().text());
 let result=await response.json();assert.ok(result.supplyOrders.length>0);assert.equal(result.supplyOrders[0].lines[0].injection.molds[0].code,'TM01');
 assert.equal(result.parentPlanVisible,true);
 assert.equal(result.supplyOrders.find(order=>order.id==='O1')?.planMonth,'1405/08');
 assert.equal(ctx.sql.prepare('SELECT total_changes() n').get().n,before);
 ctx.sql.exec("UPDATE master_definitions SET is_active=0 WHERE code='TM01'");
 response=await api.GET(new Request('http://test/api/material-needs'));result=await response.json();
 assert.ok(result.supplyOrders[0].lines.length>0);assert.equal(result.supplyOrders[0].lines[0].injection.status,'unavailable');
});
test('shortage drafting requires its own role grant independently of warehouse detail access',async()=>{
 fixture('ET014');
 const api=await load('app/api/material-needs/route.ts');
 const read=async()=>{const r=await api.GET(new Request('http://test/api/material-needs'));assert.equal(r.status,200,await r.clone().text());return r.json();};
 const root={viewId:'injection-plan',canView:1,canRecord:1};
 const shortage={viewId:'injection-plan:shortage',canView:1};
 ctx.user={id:'test-drafter',displayName:'آزمون',roleTitle:'کارمند اداری',permissions:[root,shortage]};
 assert.equal((await read()).canDraftInjection,true);
 ctx.sql.exec("UPDATE warehouses SET keeper_user_id='test-drafter'");
 let result=await read();assert.equal(result.canDraftInjection,true);assert.equal(result.canReserve,false);assert.ok(result.supplyOrders.some(order=>order.id==='O1'));
 ctx.user.permissions=[root];
 result=await read();assert.equal(result.canDraftInjection,false);assert.equal(result.canReserve,false);
});
test('a cleanroom request racing cancellation keeps the order and its reservations intact',async()=>{
 fixture();const api=await load('app/api/production-supply/route.ts');await ctx.db.batch((await(await import('../app/lib/production-supply.mjs')).reserveOrderStatements(ctx.db,'O1',ctx.user)).statements);const batch=ctx.db.batch;ctx.db.batch=async ss=>{ctx.sql.exec("INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name) VALUES('RACE','RACE','O1','DT1','تروکار 10 دوقلو','R1',1,'clean','1405/08/01','usr-yazdan','یزدان')");return batch(ss);};
 const r=await post(api,{action:'cancel-order',orderId:'O1',reason:'لغو با علت آزمایشی'});assert.equal(r.status,409);assert.equal(ctx.sql.prepare("SELECT status FROM production_orders WHERE id='O1'").get().status,'released');assert.equal(ctx.sql.prepare("SELECT SUM(quantity-fulfilled_qty) q FROM stock_reservations WHERE source_id='O1' AND status='active'").get().q,80);
});
test('issuing an order preserves exact BOM and stock without creating a production reservation',async()=>{fixture();const api=await load('app/api/production-orders/route.ts');const r=await post(api,{planId:'PLAN',bomRevisionId:'R2',workDate:'1405/08/01',targetCount:20,responsibleName:'یزدان'});assert.equal(r.status,201,await r.clone().text());const d=await r.json();assert.equal(ctx.sql.prepare("SELECT COUNT(*) qty FROM stock_reservations WHERE source_id=? AND status='active'").get(d.order.id).qty,0);assert.equal(ctx.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,100);});
test('issuing a production order retries once and rejects a changed payload with the same key',async()=>{
 fixture();
 const api=await load('app/api/production-orders/route.ts'),key=crypto.randomUUID();
 const payload={planId:'PLAN',bomRevisionId:'R2',workDate:'1405/08/01',targetCount:20,responsibleName:'یزدان'};
 const first=await post(api,payload,key),created=(await first.json()).order;
 assert.equal(first.status,201);assert.equal(first.headers.get('Idempotency-Status'),'committed');
 const retry=await post(api,payload,key);
 assert.equal(retry.status,200);assert.equal(retry.headers.get('Idempotency-Status'),'replayed');
 assert.equal((await retry.json()).order.id,created.id);
 assert.equal((await post(api,{...payload,targetCount:21},key)).status,409);
 assert.equal(ctx.sql.prepare("SELECT COUNT(*) n FROM production_orders WHERE id NOT IN ('O1','O2')").get().n,1);
 assert.equal(ctx.sql.prepare("SELECT COUNT(*) n FROM user_notifications WHERE target_view='work-orders'").get().n,1);
});
test('manager BOM exception on an unstarted order preserves the approved version without a new reservation',async()=>{
 fixture();ctx.user={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر تولید'};
 const api=await load('app/api/production-orders/route.ts'),r=await post(api,{action:'change-bom',id:'O1',bomRevisionId:'R2',expectedBomRevisionId:'R1',changeReason:'استثنای مصوب مدیر پیش از شروع'});assert.equal(r.status,200,await r.clone().text());
 assert.equal(ctx.sql.prepare("SELECT bom_revision_id FROM production_orders WHERE id='O1'").get().bom_revision_id,'R2');assert.equal(ctx.sql.prepare("SELECT COUNT(*) q FROM stock_reservations WHERE source_id='O1' AND status='active'").get().q,0);assert.equal(ctx.sql.prepare("SELECT COUNT(*) n FROM production_stock_allocations a JOIN stock_reservations r ON r.id=a.reservation_id WHERE r.source_id='O1' AND r.status='active' AND a.bom_revision_id='R1'").get().n,0);assert.equal(ctx.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,100);
});
test('supply projection uses issued R1, retires reserve, and preserves authorized cancellation',async()=>{fixture();let api=null;try{api=await load('app/api/production-supply/route.ts');}catch{ /* best-effort: failure is intentionally ignored */ }assert.ok(api,'Supply API is required');let r=await post(api,{action:'reserve',orderId:'O1'});assert.equal(r.status,410,await r.clone().text());ctx.user={id:'warehouse',displayName:'انباردار',roleTitle:'انباردار'};ctx.sql.exec("UPDATE warehouses SET keeper_user_id='warehouse' WHERE id='clean'");assert.equal((await post(api,{action:'reserve',orderId:'O2'})).status,403);const d=await(await api.GET(new Request('http://test/api/production-supply'))).json();assert.equal(d.orders.find(o=>o.id==='O2').lines[0].shortage,30);assert.ok(!JSON.stringify(d).includes('targetCount":1000'));ctx.user={id:'usr-abdoli',displayName:'عبدلی',roleTitle:'برنامه‌ریزی PPC',permissions:[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}]};r=await post(api,{action:'cancel-order',orderId:'O1',reason:'لغو باقی‌مانده با حفظ سابقه'});assert.equal(r.status,200,await r.clone().text());assert.equal(ctx.sql.prepare("SELECT status FROM production_orders WHERE id='O1'").get().status,'cancelled');assert.equal(ctx.sql.prepare("SELECT COUNT(*) n FROM stock_reservations WHERE source_id='O1' AND status='active'").get().n,0);});


test('MRP masks inconsistent unit for all roles without revealing hidden warehouse details',async()=>{
 fixture();
 ctx.sql.exec(`UPDATE production_orders SET target_count=130 WHERE id='O1';
 INSERT INTO warehouses(id,code,name,is_active) VALUES('LABEL','WH-LABEL','انبار لیبل',1),('ARCH-LABEL','WH-LABEL-OLD','لیبل غیرفعال',0);
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES
 ('LABEL-A','LABEL','C','قطعه واقعی','عدد',51,'LOT-A'),
 ('LABEL-B','LABEL','C','قطعه واقعی','عدد',4,'LOT-B'),
 ('LABEL-OTHER-UNIT','LABEL','C','قطعه واقعی','رول',45,'LOT-C'),
 ('INACTIVE-LABEL','ARCH-LABEL','C','قطعه واقعی','عدد',90,'LOT-D');`);
 const api=await load('app/api/material-needs/route.ts');
 const read=async()=>{const res=await api.GET(new Request('http://test/api/material-needs'));assert.equal(res.status,200,await res.clone().text());return res.json();};
 const line=result=>result.supplyOrders.find(order=>order.id==='O1').lines.find(line=>line.catalogItemId==='C');
 ctx.user={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر تولید',permissions:[{viewId:'material-needs',canView:1}]};
 const owner=await read();
 assert.equal(owner.completeStockScope,true);
 assert.equal(line(owner).stock,null);
 assert.equal(line(owner).shortage,null);
 assert.equal(line(owner).stockUncertain,true);
 ctx.user={id:'synthetic-restricted',roleTitle:'کارمند اداری',permissions:[{viewId:'material-needs',canView:1}]};
 const restricted=await read();
 assert.equal(restricted.completeStockScope,true);
 assert.equal(line(restricted).stock,null);
 assert.equal(line(restricted).shortage,null);
 assert.equal(line(restricted).purchaseEligible,false);
 assert.equal(restricted.items.some(item=>item.id==='LABEL-A'),false);
 assert.ok(!JSON.stringify(restricted).includes('WH-LABEL'));
 assert.ok(!JSON.stringify(restricted).includes('انبار لیبل'));
});

test('the same released BOM and warehouse scope align approved counted WIP for material needs and monthly planning',async()=>{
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
   VALUES('COUNTED','TREE','count-baseline:stage'); UPDATE inventory_items SET lot_number='LOT-A' WHERE id='COUNTED';`);
 const {readProductionPlanShortages}=await import('../app/lib/production-plan-shortages.mjs');
 const {supplyForOrder}=await import('../app/lib/production-supply.mjs');
 const api=await load('app/api/material-needs/route.ts');
 const before=ctx.sql.prepare('SELECT total_changes() n').get().n;
 const response=await api.GET(new Request('http://test/api/material-needs',{headers:{'X-BPA-Material-Projection':'workspace'}}));
 assert.equal(response.status,200,await response.clone().text());
 const {supplyOrders}=await response.json();
 const [order]=supplyOrders;
 const [month]=(await readProductionPlanShortages(ctx.db)).plans;
 const comparison=await supplyForOrder(ctx.db,'O1',{stockScope:'all-active',planSourceReview:true});
 assert.equal(supplyOrders.length,1);
 assert.deepEqual(month.sources,[{id:order.id,bomRevisionId:order.bomRevisionId,bomRevisionNo:order.bomRevisionNo}]);
 assert.equal(order.status,'released');
 assert.equal(order.targetCount,3);
 assert.equal(month.complete,true,JSON.stringify(month.issues));
 for(const code of ['ET014','ET057']){
  const find=result=>result.lines.find(row=>row.itemCode===code);
  const numbers=line=>[line.required,line.moduleOffset,line.allocated,line.shortage];
  assert.deepEqual(numbers(find(order)),[6,2,1,3],code);
  assert.deepEqual(numbers(find(month)),[6,2,1,3],code);
  assert.deepEqual(numbers(find(comparison)),[6,2,1,3],code);
 }
 const injection=order.lines.find(row=>row.itemCode==='ET014');
 const purchase=order.lines.find(row=>row.itemCode==='ET057');
 assert.equal(injection.injection.molds[0].code,'TM01');
 assert.equal(injection.purchaseEligible,false);
 assert.equal(purchase.purchaseEligible,true);
 assert.equal(purchase.purchaseUncoveredQuantity,3);
 assert.equal(ctx.sql.prepare('SELECT total_changes() n').get().n,before);
});
