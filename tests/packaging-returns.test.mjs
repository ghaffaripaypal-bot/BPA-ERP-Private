import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {calculatePackagingConsumption} from '../app/lib/packaging-consumption.mjs';

const root=new URL('../',import.meta.url),url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,hook;
const user={id:'PK-TEST',displayName:'آزمون محلی',roleTitle:'مسئول بسته‌بندی'};
const adapter={prepare(sql){let args=[];return {sql,bind(...a){args=a;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){if(hook&&ss.some(s=>s.sql.includes('PACKAGING_TRANSACTION_CONFLICT'))){const fn=hook;hook=null;fn();}db.exec('BEGIN');try{const out=[];for(const s of ss)out.push(/^\s*(SELECT|PRAGMA)/.test(s.sql)?await s.all():s.run());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__packagingReturns={adapter,user};
async function fixture(){
 db?.close();db=new DatabaseSync(':memory:');hook=null;
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec(`INSERT INTO warehouses(id,code,name) VALUES('P','WH-PACK','بسته‌بندی'),('F','WH-FIN','نهایی'),('A','WH-ASSEMBLY','مونتاژ'),('S','WH-SCRAP','ضایعات');
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('SRC','P','محصول','عدد',100,'SOURCE-LOT'),('BOX','P','جعبه','عدد',100,'BOX-LOT'),('CARTON','P','کارتن','عدد',100,'CARTON-LOT');
 INSERT INTO products(id,code,name,family,variant) VALUES('PR','TEST','محصول','تست','تست');
 INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('BR','PR',1,'active');
 INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('B','BR','بسته‌بندی','جعبه','1/5','عدد'),('C','BR','بسته‌بندی','کارتن','1/20','عدد');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,created_by_user_id,created_by_name,bom_revision_id,bom_revision_no) VALUES('WF','production','','','','محصول','1405/07/30','PK-TEST','تست','BR',1);
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name) VALUES('Q','Q','production','WF','P','محصول','عدد',100,'SOURCE-LOT','received','PK-TEST','تست');`);
 let source=readFileSync(new URL('app/api/packaging-batches/route.ts',root),'utf8').replaceAll('"../../../db"',JSON.stringify(url('export const getD1=()=>globalThis.__packagingReturns.adapter;'))).replaceAll('"../../../db/auth"',JSON.stringify(url('export const requireSessionUser=async()=>globalThis.__packagingReturns.user;export const requireRolePermission=async()=>{};export const hasRolePermission=async()=>true;')));
 source=source.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('app/api/packaging-batches/route.ts',root)).href));
 return import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
const payload=(extra={})=>({sourceReleaseId:'Q',packagingDate:'1405/07/30',finalLot:'FINAL-LOT',packedQty:11,returnedToAssemblyQty:3,deliveredQty:14,consumptions:[{bomLineId:'B',inventoryItemId:'BOX',quantity:999},{bomLineId:'C',inventoryItemId:'CARTON',quantity:999}],...extra});
const post=(api,p=payload(),key=crypto.randomUUID())=>api.POST(new Request('http://test.invalid/api',{method:'POST',headers:{'content-type':'application/json','Idempotency-Key':key},body:JSON.stringify(p)}));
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
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='CARTON'").get().q,99);
 const returned=db.prepare("SELECT item_name,lot_number,current_qty FROM inventory_items WHERE warehouse_id='A'").get();assert.deepEqual({...returned},{item_name:'محصول',lot_number:'SOURCE-LOT',current_qty:3});
 const b=db.prepare("SELECT scrap_qty,returned_to_assembly_qty,box_consumed_qty,carton_consumed_qty,discrepancy_qty FROM packaging_batches WHERE id<>'OLD'").get();assert.deepEqual({...b},{scrap_qty:0,returned_to_assembly_qty:3,box_consumed_qty:3,carton_consumed_qty:1,discrepancy_qty:0});
 assert.equal(db.prepare("SELECT scrap_qty FROM packaging_batches WHERE id='OLD'").get().scrap_qty,2);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM quality_releases WHERE source_type='packaging_scrap'").get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE warehouse_id='A' AND lot_number='SOURCE-LOT' AND quantity=3").get().n,1);
 assert.equal((await r.json()).sources[0].remainingReleaseQty,84);
 r=await post(api,payload(),key);assert.equal(r.status,201);assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE warehouse_id='A'").get().q,3);
});
test('missing BOM factor, wrong stock identity, duplicate line and new scrap fail before stock writes',async()=>{
 for(const variant of ['factor','identity','duplicate','scrap']){const api=await fixture();const p=payload();if(variant==='factor')db.exec("UPDATE bom_lines SET quantity='' WHERE id='B'");if(variant==='identity')p.consumptions[0].inventoryItemId='CARTON';if(variant==='duplicate')p.consumptions.push(p.consumptions[0]);if(variant==='scrap')p.scrapQty=3;const r=await post(api,p);assert.equal(r.status,400,variant+':'+await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);}
});
test('concurrent source depletion rolls back return, BOM consumption and idempotency receipt',async()=>{const api=await fixture();hook=()=>db.exec("UPDATE inventory_items SET current_qty=1 WHERE id='SRC'");const r=await post(api);assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='A'").get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,0);});
test('return adds only to same product, lot and unit; destination conflicts roll back everything',async()=>{
 let api=await fixture();db.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('EXIST','A','محصول','عدد',5,'SOURCE-LOT'),('OTHER','A','محصول','عدد',7,'OTHER-LOT');`);
 let r=await post(api);assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='EXIST'").get().q,8);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='OTHER'").get().q,7);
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
 const api=await fixture();db.exec("UPDATE bom_lines SET item_name='جعبه',quantity='1/5' WHERE id='C';UPDATE inventory_items SET current_qty=5 WHERE id='BOX'");
 const p=payload();p.consumptions[1].inventoryItemId='BOX';const r=await post(api,p);assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,5);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});
test('concurrent release use rolls back although physical source stock still covers request',async()=>{
 const api=await fixture();hook=()=>db.exec(`INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,scrap_qty,packaging_date,created_by_user_id,created_by_name) VALUES('WINNER','WINNER','Q','WF','SRC','محصول','BR',1,'SOURCE-LOT','WIN-FINAL',0,90,'1405/07/30','PK-TEST','تست');`);
 const r=await post(api);assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,0);
});
test('actual box/carton scrap adds to exact material deduction and receipt replay never consumes twice',async()=>{const api=await fixture(),key=crypto.randomUUID(),p=payload({boxScrapQty:2,cartonScrapQty:1});let r=await post(api,p,key);assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,95);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='CARTON'").get().q,98);assert.equal(db.prepare("SELECT quantity q FROM packaging_consumptions WHERE bom_line_id='B'").get().q,5);r=await post(api,p,key);assert.equal(r.status,201);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,95);});
test('ambiguous box scrap allocation and invalid counts fail before stock writes',async()=>{for(const variant of ['ambiguous','negative','fraction']){const api=await fixture(),p=payload({boxScrapQty:2});if(variant==='ambiguous'){db.exec("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('B2','BR','بسته‌بندی','جعبه','1/5','عدد')");p.consumptions.push({bomLineId:'B2',inventoryItemId:'BOX'});}if(variant==='negative')p.boxScrapQty=-1;if(variant==='fraction')p.boxScrapQty=0.5;const r=await post(api,p);assert.equal(r.status,400,variant+':'+await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,100);}});
test('carton/box labels remain ancillary manual materials and real fractions with embedded units parse',async()=>{
 assert.deepEqual(calculatePackagingConsumption([{id:'LABEL',itemName:'لیبل سایز کارتن مادر',quantity:'1 عدد',unit:''},{id:'B',itemName:'جعبه کلیپس',quantity:'1/14 عدد',unit:'عدد'},{id:'C',itemName:'کارتن کلیپس',quantity:'1/700 عدد',unit:'عدد'}],15),{quantities:{B:2,C:1},boxConsumedQty:2,cartonConsumedQty:1});
 const api=await fixture();db.exec("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('L','BR','بسته‌بندی','لیبل سایز کارتن مادر','1 عدد','');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('LABEL','P','لیبل سایز کارتن مادر','عدد',100,'LABEL-LOT')");const p=payload();p.consumptions.push({bomLineId:'L',inventoryItemId:'LABEL',quantity:2});const r=await post(api,p);assert.equal(r.status,201,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='LABEL'").get().q,98);
});
test('NCR quarantine racing packaging commit rolls back source, materials, returns and final release',async()=>{const api=await fixture();hook=()=>db.exec("INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,lot_number,source_type,unit,rejected_qty,status,created_by_user_id,created_by_name) VALUES('N','N','I','Q','محصول','SOURCE-LOT','production','عدد',1,'quarantined','PK-TEST','test')");const r=await post(api);assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='SRC'").get().q,100);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='BOX'").get().q,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);assert.equal(db.prepare("SELECT COUNT(*) n FROM quality_releases WHERE source_type='packaging'").get().n,0);assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='A'").get().n,0);});
