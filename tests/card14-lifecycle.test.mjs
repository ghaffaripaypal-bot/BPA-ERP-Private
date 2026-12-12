import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {editReturnFixture} from './fixtures/production-edit-return-api.mjs';

const workDate='1405/08/03';
const reason='اصلاح ثبت تکراری در آزمون';
const workflow='/api/workflow-records';
const production={formType:'production',productionOrderId:'O1',planId:'PLAN',planCode:'PLAN',
 productName:'تروکار 12 اپتیک',bomRevisionId:'BOM',bomRevisionNo:1,workDate,totalCount:5,
 acceptedCount:5,repairedCount:0,scrapCount:0,rejectedCount:0,outputWarehouseId:'PACK',outputLotNumber:'LOCAL-OPT'};

async function fixture(t) {
 const f=await editReturnFixture();
 t.after(()=>{f.sql.close();delete globalThis.__productionEditReturn;});
 f.sql.exec(`
  INSERT INTO warehouses(id,code,name) VALUES('PACK','PACKING','آزمون بسته‌بندی');
  UPDATE products SET name='تروکار 12 اپتیک',code='BPO-12',variant='اپتیک' WHERE id='PROD';
  INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
   VALUES('O1','WO1','PLAN','PLAN','تروکار 12 اپتیک','BOM',1,'1405/08/01',10,'آزمون تولید','usr-abdoli','آزمون'),
         ('O2','WO2','PLAN','PLAN','تروکار 12 اپتیک','BOM',1,'1405/08/01',10,'آزمون تولید','usr-abdoli','آزمون');
  INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,fulfilled_qty,created_by_user_id,created_by_name) VALUES
   ('R1','CLEAN','PART','قطعه آزمون','production_order','O1','R1',10,3,'usr-abdoli','آزمون'),
   ('R2','CLEAN','PART','قطعه آزمون','production_order','O2','R2',10,0,'usr-abdoli','آزمون'),
   ('R3','CLEAN','PART','قطعه آزمون','cleanroom_request','REQ','pending',5,0,'usr-azizi','آزمون');
  INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit)
   VALUES('R1','CLEAN-PART','BOM','raw','عدد'),('R2','CLEAN-PART','BOM','raw','عدد');
 `);
 const rows=()=>f.sql.prepare('SELECT id,status,quantity,fulfilled_qty FROM stock_reservations ORDER BY id').all();
 const before=f.snapshot(),holds=rows();
 const check=(order,releaseIds=[],unchangedStock=true)=>{
  assert.equal(f.sql.prepare("SELECT status FROM production_orders WHERE id='O1'").get().status,order);
  assert.deepEqual(rows().map(r=>({...r})),holds.map(r=>({...r,status:releaseIds.includes(r.id)?'cancelled':'active'})));
  if(unchangedStock)assert.deepEqual(f.snapshot(),before);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action='release_order' AND entity_id='O1'").get().n,Number(releaseIds.includes('R1')));
 };
 const post=async(path,payload,status,key)=>{
  const response=await f.dispatch(path,'POST',payload,key);
  const data=await response.json();
  assert.equal(response.status,status,JSON.stringify(data).slice(0,200));
  return data;
 };
 return {...f,check,post};
}

test('reaching the production target releases only the remaining legacy order hold once',async t=>{
 const f=await fixture(t);
 await f.post(workflow,production,201);
 f.check('released');
 const key=crypto.randomUUID();
 const output=await f.post(workflow,production,201,key);
 const audit=f.sql.prepare("SELECT after_data,created_by_user_id FROM audit_events WHERE action='release_order' AND entity_id='O1'").get();
 assert.equal(JSON.parse(audit.after_data).autoCloseRecordId,output.record.id);
 assert.equal(audit.created_by_user_id,f.state.user.id);
 f.check('closed',['R1']);
 assert.equal((await f.post(workflow,production,201,key)).replayed,true);
 f.check('closed',['R1']);
});

test('a failed release audit rolls back the output and automatic close together',async t=>{
 const f=await fixture(t);
 await f.post(workflow,production,201);
 f.sql.exec(`CREATE TRIGGER reject_release BEFORE INSERT ON audit_events WHEN NEW.action='release_order'
  BEGIN SELECT RAISE(ABORT,'test audit failure'); END`);
 const failed=await f.post(workflow,production,500);
 assert.match(failed.error,/test audit failure/);
 f.check('released');
 assert.equal(f.sql.prepare("SELECT count(*) n FROM workflow_records WHERE work_order_code='WO1'").get().n,1);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM quality_releases WHERE source_type='production'").get().n,1);
});

