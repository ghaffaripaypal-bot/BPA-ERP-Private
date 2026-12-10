import {PHYSICAL_PACKAGING_VERSION} from '../app/lib/physical-packaging-policy.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {calculatePackagingConsumption} from '../app/lib/packaging-consumption.mjs';
import {permissionAllows} from '../app/lib/access-policy.mjs';
import {recordPhysicalPackaging} from '../app/lib/physical-packaging.mjs';

const root=new URL('../',import.meta.url),url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,hook,permissionGate=()=>true;
const user={id:'usr-danesh',displayName:'آزمون محلی',roleTitle:'مسئول بسته‌بندی'};
const adapter={prepare(sql){let args=[];return {sql,bind(...a){args=a;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){if(hook&&ss.some(s=>/PACKAGING_(TRANSACTION|RECEIVE)_CONFLICT/.test(s.sql))){const fn=hook;hook=null;fn();}db.exec('BEGIN');try{const out=[];for(const s of ss)out.push(/^\s*(SELECT|PRAGMA)/.test(s.sql)?await s.all():s.run());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__packagingReturns={adapter,user,can:(view,action='view')=>permissionGate(view,action)};
async function fixture(beforeSource=()=>{}){
 db?.close();db=new DatabaseSync(':memory:');hook=null;permissionGate=()=>true;Object.assign(user,{id:'usr-danesh',displayName:'آزمون محلی',roleTitle:'مسئول بسته‌بندی'});
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec(`INSERT INTO warehouses(id,code,name) VALUES('P','WH-PACK','بسته‌بندی'),('F','WH-FP','نهایی'),('A','WH-ASSEMBLY','مونتاژ'),('S','WH-SCRAP','ضایعات');
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('SRC','P','محصول','عدد',100,'SOURCE-LOT'),('BOX','P','جعبه','عدد',100,'BOX-LOT'),('CARTON','P','کارتن','عدد',100,'CARTON-LOT');
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-P','CAT-P','محصول','عدد'),('CBOX','CBOX','جعبه','عدد'),('CCARTON','CCARTON','کارتن','عدد');
 UPDATE inventory_items SET catalog_item_id='CBOX' WHERE id='BOX';UPDATE inventory_items SET catalog_item_id='CCARTON' WHERE id='CARTON';
 INSERT INTO products(id,code,name,family,variant) VALUES('PR','TEST','محصول','تست','تست');
 INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('BR','PR',1,'active');
 INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('B','BR','بسته‌بندی','جعبه','1/5','عدد'),('C','BR','بسته‌بندی','کارتن','1/20','عدد');
`);
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-danesh','fixture-danesh','local test','fixture',1);UPDATE warehouses SET keeper_user_id='usr-danesh' WHERE id='P';UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='SRC'");
 // Master fixture changes precede operational references; used BOMs remain immutable.
 beforeSource();
 db.exec(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,created_by_user_id,created_by_name,bom_revision_id,bom_revision_no) VALUES('WF','production','','','','محصول','1405/07/30','PK-TEST','تست','BR',1);
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name) VALUES('Q','Q','production','WF','P','محصول','عدد',100,'SOURCE-LOT','received','PK-TEST','تست');`);
 db.exec("CREATE TABLE IF NOT EXISTS packaging_receipts(source_release_id TEXT PRIMARY KEY,declared_qty INTEGER,received_qty INTEGER,discrepancy_reason TEXT DEFAULT '',received_by_user_id TEXT,received_by_name TEXT,received_at TEXT DEFAULT CURRENT_TIMESTAMP);INSERT INTO packaging_receipts(source_release_id,declared_qty,received_qty,received_by_user_id,received_by_name) VALUES('Q',100,100,'usr-danesh','دانش')");
 let source=readFileSync(new URL('app/api/packaging-batches/route.ts',root),'utf8').replaceAll('"../../../db"',JSON.stringify(url('export const getD1=()=>globalThis.__packagingReturns.adapter;'))).replaceAll('"../../../db/auth"',JSON.stringify(url("export const requireSessionUser=async()=>globalThis.__packagingReturns.user;export const requireRolePermission=async(_u,v,a)=>{if(!globalThis.__packagingReturns.can(v,a))throw Error('ROLE_PERMISSION_DENIED');};export const hasRolePermission=async(_u,v,a)=>globalThis.__packagingReturns.can(v,a);")));
 source=source.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('app/api/packaging-batches/route.ts',root)).href));
 source=source.replace('"../../../db/warehouse-access"',JSON.stringify(url('export const warehouseActionScope=async()=>true;')));
 return import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
const payload=(extra={})=>({flowVersion:PHYSICAL_PACKAGING_VERSION,sourceReleaseId:'Q',packagingDate:'1405/07/30',finalLot:'SOURCE-LOT',packedQty:11,returnedToAssemblyQty:3,deliveredQty:14,consumptions:[{bomLineId:'B',inventoryItemId:'BOX',quantity:999}],...extra});
const post=(api,p=payload(),key=crypto.randomUUID())=>api.POST(new Request('http://test.invalid/api',{method:'POST',headers:{'content-type':'application/json','Idempotency-Key':key},body:JSON.stringify(p)}));

test('inactive packaging warehouse keeper is denied before business writes',async()=>{
 const api=await fixture();
 db.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-danesh'");
 const snapshot=()=>JSON.stringify(['inventory_items','inventory_movements','packaging_batches','packaging_receipts','operation_requests'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));
 const before=snapshot(),r=await post(api);
 assert.equal(r.status,403,await r.clone().text());
 assert.equal(snapshot(),before);
});

test('AUD04 packaging receipt rejects nonpositive or malformed primary count without a Lot or business write',async()=>{
 const api=await fixture();db.exec("UPDATE quality_releases SET status='pending_qc' WHERE id='Q';DELETE FROM packaging_receipts;DELETE FROM inventory_items WHERE id='SRC'");
 const snapshot=()=>JSON.stringify(['inventory_items','inventory_movements','packaging_receipts','quality_releases','audit_events','operation_requests'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));
 const before=snapshot();
 for(const receivedQty of [0,-1,'0','',null,false,[],{},'NaN','Infinity']){
  const response=await post(api,{action:'receive',sourceReleaseId:'Q',receivedQty,discrepancyReason:'شمارش آزمون'});
  assert.equal(response.status,400,JSON.stringify(receivedQty)+': '+await response.clone().text());assert.match((await response.json()).error,/تعداد|مقدار/);assert.equal(snapshot(),before);
 }
 const response=await post(api,{action:'receive',sourceReleaseId:'Q',receivedQty:'2',discrepancyReason:'شمارش آزمون'});assert.equal(response.status,201,await response.clone().text());
 assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE lot_number='SOURCE-LOT'").get().current_qty,2);
});
test('real BOM fractions determine discrete box/carton consumption and reject unknown units/factors',()=>{
 const lines=[{id:'B',itemName:'جعبه',quantity:'۱/۵',unit:'عدد'},{id:'C',itemName:'کارتن',quantity:'1/20',unit:'عدد'}];
 assert.deepEqual(calculatePackagingConsumption(lines,11),{quantities:{B:3,C:1},boxConsumedQty:3,cartonConsumedQty:1});
 assert.throws(()=>calculatePackagingConsumption([{...lines[0],quantity:''}],11),/جعبه/);
 assert.throws(()=>calculatePackagingConsumption([{...lines[0],quantity:'1 کیلوگرم'}],11),/واحد/);
});
test('counted returns preserve source product and lot, zero new scrap, historical scrap untouched and retry atomic',async()=>{
 const api=await fixture();await api.GET(new Request('http://test.invalid/api'));
 db.exec(`INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,scrap_qty,packaging_date,created_by_user_id,created_by_name) VALUES('OLD','OLD','Q','WF','SRC','محصول','BR',1,'SOURCE-LOT','OLD-FINAL',0,2,'1405/07/29','PK-TEST','قدیمی');`);
 const key=crypto.randomUUID();let r=await post(api,payload(),key);assert.equal(r.status,201,await r.clone().text());
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,86);
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,97);
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='CARTON'").get().q,100);
 const returned=db.prepare("SELECT item_name,lot_number,current_qty FROM inventory_items WHERE warehouse_id='A'").get();assert.deepEqual({...returned},{item_name:'محصول',lot_number:'SOURCE-LOT',current_qty:3});
 const b=db.prepare("SELECT scrap_qty,returned_to_assembly_qty,box_consumed_qty,carton_consumed_qty,discrepancy_qty FROM packaging_batches WHERE id<>'OLD'").get();assert.deepEqual({...b},{scrap_qty:0,returned_to_assembly_qty:3,box_consumed_qty:3,carton_consumed_qty:0,discrepancy_qty:0});
 assert.equal(db.prepare("SELECT scrap_qty FROM packaging_batches WHERE id='OLD'").get().scrap_qty,2);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM quality_releases WHERE source_type='packaging_scrap'").get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE warehouse_id='A' AND lot_number='SOURCE-LOT' AND quantity=3").get().n,1);
 assert.equal((await r.json()).sources[0].remainingReleaseQty,84);
 r=await post(api,payload(),key);assert.equal(r.status,201);assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE warehouse_id='A'").get().q,3);
});
test('missing BOM factor, wrong stock identity, duplicate line and new scrap fail before stock writes',async()=>{
 for(const variant of ['factor','identity','duplicate','scrap']){const api=await fixture(()=>{if(variant==='factor')db.exec("UPDATE bom_lines SET quantity='' WHERE id='B'")});const p=payload();if(variant==='identity')p.consumptions[0].inventoryItemId='CARTON';if(variant==='duplicate')p.consumptions.push(p.consumptions[0]);if(variant==='scrap')p.scrapQty=3;const r=await post(api,p);assert.equal(r.status,400,variant+':'+await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);}
});
test('concurrent source depletion rolls back return, BOM consumption and idempotency receipt',async()=>{const api=await fixture();hook=()=>db.exec("UPDATE inventory_items SET current_qty=1 WHERE id='SRC'");const r=await post(api);assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='A'").get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,0);});
test('return adds only to same product, lot and unit; destination conflicts roll back everything',async()=>{
 let api=await fixture();db.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('EXIST','A','محصول','عدد',5,'SOURCE-LOT'),('OTHER','A','محصول','عدد',7,'OTHER-LOT');`);
 db.exec("UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='EXIST'");let r=await post(api);assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='EXIST'").get().q,8);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='OTHER'").get().q,7);
 api=await fixture();db.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('WRONG','A','محصول','کیلوگرم',5,'SOURCE-LOT');`);
 r=await post(api);assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});
test('unavailable destination and excessive counted return are rejected, stock unchanged',async()=>{
 for(const variant of ['warehouse','quantity']){const api=await fixture();if(variant==='warehouse')db.exec("UPDATE warehouses SET is_active=0 WHERE id='A'");const r=await post(api,payload(variant==='quantity'?{returnedToAssemblyQty:90}:{}));assert.equal(r.status,400,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,100);}
});
test('release remaining includes previous returns even when stock is replenished',async()=>{
 const api=await fixture();assert.equal((await post(api)).status,201);db.exec("UPDATE inventory_items SET current_qty=100 WHERE id='SRC'");
 const r=await post(api,payload({packedQty:87,returnedToAssemblyQty:0}));assert.equal(r.status,400,await r.clone().text());assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,1);
});
test('aggregate guard rejects two BOM lines consuming the same insufficient stock row',async()=>{
 const api=await fixture(()=>db.exec("UPDATE bom_lines SET item_name='جعبه',quantity='1/5' WHERE id='C'"));db.exec("UPDATE inventory_items SET current_qty=5 WHERE id='BOX'");
 const p=payload();p.consumptions.push({bomLineId:'C',inventoryItemId:'BOX',quantity:999});const r=await post(api,p);assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,5);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});
test('concurrent release use rolls back although physical source stock still covers request',async()=>{
 const api=await fixture();hook=()=>db.exec(`INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,scrap_qty,packaging_date,created_by_user_id,created_by_name) VALUES('WINNER','WINNER','Q','WF','SRC','محصول','BR',1,'SOURCE-LOT','WIN-FINAL',0,90,'1405/07/30','PK-TEST','تست');`);
 const r=await post(api);assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,0);
});
test('actual box/carton scrap adds to exact material deduction and receipt replay never consumes twice',async()=>{const api=await fixture(),key=crypto.randomUUID(),p=payload({boxScrapQty:2});let r=await post(api,p,key);assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,95);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='CARTON'").get().q,100);assert.equal(db.prepare("SELECT quantity q FROM packaging_consumptions WHERE bom_line_id='B'").get().q,5);r=await post(api,p,key);assert.equal(r.status,201);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,95);});
test('ambiguous box scrap allocation and invalid counts fail before stock writes',async()=>{for(const variant of ['ambiguous','negative','fraction']){const api=await fixture(()=>{if(variant==='ambiguous')db.exec("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('B2','BR','بسته‌بندی','جعبه','1/5','عدد')")}),p=payload({boxScrapQty:2});if(variant==='ambiguous'){p.consumptions.push({bomLineId:'B2',inventoryItemId:'BOX'});}if(variant==='negative')p.boxScrapQty=-1;if(variant==='fraction')p.boxScrapQty=0.5;const r=await post(api,p);assert.equal(r.status,400,variant+':'+await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,100);}});
test('carton labels defer to the second stage while real fractions and real fractions with embedded units parse',async()=>{
 assert.deepEqual(calculatePackagingConsumption([{id:'LABEL',itemName:'لیبل سایز کارتن مادر',quantity:'1 عدد',unit:''},{id:'B',itemName:'جعبه کلیپس',quantity:'1/14 عدد',unit:'عدد'},{id:'C',itemName:'کارتن کلیپس',quantity:'1/700 عدد',unit:'عدد'}],15),{quantities:{B:2,C:1},boxConsumedQty:2,cartonConsumedQty:1});
 const api=await fixture(()=>db.exec("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('L','BR','بسته‌بندی','لیبل سایز کارتن مادر','1 عدد','عدد');INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-CL','CL','لیبل سایز کارتن مادر','عدد')"));db.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('LABEL','P','لیبل سایز کارتن مادر','عدد',100,'LABEL-LOT')");const p=payload();const r=await post(api,p);assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='LABEL'").get().q,100);assert.ok(JSON.parse(db.prepare('SELECT recipe_json FROM packaging_carton_stages').get().recipe_json).lines.some(l=>l.id==='L'));
});
test('NCR quarantine racing packaging remains recorded while valid source materials returns and output proceed',async()=>{const api=await fixture();hook=()=>db.exec("INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,lot_number,source_type,unit,rejected_qty,status,created_by_user_id,created_by_name) VALUES('N','N','I','Q','محصول','SOURCE-LOT','production','عدد',1,'quarantined','PK-TEST','test')");const r=await post(api);assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,86);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,97);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,1);assert.equal(db.prepare("SELECT COUNT(*) n FROM quality_releases WHERE source_type='packaging'").get().n,1);assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='A'").get().n,1);assert.equal(db.prepare("SELECT status FROM quality_nonconformities WHERE id='N'").get().status,'quarantined');});
async function staplerFixture(box='BOX'){return fixture(()=>{db.exec(`UPDATE products SET code='STP-60P' WHERE id='PR';DELETE FROM bom_lines;
INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-CDE0D828-B','EP011','Cجعبه استپلر','عدد'),('CAT-FE5713E0-B','EP015','جعبه استپلر AZ','عدد'),('CAT-23C332BC-A','EP037','کارتن مادر استپلر','عدد');
UPDATE inventory_items SET item_name='جعبه استپلر AZ',catalog_item_id='CAT-FE5713E0-B' WHERE id='BOX';UPDATE inventory_items SET item_name='کارتن مادر استپلر',catalog_item_id='CAT-23C332BC-A' WHERE id='CARTON';
INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty,lot_number) VALUES('BOX-C','P','Cجعبه استپلر','عدد','CAT-CDE0D828-B',100,'C-LOT');`);
const name=box==='BOX'?'جعبه استپلر AZ':'Cجعبه استپلر',code=box==='BOX'?'EP015':'EP011';db.prepare("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,quantity,unit) VALUES('B','BR','بسته‌بندی',?,?,'1/6','عدد')").run(name,code);db.exec("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,quantity,unit) VALUES('C','BR','بسته‌بندی','کارتن مادر استپلر','EP037','1/120','عدد')");});}
const staplerPayload=(box='BOX')=>payload({packedQty:13,returnedToAssemblyQty:0,deliveredQty:13,consumptions:[{bomLineId:'B',inventoryItemId:box,quantity:999}]});
test('selected stapler BOM consumes its actual box and defers carton without frozen overrides or replay duplication',async()=>{for(const box of ['BOX','BOX-C']){const api=await staplerFixture(box),p=staplerPayload(box),key=crypto.randomUUID();const r=await post(api,p,key);assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare('SELECT current_qty q FROM inventory_items WHERE id=?').get(box).q,97);assert.equal(db.prepare('SELECT current_qty q FROM inventory_items WHERE id=?').get(box==='BOX'?'BOX-C':'BOX').q,100);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='CARTON'").get().q,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM bom_lines').get().n,2);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_consumptions').get().n,1);assert.equal(JSON.parse(db.prepare('SELECT recipe_json FROM packaging_carton_stages').get().recipe_json).lines[0].id,'C');assert.equal((await post(api,p,key)).status,201);assert.equal(db.prepare('SELECT current_qty q FROM inventory_items WHERE id=?').get(box).q,97);}});
test('stapler rejects missing chooser, wrong existing catalog, duplicate alternatives and depleted box with zero stock writes',async()=>{for(const variant of ['missing','wrong','both','empty']){const api=await staplerFixture(),p=staplerPayload();if(variant==='missing')p.consumptions=p.consumptions.slice(1);if(variant==='wrong')p.consumptions[0].inventoryItemId='CARTON';if(variant==='both')p.consumptions.push({bomLineId:'B',inventoryItemId:'BOX-C',quantity:1});if(variant==='empty')db.exec("UPDATE inventory_items SET current_qty=0 WHERE id='BOX'");const r=await post(api,p);assert.equal(r.status,400,variant+':'+await r.clone().text());assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,100);}});
test('stapler stock identity or authoritative source product changing at commit rolls back all deductions',async()=>{for(const race of [()=>db.exec("UPDATE inventory_items SET catalog_item_id='CAT-23C332BC-A' WHERE id='BOX'"),()=>db.exec("UPDATE inventory_items SET catalog_item_id='CAT-CDE0D828-B' WHERE id='BOX'"),()=>db.exec("UPDATE inventory_items SET unit='گرم' WHERE id='BOX'"),()=>db.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='CAT-FE5713E0-B'"),()=>db.exec("UPDATE products SET code='OTHER' WHERE id='PR'")]){const api=await staplerFixture();hook=race;const r=await post(api,staplerPayload());assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,100);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);}});
test('Danesh packaging projection supplies WH-PACK choices despite stock submenu denial and no warehouse grant',async()=>{
 const api=await staplerFixture();Object.assign(user,{id:'usr-danesh',roleTitle:'مسئول واحد بسته‌بندی'});const effective={...user,permissions:[{viewId:'packaging',canView:1,canRecord:1,canEdit:1,canApprove:0},{viewId:'warehouse',canView:1,canRecord:1,canEdit:1,canApprove:0},{viewId:'warehouse:stock',canView:0,canRecord:0,canEdit:0,canApprove:0}]};permissionGate=(view,action)=>permissionAllows(effective,view,action);
 db.exec("UPDATE warehouses SET keeper_user_id='usr-danesh' WHERE id='P';INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,supplier) VALUES('PRIVATE','F','PRIVATE-STOCK','عدد',999,'PRIVATE-SUPPLIER')");assert.equal(permissionGate('warehouse:stock','view'),false);assert.equal(db.prepare("SELECT COUNT(*) n FROM warehouse_user_access WHERE user_id='usr-danesh'").get().n,0);
 const r=await api.GET(new Request('http://test.invalid/api'));assert.equal(r.status,200);const body=await r.json();assert.ok(body.packagingItems.some(i=>i.id==='BOX'));assert.ok(body.packagingItems.some(i=>i.id==='BOX-C'));assert.ok(body.packagingItems.some(i=>i.id==='CARTON'));assert.ok(body.packagingItems.every(i=>i.warehouseId==='P'&&i.warehouseCode==='WH-PACK'));assert.doesNotMatch(JSON.stringify(body),/PRIVATE-STOCK|PRIVATE-SUPPLIER|"supplier"/);
 const saved=await post(api,staplerPayload());assert.equal(saved.status,201,await saved.clone().text());assert.equal((await saved.json()).packagingItems.find(i=>i.id==='BOX').currentQty,97);assert.equal(db.prepare("SELECT COUNT(*) n FROM warehouse_user_access WHERE user_id='usr-danesh'").get().n,0);
});
test('packaging projection respects active masters and packaging-view denial without granting warehouse scope',async()=>{
 const api=await staplerFixture();db.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='CAT-FE5713E0-B'");let r=await api.GET(new Request('http://test.invalid/api')),body=await r.json();assert.equal(body.packagingItems.some(i=>i.id==='BOX'),false);assert.equal(body.packagingItems.some(i=>i.id==='BOX-C'),true);db.exec("UPDATE warehouses SET is_active=0 WHERE id='P'");body=await(await api.GET(new Request('http://test.invalid/api'))).json();assert.deepEqual(body.packagingItems,[]);permissionGate=()=>false;r=await api.GET(new Request('http://test.invalid/api'));assert.equal(r.status,403);assert.equal((await r.json()).packagingItems,undefined);
});
test('active WH-FP supports final packaging when legacy WH-FIN is inactive',async()=>{const api=await fixture();db.exec("UPDATE warehouses SET is_active=0,code='WH-FIN' WHERE id='F';INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('FP','WH-FP','نهایی','finished')");const r=await post(api);assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare("SELECT target_warehouse_id id FROM quality_releases WHERE source_type='packaging'").get().id,'FP');});
test('scoped Danesh receipt records actual counted quantity and preserves declaration',async()=>{const api=await fixture();permissionGate=(v)=>v.startsWith('packaging');user.id='usr-danesh';db.exec("DELETE FROM packaging_receipts;UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='SRC';UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved' WHERE id='Q';UPDATE inventory_items SET current_qty=0 WHERE id='SRC'");const p={action:'receive',sourceReleaseId:'Q',receivedQty:97,discrepancyReason:'اصلاح شمارش با تحویل دهنده'};let r=await post(api,p);assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,97);assert.equal(db.prepare("SELECT quantity q FROM quality_releases WHERE id='Q'").get().q,100);assert.equal(db.prepare('SELECT received_qty q FROM packaging_receipts').get().q,97);r=await post(api,p);assert.equal(r.status,409);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,97);});

test('counted receipts retain physical validations while rejected QC is informational',async()=>{for(const variant of ['empty','negative','fraction','excess','reason','unauthorized','rejected','wrongtarget']){const api=await fixture();user.id='usr-danesh';db.exec("DELETE FROM packaging_receipts;UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='SRC';UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved' WHERE id='Q';UPDATE inventory_items SET current_qty=0 WHERE id='SRC'");const p={action:'receive',sourceReleaseId:'Q',receivedQty:100,discrepancyReason:''};if(variant==='empty')p.receivedQty='';if(variant==='negative')p.receivedQty=-1;if(variant==='fraction')p.receivedQty=1.2;if(variant==='excess')p.receivedQty=101;if(variant==='reason')p.receivedQty=99;if(variant==='unauthorized')user.id='other';if(variant==='rejected')db.exec("UPDATE quality_releases SET qc_status='qc_rejected' WHERE id='Q'");if(variant==='wrongtarget')db.exec("UPDATE quality_releases SET target_warehouse_id='F' WHERE id='Q'");const r=await post(api,p);if(variant==='rejected'){assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare('SELECT qc_status FROM quality_releases').get().qc_status,'qc_rejected');}else assert.ok([400,403].includes(r.status),variant+':'+await r.clone().text());assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,variant==='rejected'?1:0);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_receipts').get().n,variant==='rejected'?1:0);}});
test('counted receipt idempotent retry, zero rejection, pending projection, and physical conservation',async()=>{let api=await fixture();user.id='usr-danesh';db.exec("DELETE FROM packaging_receipts;UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='SRC';UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved' WHERE id='Q';UPDATE inventory_items SET current_qty=0 WHERE id='SRC'");let data=await (await api.GET(new Request('http://test.invalid'))).json();assert.equal(data.pendingReceipts[0].declaredQty,100);assert.equal(data.pendingReceipts[0].canReceive,true);const key=crypto.randomUUID(),p={action:'receive',sourceReleaseId:'Q',receivedQty:97,discrepancyReason:'تطبیق شمارش'};assert.equal((await post(api,p,key)).status,201);const retry=await post(api,p,key);assert.equal(retry.headers.get('Idempotency-Status'),'replayed');assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);let r=await post(api,payload());assert.equal(r.status,201,await r.clone().text());data=await r.json();assert.equal(data.sources[0].remainingReleaseQty,83);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,83);const audit=db.prepare('SELECT * FROM packaging_receipts').get();assert.equal(audit.received_by_user_id,'usr-danesh');assert.ok(audit.received_at);api=await fixture();user.id='usr-danesh';db.exec("DELETE FROM packaging_receipts;UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='SRC';UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved' WHERE id='Q';UPDATE inventory_items SET current_qty=0 WHERE id='SRC'");const beforeZero=JSON.stringify(['inventory_items','inventory_movements','packaging_receipts','quality_releases','operation_requests'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));r=await post(api,{...p,receivedQty:0});assert.equal(r.status,400,await r.clone().text());assert.equal(JSON.stringify(['inventory_items','inventory_movements','packaging_receipts','quality_releases','operation_requests'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all())),beforeZero);});
test('receipt competing generic receipt aborts without double credit',async()=>{const api=await fixture();user.id='usr-danesh';db.exec("DELETE FROM packaging_receipts;UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='SRC';UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved' WHERE id='Q';UPDATE inventory_items SET current_qty=0 WHERE id='SRC'");hook=()=>db.exec("UPDATE quality_releases SET status='received' WHERE id='Q';UPDATE inventory_items SET current_qty=100 WHERE id='SRC'");const r=await post(api,{action:'receive',sourceReleaseId:'Q',receivedQty:100});assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_receipts').get().n,0);});
test('receipt canonical catalog mapping and foreign identity guard',async()=>{for(const kind of ['new','foreign']){const api=await fixture();user.id='usr-danesh';db.exec("DELETE FROM packaging_receipts;UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='SRC';UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved' WHERE id='Q';UPDATE inventory_items SET current_qty=0 WHERE id='SRC';INSERT OR IGNORE INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('CAT-P','CAT-P','محصول','عدد',1),('FOREIGN','FOREIGN','دیگر','عدد',1)");if(kind==='new')db.exec("DELETE FROM inventory_items WHERE id='SRC'");if(kind==='foreign')db.exec("UPDATE inventory_items SET catalog_item_id='FOREIGN' WHERE id='SRC'");const r=await post(api,{action:'receive',sourceReleaseId:'Q',receivedQty:100});assert.equal(r.status,kind==='new'?201:409,kind+':'+await r.clone().text());if(kind==='new')assert.equal(db.prepare("SELECT catalog_item_id c FROM inventory_items WHERE lot_number='SOURCE-LOT'").get().c,'CAT-P');else assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_receipts').get().n,0);}});

test('hemoclip receipt and both packaging stages use the finished ID through the exact product recode and retain the original Lot',async()=>{
 for(const mode of ['legacy','between-codes','recoded','foreign-unit','conflicting-link']){
  const api=await fixture(()=>{
   db.exec(`INSERT INTO products(id,code,name,family,variant) VALUES('PRD-HMC-L','HMC-L','هموکلیپس Large','هموکلیپس','Large');
    UPDATE bom_revisions SET product_id='PRD-HMC-L',status='archived' WHERE id='BR';
    UPDATE inventory_catalog SET is_active=0 WHERE id='CAT-P';
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
     ('CAT-a9a859e2-4','ITM-4E2B5743','هموکلیپس Large','عدد'),('CAT-1C49E196-B','HPA-L','کلیپس سایز L','عدد');
    UPDATE inventory_items SET item_name='هموکلیپس Large',catalog_item_id='CAT-a9a859e2-4',current_qty=0 WHERE id='SRC';
    INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty,lot_number)
     VALUES('COMPONENT','P','کلیپس سایز L','عدد','CAT-1C49E196-B',50,'PART-LOT');
    INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
     VALUES('L-ORDER','L-ORDER','','','هموکلیپس Large','BR',1,'1405/07/30',100,'Test','PK-TEST','تست');
    INSERT INTO catalog_identity_events(id,catalog_item_id,revision,product_id,product_code,product_name,reason,source_reference,created_by_user_id,created_by_name)
     VALUES('L-LINK','CAT-a9a859e2-4',1,'PRD-HMC-L','HMC-L','هموکلیپس Large','Fixture only','Local test','test','Test');`);
  });
  db.exec(`UPDATE workflow_records SET product_name='هموکلیپس Large',work_order_code='L-ORDER',record_mode='operational' WHERE id='WF';
   UPDATE quality_releases SET item_name='هموکلیپس Large',status='qc_approved',qc_status='qc_approved' WHERE id='Q';
   DELETE FROM packaging_receipts;
   INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('RAW','WH-RAW','مواد اولیه','usr-ghavamzadeh');
   UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='F';UPDATE inventory_items SET warehouse_id='RAW' WHERE id='CARTON';`);
  if(mode!=='legacy')db.exec("UPDATE products SET code='HPA-L' WHERE id='PRD-HMC-L'");
  if(mode==='recoded'||mode==='foreign-unit')db.exec("UPDATE inventory_catalog SET code='EC002' WHERE id='CAT-1C49E196-B'");
  if(mode==='foreign-unit')db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('FOREIGN','HPA-L','نام دیگر','کیلوگرم')");
  if(mode==='conflicting-link')db.exec(`INSERT INTO catalog_identity_events(id,catalog_item_id,revision,product_id,product_code,product_name,reason,source_reference,created_by_user_id,created_by_name)
     VALUES('WRONG-PROOF','CAT-1C49E196-B',1,'PRD-HMC-L','HPA-L','هموکلیپس Large','Fixture only','Local test','test','Test');`);
  const receive=await post(api,{action:'receive',sourceReleaseId:'Q',receivedQty:100});
  if(mode==='foreign-unit'||mode==='conflicting-link'){
   assert.equal(receive.status,409,await receive.clone().text());
   assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
   continue;
  }
  assert.equal(receive.status,201,await receive.clone().text());
  const packed=await post(api,payload({returnedToAssemblyQty:0,deliveredQty:11}));
  assert.equal(packed.status,201,await packed.clone().text());
  const batch=db.prepare('SELECT * FROM packaging_batches').get();
  assert.deepEqual([batch.bom_revision_id,batch.source_inventory_item_id,batch.final_lot],['BR','SRC','SOURCE-LOT']);
  const finalUser={id:'usr-ghavamzadeh',displayName:'آزمون قوام‌زاده'},request=()=>new Request('http://test.invalid/api',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()}}),options={canUseWarehouse:async()=>true};
  const carton={flowVersion:PHYSICAL_PACKAGING_VERSION,batchId:batch.id};
  assert.equal((await recordPhysicalPackaging(adapter,finalUser,{...carton,action:'receive-carton',receivedQty:11},request(),options)).status,201);
  const complete=await recordPhysicalPackaging(adapter,finalUser,{...carton,action:'complete-carton',completionDate:'1405/07/30',materials:{C:'CARTON'}},request(),options);
  assert.equal(complete.status,201,await complete.clone().text());
  const result=db.prepare("SELECT catalog_item_id,lot_number,current_qty FROM inventory_items WHERE warehouse_id='F'").get();
  assert.deepEqual([result.catalog_item_id,result.lot_number,result.current_qty],['CAT-a9a859e2-4','SOURCE-LOT',11]);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='COMPONENT'").get().current_qty,50);
 }
});

test('a new XL finished identity receives the original Lot without reusing the recoded clip master',async()=>{
 const api=await fixture(()=>{
  db.exec(`INSERT INTO products(id,code,name,family,variant) VALUES('PRD-HMC-XL','HPA-XL','هموکلیپس XLarge','هموکلیپس','XLarge');
    UPDATE bom_revisions SET product_id='PRD-HMC-XL',status='archived' WHERE id='BR';
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
     ('XL-FINISHED','HPA-XL','هموکلیپس XLarge','عدد'),('CAT-34145F52-F','EC003','کلیپس سایز XL','عدد');
    INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty,lot_number)
     VALUES('XL-COMPONENT','P','کلیپس سایز XL','عدد','CAT-34145F52-F',50,'SOURCE-LOT');
    INSERT INTO catalog_identity_events(id,catalog_item_id,revision,product_id,product_code,product_name,reason,source_reference,created_by_user_id,created_by_name)
     VALUES('XL-LINK','XL-FINISHED',1,'PRD-HMC-XL','HPA-XL','هموکلیپس XLarge','Fixture only','Local test','test','Test');`);
 });
 db.exec(`UPDATE workflow_records SET product_name='هموکلیپس XLarge',record_mode='operational' WHERE id='WF';
  UPDATE quality_releases SET item_name='هموکلیپس XLarge',status='qc_approved',qc_status='qc_approved' WHERE id='Q';
  DELETE FROM packaging_receipts;DELETE FROM inventory_items WHERE id='SRC';`);
 const received=await post(api,{action:'receive',sourceReleaseId:'Q',receivedQty:100});
 assert.equal(received.status,201,await received.clone().text());
 const item=db.prepare("SELECT id,catalog_item_id,lot_number,current_qty FROM inventory_items WHERE item_name='هموکلیپس XLarge'").get();
 assert.deepEqual([item.catalog_item_id,item.lot_number,item.current_qty],['XL-FINISHED','SOURCE-LOT',100]);
 const packed=await post(api,payload({returnedToAssemblyQty:0,deliveredQty:11}));
 assert.equal(packed.status,201,await packed.clone().text());
 assert.equal(db.prepare('SELECT source_inventory_item_id FROM packaging_batches').get().source_inventory_item_id,item.id);
 assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='XL-COMPONENT'").get().current_qty,50);
});

test('receipt catalog deactivation rename unit and inventory identity races roll back stock',async()=>{for(const race of ["UPDATE inventory_catalog SET is_active=0 WHERE id='CAT-P'","UPDATE inventory_catalog SET name='تغییر' WHERE id='CAT-P'","UPDATE inventory_catalog SET base_unit='گرم' WHERE id='CAT-P'","UPDATE inventory_items SET catalog_item_id='' WHERE id='SRC'"]){const api=await fixture();user.id='usr-danesh';db.exec("DELETE FROM packaging_receipts;UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='SRC';UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved' WHERE id='Q';UPDATE inventory_items SET current_qty=0 WHERE id='SRC';INSERT OR IGNORE INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('CAT-P','CAT-P','محصول','عدد',1);UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='SRC'");hook=()=>db.exec(race);const r=await post(api,{action:'receive',sourceReleaseId:'Q',receivedQty:100});assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_receipts').get().n,0);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,0);}});
test('receipt replay checks current Danesh identity and both record permissions before returning receipt',async()=>{const api=await fixture();user.id='usr-danesh';db.exec("DELETE FROM packaging_receipts;UPDATE inventory_items SET catalog_item_id='CAT-P' WHERE id='SRC';UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved' WHERE id='Q';UPDATE inventory_items SET current_qty=0 WHERE id='SRC'");const key=crypto.randomUUID(),p={action:'receive',sourceReleaseId:'Q',receivedQty:100};assert.equal((await post(api,p,key)).status,201);for(const denied of ['packaging','packaging:batches']){permissionGate=(v,a)=>!(v===denied&&a==='record');assert.equal((await post(api,p,key)).status,403);}permissionGate=()=>true;user.id='other';assert.equal((await post(api,p,key)).status,403);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);});


test('counted receipt rejects missing or ambiguous master mapping without creating empty catalog stock',async()=>{
 for(const kind of ['missing','inactive']){const api=await fixture();db.exec("DELETE FROM packaging_receipts;UPDATE quality_releases SET status='pending_qc' WHERE id='Q';UPDATE inventory_items SET current_qty=0 WHERE id='SRC'");if(kind==='missing')db.exec("DELETE FROM inventory_catalog WHERE id='CAT-P'");else db.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='CAT-P'");const response=await post(api,{action:'receive',sourceReleaseId:'Q',receivedQty:100});assert.equal(response.status,409);assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='SRC'").get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_receipts').get().n,0);}
});
test('new product packing rejects ambiguous or foreign source stock identity and missing actual carton BOM before deductions',async()=>{
 for(const kind of ['duplicate','foreign','carton']){const api=await fixture(()=>{if(kind==='carton')db.exec("DELETE FROM bom_lines WHERE id='C'")});if(kind==='duplicate')db.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,lot_number,current_qty,catalog_item_id) VALUES('DUP','P','محصول','عدد','SOURCE-LOT',100,'CBOX')");if(kind==='foreign')db.exec("UPDATE inventory_items SET catalog_item_id='CBOX' WHERE id='SRC'");const response=await post(api);assert.equal(response.status,409);assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='BOX'").get().n,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);}
});


test('invalid deferred carton or carton label definitions cannot consume Danesh stock or freeze a stage',async()=>{
 for(const kind of ['zero','unit','label']){const api=await fixture(()=>{if(kind==='zero')db.exec("UPDATE bom_lines SET quantity='0' WHERE id='C'");if(kind==='unit')db.exec("UPDATE bom_lines SET unit='گرم' WHERE id='C'");if(kind==='label')db.exec("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('CL','BR','بسته‌بندی','لیبل کارتن','invalid','عدد');INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CCL','CCL','لیبل کارتن','عدد')");});const r=await post(api);assert.equal(r.status,409,kind+':'+await r.clone().text());assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='SRC'").get().n,100);assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='BOX'").get().n,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_carton_stages').get().n,0);}
});


test('assembly lot is authoritative: omitted inherits, tampered or blank-source requests never change stock',async()=>{
 for(const mode of ['omitted','mismatch','blank-source']){
  const api=await fixture();await api.GET(new Request('http://test.invalid/api'));
  const p=payload();if(mode==='omitted')delete p.finalLot;else if(mode==='mismatch')p.finalLot='REPLACEMENT';else db.exec("UPDATE quality_releases SET lot_number='' WHERE id='Q';UPDATE inventory_items SET lot_number='' WHERE id='SRC'");
  const before=JSON.stringify(['inventory_items','inventory_movements','packaging_batches','quality_releases'].map(t=>db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()));
  const key=crypto.randomUUID(),r=await post(api,p,key);
  if(mode==='omitted'){
   assert.equal(r.status,201,await r.clone().text());const saved=db.prepare('SELECT source_lot,final_lot FROM packaging_batches').get();assert.equal(saved.source_lot,'SOURCE-LOT');assert.equal(saved.final_lot,'SOURCE-LOT');assert.equal(db.prepare("SELECT lot_number FROM quality_releases WHERE source_type='packaging'").get().lot_number,'SOURCE-LOT');
   assert.equal((await post(api,p,key)).status,201);
  }else{assert.equal(r.status,400,await r.clone().text());assert.match((await r.json()).error,/لات|Lot/);assert.equal(JSON.stringify(['inventory_items','inventory_movements','packaging_batches','quality_releases'].map(t=>db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all())),before);}
 }
});


test('assembly release lot and the exact selected physical row remain pinned until commit',async()=>{
 for(const mode of ['release-lot','physical-row-lot']){
  const api=await fixture();await api.GET(new Request('http://test.invalid/api'));let raced;
  const snapshot=()=>JSON.stringify(['inventory_items','inventory_movements','packaging_batches','quality_releases'].map(t=>db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()));
  hook=()=>{if(mode==='release-lot')db.exec("UPDATE quality_releases SET lot_number='CONCURRENT' WHERE id='Q'");else db.exec("UPDATE inventory_items SET lot_number='CONCURRENT' WHERE id='SRC';INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('OTHER-SOURCE','P','CAT-P','محصول','عدد','SOURCE-LOT',100)");raced=snapshot();};
  const r=await post(api);assert.equal(r.status,409,mode+': '+await r.clone().text());assert.equal(snapshot(),raced,mode);
 }
});


test('authenticity list includes batches that have aged off the recent 200-row table',async()=>{
 const api=await fixture();
 const insert=db.prepare("INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,scrap_qty,packaging_date,created_by_user_id,created_by_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
 for(let i=0;i<201;i+=1){
  const id='OLD-'+String(i).padStart(3,'0');
  const created='2020-01-01 '+String(Math.floor(i/60)).padStart(2,'0')+':'+String(i%60).padStart(2,'0')+':00';
  insert.run(id,id,'Q','WF','SRC','محصول','BR',1,'SOURCE-LOT','LOT-'+id,1,0,'1400/01/01','PK-TEST','قدیمی',created);
 }
 const data=await (await api.GET(new Request('http://test.invalid'))).json();
 assert.equal(data.batches.length,200);
 const authenticityIds=data.authenticityBatches.map(row=>row.id);
 assert.ok(authenticityIds.includes('OLD-000'),'oldest batch must remain selectable for authenticity print');
 assert.ok(authenticityIds.length>=201);
 assert.equal(data.batches.some(row=>row.id==='OLD-000'),false);
});

test('previously received pack warehouse batch without a counted receipt stays in the receive queue and completes without double stock',async()=>{
 const api=await fixture();
 user.id='usr-danesh';
 db.exec("DELETE FROM packaging_receipts;UPDATE inventory_items SET catalog_item_id='CAT-P',current_qty=100 WHERE id='SRC';UPDATE quality_releases SET status='received' WHERE id='Q'");
 const data=await (await api.GET(new Request('http://test.invalid'))).json();
 const pending=data.pendingReceipts.find(row=>row.id==='Q');
 assert.ok(pending,'received batch missing a counted receipt must appear in the receive queue');
 assert.equal(pending.canReceive,true);
 const beforeQty=db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q;
 const r=await post(api,{action:'receive',sourceReleaseId:'Q',receivedQty:100});
 assert.equal(r.status,201,await r.clone().text());
 assert.equal(db.prepare('SELECT received_qty q FROM packaging_receipts WHERE source_release_id=\'Q\'').get().q,100);
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,beforeQty);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 const after=await (await api.GET(new Request('http://test.invalid'))).json();
 assert.equal(after.pendingReceipts.some(row=>row.id==='Q'),false);
 const replay=await post(api,{action:'receive',sourceReleaseId:'Q',receivedQty:100});
 assert.equal(replay.status,409);
});
