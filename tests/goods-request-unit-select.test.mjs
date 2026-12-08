import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {setup} from './helpers/production-supply-db.mjs';
import {fallbackInventoryUnits,inventoryUnitOptions,isInventoryUnit} from '../app/lib/inventory-units.mjs';

const root=new URL('../',import.meta.url);
const employee={id:'fixture-unit-employee',roleTitle:'کارمند آزمایش',displayName:'متقاضی آزمایش'};

function routes(d1){
 const auth={requireSessionUser:async()=>employee,requireRolePermission:async()=>{},hasRolePermission:async()=>true,
  permissionsForUser:async()=>[],isProductionManager:()=>false,canCreatePurchaseRequest:()=>false};
 const mocks={'cloudflare:workers':{env:{}},'../../../db/auth':auth,'../../../db':{getD1:()=>d1},
  '../../../db/runtime-schema':{getRuntimeD1:()=>d1,runtimeSchemaErrorMessage:()=>null},'../../../db/audit':{writeAudit:async()=>{}},
  '../../../db/files':{},'../../../db/sms':{sendGoodsApprovalSms:async()=>({sent:true}),sendWorkflowSms:async()=>({sent:false}),workflowSmsDateTime:()=>''},
  '../../../db/purchase-access':{purchaseReadScope:async()=>({sql:'1=1',args:[]})}};
 const filename=fileURLToPath(new URL('app/api/goods-requests/route.ts',root)),require=createRequire(filename);
 const compiled=ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const api={};
 new Function('require','exports',compiled)(id=>Object.hasOwn(mocks,id)?mocks[id]:require(id),api);
 return {get:query=>api.GET(new Request('https://erp.test/api/goods-requests'+query)),
  post:(body,key=crypto.randomUUID())=>api.POST(new Request('https://erp.test/api/goods-requests',{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(body)}))};
}
async function result(response,status){
 const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;
}
function seedUnits(sql,names){
 sql.exec(`CREATE TABLE IF NOT EXISTS master_definitions (
  id TEXT PRIMARY KEY NOT NULL, category TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1,
  created_by_user_id TEXT NOT NULL DEFAULT 'system', created_by_name TEXT NOT NULL DEFAULT 'سیستم',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
 names.forEach((name,index)=>sql.prepare('INSERT INTO master_definitions(id,category,code,name,sort_order,is_active) VALUES(?,?,?,?,?,1)')
  .run('MASTER-unit-'+index,'unit','U'+index,name,(index+1)*10));
}

test('the shared unit list mirrors the active unit definitions and falls back to the seeded names',()=>{
 assert.deepEqual(inventoryUnitOptions([]),fallbackInventoryUnits);
 assert.deepEqual(inventoryUnitOptions(['عدد','متر','متر',' ','لیتر']),['عدد','متر','لیتر']);
 assert.equal(isInventoryUnit(' عدد ',['عدد']),true);
 assert.equal(isInventoryUnit('Edari',['عدد']),false);
 assert.equal(isInventoryUnit(' عدد ',fallbackInventoryUnits),true);
});

test('the goods request form reads its unit list from the active unit definitions',async t=>{
 const {db,sql}=setup();t.after(()=>sql.close());
 seedUnits(sql,['عدد','گرم','کیلوگرم','لیتر','متر','رول','بسته']);
 const api=routes(db);
 const listed=await result(await api.get(''),200);
 assert.deepEqual(listed.units,['عدد','گرم','کیلوگرم','لیتر','متر','رول','بسته']);
 sql.exec("UPDATE master_definitions SET is_active=0 WHERE name='متر'");
 assert.deepEqual((await result(await api.get(''),200)).units,['عدد','گرم','کیلوگرم','لیتر','رول','بسته']);
});

test('a new free request must use a listed unit and a listed unit is stored as chosen',async t=>{
 const {db,sql}=setup();t.after(()=>sql.close());
 seedUnits(sql,['عدد','متر']);
 const api=routes(db);
 const rejected=await result(await api.post({itemName:'شیلنگ نمونه',unit:'Edari',quantity:'۳'}),400);
 assert.match(rejected.error,/«Edari»/);
 assert.match(rejected.error,/عدد، متر/);
 assert.equal(sql.prepare('SELECT count(*) n FROM goods_requests').get().n,0);
 const created=await result(await api.post({itemName:'شیلنگ نمونه',unit:'متر',quantity:'۳'}),201);
 const stored=sql.prepare('SELECT unit,catalog_item_id FROM goods_requests WHERE id=?').get(created.id);
 assert.deepEqual({...stored},{unit:'متر',catalog_item_id:''});
});

test('a catalog request keeps the catalog unit whatever text arrives',async t=>{
 const {db,sql}=setup();t.after(()=>sql.close());
 seedUnits(sql,['متر']);
 const api=routes(db);
 const created=await result(await api.post({itemName:'متن دیگر',unit:'Edari',catalogItemId:'C',quantity:'۲'}),201);
 assert.deepEqual({...sql.prepare('SELECT unit,item_name FROM goods_requests WHERE id=?').get(created.id)},{unit:'عدد',item_name:'قطعه واقعی'});
});

test('older rows with a non standard unit still read back unchanged',async t=>{
 const {db,sql}=setup();t.after(()=>sql.close());
 seedUnits(sql,['عدد']);
 sql.exec(`INSERT INTO goods_requests(id,requester_id,requester_name,catalog_item_id,item_name,unit,quantity,notes)
  VALUES('GR-OLD','${employee.id}','${employee.displayName}','','نامهٔ اداری قدیمی','بستهٔ ۵۰ تایی ورق','۲','سابقهٔ قبل از فهرست انتخابی')`);
 const api=routes(db);
 const listed=await result(await api.get(''),200);
 assert.equal(listed.rows.length,1);
 assert.equal(listed.rows[0].unit,'بستهٔ ۵۰ تایی ورق');
 assert.equal(listed.rows[0].itemName,'نامهٔ اداری قدیمی');
 const detail=await result(await api.get('?id=GR-OLD'),200);
 assert.equal(detail.row.unit,'بستهٔ ۵۰ تایی ورق');
});
