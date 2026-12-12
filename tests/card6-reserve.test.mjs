import test from 'node:test';import assert from 'node:assert/strict';import ts from'typescript';import{readFileSync}from'node:fs';
import{setup}from'./helpers/production-supply-db.mjs';
import{materialsKeeperRole,warehouseExistingNetworkReadScope}from'../app/lib/jk4-access-names.mjs';
const root=new URL('../',import.meta.url),moduleUrl=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');let ctx;
const runtimeSchemaExport='export {runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';';
globalThis.__supplyApi={get db(){return ctx.db;},get user(){return ctx.user;},permission(u,view,action){if(ctx.denied||(!['usr-abdoli','usr-milad-zamani'].includes(u.id)&&action!=='view'))throw Error('ROLE_PERMISSION_DENIED');}};
async function load(path){let s=readFileSync(new URL(path,root),'utf8');s=s.replace("'../../../db/purchase-access'",JSON.stringify(moduleUrl('export const purchaseReadScope=async()=>({sql:"0",args:[]});')));s=s.replaceAll('"../../../db"',JSON.stringify(moduleUrl('export const getD1=()=>globalThis.__supplyApi.db;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(moduleUrl(runtimeSchemaExport+'export const getRuntimeD1=()=>globalThis.__supplyApi.db;'))).replaceAll('"../../../db/auth"',JSON.stringify(moduleUrl(`export const requireSessionUser=async()=>{const u=globalThis.__supplyApi.user;if(!u)throw Error('AUTH_REQUIRED');return u;};export const requireRolePermission=async(u,v,a)=>globalThis.__supplyApi.permission(u,v,a);export const hasRolePermission=async()=>false;export const isProductionPlanner=u=>['usr-abdoli','usr-milad-zamani'].includes(u.id);export const isProductionManager=u=>u.id==='usr-milad-zamani';`)));s=s.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL(path,root)).href));return import(moduleUrl(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
function fixture(itemCode='ET-REAL'){ctx?.sql.close();ctx={...setup({itemCode}),user:{id:'usr-abdoli',displayName:'عبدلی',roleTitle:'برنامه‌ریزی PPC',permissions:[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}]},denied:false};ctx.sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-yazdan','supply-yazdan','یزدان','سرپرست تولید');INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/08','تروکار 10 دوقلو',1000,'1405/08/01','1405/08/30','usr-milad-zamani','مدیر');`);}
const post=(api,body,key=crypto.randomUUID())=>api.POST(new Request('http://test/api/production-supply',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)}));
function sample(){
 fixture('ET014');
 ctx.sql.exec(`
  UPDATE inventory_items SET current_qty=1 WHERE id='S';
  INSERT INTO master_definitions(id,category,code,name) VALUES('TM01','mold','TM01','آپرکپ');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('BOUGHT','ET057','تایوک چاپدار تروکار سایز 10','عدد'),('COUNT','SYN-COUNT','شمارش ماژول','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,item_category) VALUES
   ('RAW-BOUGHT','clean','BOUGHT','تایوک چاپدار تروکار سایز 10','عدد',1,''),
   ('COUNTED','assembly','COUNT','شمارش ماژول','عدد',2,'assembly_count_baseline');
  INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity)
   VALUES('BUY-LINE','R2','تایوک چاپدار تروکار سایز 10','ET057','عدد','2');
  UPDATE production_orders SET bom_revision_id='R2',bom_revision_no=2,target_count=3 WHERE id IN ('O1','O2');
  UPDATE production_plans SET target_count=6,bom_revision_id='R2',bom_revision_no=2 WHERE id='PLAN';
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
 ctx.sql.exec("UPDATE inventory_items SET lot_number='LOT-A' WHERE id='COUNTED'");
 return ctx;
}
import {reserveOrderStatements,reservationStock,supplyForOrder} from '../app/lib/production-supply.mjs';
const active=sql=>sql.prepare("SELECT source_id AS ord, item_id, i.lot_number,quantity FROM stock_reservations r JOIN production_stock_allocations a ON r.id=a.reservation_id JOIN inventory_items i ON i.id=a.item_id WHERE r.status='active' ORDER BY item_id").all().map(row=>Object.values(row));
const reserve=async id=>await reserveOrderStatements(ctx.db,id,ctx.user);
const hold=async id=>ctx.db.batch((await reserve(id)).statements);
const projected=async id=>(await supplyForOrder(ctx.db,id,{stockScope:'all-active',planSourceReview:true})).lines.map(l=>l.shortage);
const remaining=async()=>Object.fromEntries((await reservationStock(ctx.db)).map(i=>[i.id,i.available]));
for(const scenario of ['counted','canonical','duplicate']){
 test('reservations and two released orders: '+scenario,async()=>{
  const {db,sql}=sample();
  if(scenario!=='counted')sql.exec(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,item_category,lot_number) VALUES('NORMAL','assembly','COUNT','ماژول اول سایز 10','عدد',2,'assembly_module','${scenario==='duplicate'?'LOT-A':'LOT-B'}');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('NORMAL','TREE','stage');`);
  const api=await load('app/api/production-supply/route.ts');
  for(const orderId of ['O1','O2']){
   const response=await post(api,{action:'reserve',orderId});
   assert.equal(response.status,410,await response.clone().text());
   assert.deepEqual(active(sql),[]);
  }
  const first=await reserve('O1'),second=await reserve('O2');
  console.log(scenario,'API 410 x2; legacy vs planning',first.projection.lines.map(l=>l.shortage),await projected('O1'));
  await db.batch(first.statements);
  console.log(scenario,'active',active(sql),'free',await remaining());
  assert.equal(active(sql).some(r=>r[1]==='COUNTED'),false);
  assert.equal(active(sql).length,scenario==='counted'?2:3);
  assert.equal((await remaining()).COUNTED,2);
  await assert.rejects(db.batch(second.statements),/malformed JSON|CONFLICT/);
  const old=active(sql);
  await hold('O2');
  assert.deepEqual(active(sql),old);
  await hold('O1');
  assert.deepEqual(active(sql),old);
  const reason='لغو آزمایشی برای بررسی آزادسازی';
  const cancel=async()=>post(api,{action:'cancel-order',orderId:'O1',reason});
  const result=await cancel();
  assert.equal(result.status,200,await result.clone().text());
  assert.deepEqual(active(sql),[]);
  assert.equal((await cancel()).status,409);
  assert.equal((await remaining()).S,1);
  assert.equal((await remaining()).COUNTED,2);
  console.log(scenario,'cancel 200 replay 409, free',await remaining());
  await hold('O2');
  assert.deepEqual(active(sql),old.map(([_,...rest])=>['O2',...rest]));
  console.log(scenario,'O2 fresh',active(sql));
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='COUNTED' AND lot_number='LOT-A'").get().current_qty,2);
 });
}
import {assemblyConversionStatements} from '../app/lib/assembly-flow.mjs';
test('matching LOT with one hold prevents ambiguous consumption', async()=>{
 const {sql,db}=sample();
 sql.exec(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,item_category,lot_number) VALUES('NORMAL','assembly','COUNT','ماژول اول سایز 10','عدد',2,'assembly_module','LOT-A');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('NORMAL','TREE','stage');`);
 const params={recordId:'MOD-NEW',productName:'تروکار 10 دوقلو',moduleName:'بسته بندی سایز 10 دوقلو',totalCount:1,healthyCount:1,workDate:'1405/08/01',userId:'usr-yazdan',userName:'یزدان',workOrder:'DT2',wasteRows:[]};
 await hold('O1');
 await assert.rejects(assemblyConversionStatements(db,{...params,captureInputs:true}),/سری ساخت/);
 await assert.rejects(assemblyConversionStatements(db,params),/سری ساخت/);
 assert.equal(sql.prepare("SELECT count(*) n FROM inventory_movements WHERE reference_no='MOD-NEW'").get().n,0);
 assert.equal(active(sql).find(row=>row[1]==='NORMAL')[3],2);
});