test('voiding a duplicate output restores demand without recreating a retired hold',async t=>{
 const f=await fixture(t);
 f.sql.exec(`INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,status)
  VALUES('USED','CR-USED','O1','WO1','تروکار 12 اپتیک','BOM',1,'CLEAN','1405/08/01','usr-azizi','آزمون تولید','delivered');
  UPDATE cleanroom_material_request_lines SET request_id='USED',requested_qty=20 WHERE id='delivered';`);
 const payload={...production,cleanroomRequestId:'USED'};
 const stock=()=>f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='CRASM-delivered'").get().n;
 assert.equal(stock(),20);
 const original=await f.post(workflow,payload,201);
 const duplicate=await f.post(workflow,payload,201);
 assert.equal(stock(),0);
 f.check('closed',['R1'],false);
 const cancel={action:'cancel-duplicate',id:duplicate.record.id,duplicateOfId:original.record.id,expectedRevision:0,reason};
 const key=crypto.randomUUID();
 await f.post(workflow,{...cancel,expectedRevision:1},409);
 await f.post(workflow,cancel,200,key);
 assert.equal((await f.post(workflow,cancel,200,key)).replayed,true);
 assert.equal(f.sql.prepare("SELECT SUM(total_count) n FROM workflow_records WHERE work_order_code='WO1'").get().n,5);
 assert.equal(f.sql.prepare('SELECT status FROM quality_releases WHERE source_record_id=?').get(cancel.id).status,'cancelled');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM production_record_revisions WHERE source_id=?').get(cancel.id).n,1);
 assert.equal(stock(),10);
 const movements=f.sql.prepare("SELECT quantity,unit,lot_number,reference_no FROM inventory_movements WHERE item_id='CRASM-delivered' ORDER BY rowid").all();
 assert.deepEqual(movements.map(m=>Object.values(m)),[
  [-10,'عدد','L1',original.record.id],[-10,'عدد','L1',cancel.id],[10,'عدد','L1',cancel.id]
 ]);
 f.check('released',['R1'],false);
 await f.post(workflow,payload,201);
 f.check('closed',['R1'],false);
 assert.equal(stock(),0);
});

test('only an authorized cleanroom cancellation releases its own request hold and preserves delivered stock',async t=>{
 const f=await fixture(t),endpoint='/api/cleanroom-material-requests';
 const cancel={action:'cancel',requestId:'REQ',confirmation:'CR-LOCAL',expectedStatus:'partially_delivered',
  expectedLines:[{id:'delivered',deliveredQty:20},{id:'pending',deliveredQty:0}],reason};
 await f.post(endpoint,cancel,403);
 f.state.user={...f.state.user,id:'usr-milad-zamani'};
 await f.post(endpoint,{...cancel,expectedStatus:'requested'},409);
 f.check('released');
 const key=crypto.randomUUID();
 await f.post(endpoint,cancel,200,key);
 await f.post(endpoint,cancel,200,key);
 f.check('released',['R3']);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action='cancel_cleanroom_remaining'").get().n,1);
});

// Use the same in-memory binding as the workflow and cleanroom endpoints.
async function orderEndpoint(name){
 const file=new URL('../app/api/'+name+'/route.ts',import.meta.url);
 const moduleUrl=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
 const stubs={
  '../../../db/purchase-access':moduleUrl('export const purchaseReadScope=async()=>({sql:"0",args:[]});'),
  '../../../db/runtime-schema':moduleUrl('export const getRuntimeD1=()=>globalThis.__productionEditReturn.db; export const runtimeSchemaErrorMessage=()=>null;'),
  '../../../db/auth':moduleUrl(`
   export const requireSessionUser=async()=>globalThis.__productionEditReturn.user;
   export const isProductionPlanner=u=>u.id==='usr-abdoli';
   export const hasRolePermission=async(u,v)=>Boolean(u.permissions.find(p=>p.viewId===v)?.canRecord);
   export const requireRolePermission=async(u,v)=>{if(!await hasRolePermission(u,v))throw Error('ROLE_PERMISSION_DENIED')};
  `)
 };
 const source=readFileSync(file,'utf8').replace(/from (['"])([^'"]+)\1/g,(_,q,m)=>'from '+JSON.stringify(stubs[m]??new URL(m,file).href));
 const api=await import(moduleUrl(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
 return body=>api.POST(new Request('http://local.invalid/api/'+name,{method:'POST',body:JSON.stringify(body)}));
}

for(const close of [true,false])test((close?'manual completion':'cancellation')+' releases only the selected legacy order',async t=>{
 const f=await fixture(t),post=await orderEndpoint(close?'production-orders':'production-supply');
 const body=close?{action:'close',id:'O1',completedDate:workDate}:{action:'cancel-order',orderId:'O1',reason};
 if(close)await f.post(workflow,production,201);
 f.state.user.permissions.push({viewId:'work-orders',canRecord:1});
 if(!close){
  assert.equal((await post(body)).status,403);
  f.check('released');
  f.state.user={id:'usr-abdoli',displayName:'آزمون',permissions:[...f.state.user.permissions,{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}]};
 }
 const result=await post(body);
 assert.equal(result.status,200,await result.clone().text());
 assert.equal((await post(body)).status,close?404:409);
 f.check(close?'closed':'cancelled',['R1']);
});
