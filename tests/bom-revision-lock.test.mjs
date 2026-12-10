import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import {isAuthenticityBomLine} from '../app/lib/bom-authenticity-policy.mjs';
const root=new URL('../',import.meta.url),url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let sql,user,audit,editPermission=true,recordPermission=true,beforeBatch;
const adapter={prepare(q){let args=[];return{bind(...v){args=v;return this},async first(){return sql.prepare(q).get(...args)||null},async all(){return{results:sql.prepare(q).all(...args)}},async run(){return{meta:{changes:sql.prepare(q).run(...args).changes}}}}},async batch(ss){if(beforeBatch){const fn=beforeBatch;beforeBatch=null;fn();}sql.exec('BEGIN');try{const result=[];for(const s of ss)result.push(await s.run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
globalThis.__bomLock={adapter,get user(){return user},get editPermission(){return editPermission},get recordPermission(){return recordPermission},audit:async(u,event)=>audit.push(event)};
let source=readFileSync(new URL('app/api/catalog/route.ts',root),'utf8');
for(const [path,code] of [['../../../db','export const getD1=()=>globalThis.__bomLock.adapter'],['../../../db/runtime-schema',`export const getRuntimeD1=()=>globalThis.__bomLock.adapter;export {runtimeSchemaErrorMessage} from ${JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)}`],['../../../db/auth','export const requireSessionUser=async()=>globalThis.__bomLock.user;export const requireRolePermission=async(_u,_v,a)=>{if(a==="record"&&!globalThis.__bomLock.recordPermission)throw Error("ROLE_PERMISSION_DENIED")};export const isProductionPlanner=()=>true;export const hasRolePermission=async()=>globalThis.__bomLock.editPermission'],['../../../db/audit','export const writeAudit=(...a)=>globalThis.__bomLock.audit(...a)']])source=source.replaceAll(JSON.stringify(path),JSON.stringify(url(code)));
source=source.replace(/["'](\.\.\/\.\.\/lib\/[^"'\n]+\.mjs)["']/g,(_,p)=>JSON.stringify(new URL(p,new URL('app/api/catalog/route.ts',root)).href));
const api=await import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
function setup(used=true){sql?.close();sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));if(!sql.prepare('PRAGMA table_info(bom_revisions)').all().some(c=>c.name==='bom_name'))sql.exec(`ALTER TABLE bom_revisions ADD COLUMN bom_name TEXT NOT NULL DEFAULT ''`);if(!sql.prepare('PRAGMA table_info(bom_lines)').all().some(c=>c.name==='catalog_item_id'))sql.exec(`ALTER TABLE bom_lines ADD COLUMN catalog_item_id TEXT NOT NULL DEFAULT ''`);user={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر'};audit=[];editPermission=true;recordPermission=true;beforeBatch=undefined;sql.exec(`INSERT INTO products(id,code,name) VALUES('P','TEST','محصول آزمایشی');INSERT INTO bom_revisions(id,product_id,revision_no,bom_name) VALUES('R','P',1,'BOM 1');INSERT INTO bom_lines(id,bom_revision_id,item_name,quantity,unit) VALUES('L','R','قطعه','1','عدد');`);if(used)sql.exec(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,bom_revision_id,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/07','محصول آزمایشی','R',10,'1405/07/01','1405/07/30','test','test')`);}
const post=body=>api.POST(new Request('http://test.invalid/api/catalog',{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'}}));
const labelRevision='BOM-PDF-20261031-PA-BF-23-1',labelLine=labelRevision+'-ROW-003';
const labelSource={sourceFile:'BOM-Forceps23.pdf',sourceSha256:'e3ee8b9739a8a09f17e60f80764990331b062f7e4afc0614baf60349a80f89fb',page:1,sourceBom:'BOM1',sourceRow:3,sourceQuantity:'1',sourceUnit:'عدد',quantityBasis:'pieceCount'};
function labelSetup({notes=labelSource,quantity='1',unit='رول',used=false,id=labelLine}={}){
 setup(false);sql.exec("DELETE FROM bom_lines WHERE id='L';DELETE FROM bom_revisions WHERE id='R';UPDATE products SET code='PA-BF-23',name='فورسپس سایز 23' WHERE id='P';INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','EL009','لیبل 8*10','رول')");
 sql.prepare("INSERT INTO bom_revisions(id,product_id,revision_no,bom_name,status) VALUES(?,'P',1,'مرجع','active')").run(labelRevision);
 sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit,notes) VALUES(?,?,'بسته‌بندی','لیبل 8*10','EL009','C',?,?,?)").run(id,labelRevision,quantity,unit,JSON.stringify(notes));
 if(used)sql.prepare("INSERT INTO production_plans(id,plan_code,plan_month,product_name,bom_revision_id,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/07','فورسپس سایز 23',?,10,'1405/07/01','1405/07/30','test','test')").run(labelRevision);
}
const cloneLabel=()=>post({action:'create-revision',productId:'P',sourceRevisionId:labelRevision,changeReason:'اصلاح منبع لیبل'});
test('cloning the verified legacy EL009 source produces one piece without rewriting the used source',async()=>{
 labelSetup({used:true});const old=sql.prepare('SELECT * FROM bom_lines WHERE id=?').get(labelLine);const r=await cloneLabel();assert.equal(r.status,201,await r.clone().text());
 const line=sql.prepare("SELECT quantity,unit,notes FROM bom_lines WHERE bom_revision_id<>?").get(labelRevision);assert.equal(line.quantity,'1');assert.equal(line.unit,'عدد');assert.equal(line.notes,old.notes);assert.deepEqual(sql.prepare('SELECT * FROM bom_lines WHERE id=?').get(labelLine),old);
 const fresh=sql.prepare("SELECT b.id,b.bom_revision_id bomRevisionId,b.catalog_item_id catalogItemId,b.quantity,b.unit,b.notes,p.policy el009LinePolicy FROM bom_lines b JOIN el009_line_policy p ON p.line_id=b.id WHERE b.bom_revision_id<>?").get(labelRevision);assert.equal(safeBomAmount({...fresh,productCode:'PA-BF-23'},[{id:'C',code:'EL009',baseUnit:'رول'}]).amount,0.002);
 const proof=sql.prepare("SELECT after_data FROM audit_events WHERE action='create-revision'").get().after_data;assert.match(proof,/EL009/);assert.match(proof,/ROW-003/);
});
test('forged source provenance blocks cloning while an intentional new roll is copied exactly',async()=>{
 labelSetup({notes:{...labelSource,sourceSha256:'forged'}});let r=await cloneLabel();assert.equal(r.status,409);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);
 labelSetup({notes:{},quantity:'2',unit:'رول',id:'REAL-NEW-ROLL'});r=await cloneLabel();assert.equal(r.status,201,await r.clone().text());const line=sql.prepare('SELECT quantity,unit FROM bom_lines WHERE bom_revision_id<>?').get(labelRevision);assert.equal(line.quantity,'2');assert.equal(line.unit,'رول');
 labelSetup({notes:labelSource,quantity:'2',unit:'رول'});r=await cloneLabel();assert.equal(r.status,409);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);
 labelSetup({notes:{...labelSource,sourceQuantity:'2'},quantity:'2',unit:'رول'});r=await cloneLabel();assert.equal(r.status,409);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);
 labelSetup();sql.prepare('UPDATE bom_lines SET notes=? WHERE id=?').run('{invalid json',labelLine);r=await cloneLabel();assert.equal(r.status,409);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);
 labelSetup();sql.exec("UPDATE products SET code='WRONG-PRODUCT' WHERE id='P'");r=await cloneLabel();assert.equal(r.status,409);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);
});
test('cloning rejects malformed JSON-like provenance for a new roll but allows ordinary notes',async()=>{
 for(const notes of ['  {broken','  [broken']){labelSetup({notes:{},quantity:'2',unit:'رول',id:'REAL-NEW-ROLL'});sql.prepare('UPDATE bom_lines SET notes=? WHERE id=?').run(notes,'REAL-NEW-ROLL');const r=await cloneLabel();assert.equal(r.status,409);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);}
 labelSetup({notes:{},quantity:'2',unit:'رول',id:'REAL-NEW-ROLL'});sql.prepare('UPDATE bom_lines SET notes=? WHERE id=?').run('یادداشت آزاد','REAL-NEW-ROLL');const r=await cloneLabel();assert.equal(r.status,201,await r.clone().text());const line=sql.prepare('SELECT quantity,unit,notes FROM bom_lines WHERE bom_revision_id<>?').get(labelRevision);assert.deepEqual({...line},{quantity:'2',unit:'رول',notes:'یادداشت آزاد'});
});
test('the exact approved Stapler 1/1000 source is corrected to one label on clone',async()=>{
 setup(false);sql.exec("DELETE FROM bom_lines WHERE id='L';DELETE FROM bom_revisions WHERE id='R';UPDATE products SET code='STP-60P',name='استپلر 60P' WHERE id='P';INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','EL009','لیبل 8*10','رول');INSERT INTO bom_revisions(id,product_id,revision_no,bom_name,status) VALUES('BOM-PDF-20261031-STP-60P-1','P',1,'مرجع','active')");
 const notes={sourceFile:'BOM-Stapler60P.pdf',sourceSha256:'7a0288c60d3551c49f75b905dae6d6cf6220b58122cec5757abb3eb93796455f',page:1,sourceBom:'BOM1',sourceRow:26,quantityBasis:'consumption',sourceQuantity:'1/1000',sourceUnit:'رول'};
 sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit,notes) VALUES('BOM-PDF-20261031-STP-60P-1-ROW-026','BOM-PDF-20261031-STP-60P-1','بسته‌بندی','لیبل 8*10','EL009','C','1/1000','رول',?)").run(JSON.stringify(notes));
 const r=await post({action:'create-revision',productId:'P',sourceRevisionId:'BOM-PDF-20261031-STP-60P-1'});assert.equal(r.status,201,await r.clone().text());const cloned=sql.prepare("SELECT quantity,unit FROM bom_lines WHERE bom_revision_id<>'BOM-PDF-20261031-STP-60P-1'").get();assert.equal(cloned.quantity,'1');assert.equal(cloned.unit,'عدد');
});
test('cloning respects role and rejects a concurrent source change without partial revision',async()=>{
 labelSetup();recordPermission=false;assert.equal((await cloneLabel()).status,403);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);
 labelSetup();beforeBatch=()=>sql.prepare('UPDATE bom_lines SET quantity=? WHERE id=?').run('2',labelLine);const r=await cloneLabel();assert.equal(r.status,409);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);assert.equal(sql.prepare('SELECT quantity FROM bom_lines WHERE id=?').get(labelLine).quantity,'2');
 labelSetup();beforeBatch=()=>sql.exec("UPDATE inventory_catalog SET base_unit='عدد' WHERE id='C'");const catalogRace=await cloneLabel();assert.equal(catalogRace.status,409);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);
 labelSetup();beforeBatch=()=>sql.prepare('DELETE FROM el009_line_policy WHERE line_id=?').run(labelLine);const policyRace=await cloneLabel();assert.equal(policyRace.status,409);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);
 labelSetup();beforeBatch=()=>sql.exec("UPDATE products SET code='STALE' WHERE id='P'");const productRace=await cloneLabel();assert.equal(productRace.status,409);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);
});
test('clone audit insertion failure rolls back all revision and source changes',async()=>{
 labelSetup();const before=sql.prepare('SELECT * FROM bom_lines WHERE id=?').get(labelLine);beforeBatch=()=>sql.exec("CREATE TRIGGER STOP_CLONE_AUDIT BEFORE INSERT ON audit_events WHEN NEW.action='create-revision' BEGIN SELECT RAISE(ABORT,'LOCAL_AUDIT_FAIL');END");
 const r=await cloneLabel();assert.ok(r.status>=400);assert.equal(sql.prepare('SELECT count(*) n FROM bom_revisions').get().n,1);assert.deepEqual(sql.prepare('SELECT * FROM bom_lines WHERE id=?').get(labelLine),before);
});
test('a selectable alternative keeps the current default and can be authored independently',async()=>{setup(false);const r=await post({action:'create-revision',productId:'P',sourceRevisionId:'R',asAlternative:true,bomName:'جایگزین'});assert.equal(r.status,201);assert.equal(sql.prepare("SELECT status FROM bom_revisions WHERE id='R'").get().status,'active');const alt=sql.prepare("SELECT id,status FROM bom_revisions WHERE id<>'R' AND product_id='P'").get();assert.equal(alt.status,'available');const edit=await post({action:'add-line',bomRevisionId:alt.id,itemName:'قطعه دوم',quantity:'2',unit:'عدد'});assert.equal(edit.status,201,JSON.stringify(await edit.json()));});
test('used BOM display name is editable without rewriting frozen quantities or historical source metadata',async()=>{setup();const before=sql.prepare("SELECT * FROM bom_revisions WHERE id='R'").get(),lines=sql.prepare("SELECT * FROM bom_lines WHERE bom_revision_id='R'").all();const r=await post({action:'update-revision-label',revisionId:'R',bomName:'نام انتخابی مدیر',notes:'توضیح نمایشی',expectedMetadataRevision:0});assert.equal(r.status,201,JSON.stringify(await r.clone().json()));const result=await r.json();assert.equal(result.revisions.find(x=>x.id==='R').bomName,'نام انتخابی مدیر');assert.deepEqual(sql.prepare("SELECT * FROM bom_revisions WHERE id='R'").get(),before);assert.deepEqual(sql.prepare("SELECT * FROM bom_lines WHERE bom_revision_id='R'").all(),lines);const stale=await post({action:'update-revision-label',revisionId:'R',bomName:'نام قدیمی',expectedMetadataRevision:0});assert.equal(stale.status,409);});
for(const payload of [{action:'add-line',bomRevisionId:'R',itemName:'جدید',quantity:'1',unit:'عدد'},{action:'update-line',lineId:'L',itemName:'تغییر',quantity:'2',unit:'عدد'},{action:'delete-line',lineId:'L'},{action:'update-revision',revisionId:'R',bomName:'تغییر'},{action:'delete-revision',revisionId:'R'}])test(`used revision rejects ${payload.action} and preserves rows`,async()=>{setup();const before=sql.prepare("SELECT * FROM bom_lines WHERE id='L'").get();const r=await post(payload);assert.equal(r.status,409,JSON.stringify(await r.json()));assert.deepEqual(sql.prepare("SELECT * FROM bom_lines WHERE id='L'").get(),before)});
test('used product new revision needs authenticated owner identity and explicit reason',async()=>{setup();user.id='other';assert.equal((await post({action:'create-revision',productId:'P',sourceRevisionId:'R',changeReason:'اصلاح مرجع'})).status,403);user.id='usr-milad-zamani';assert.equal((await post({action:'create-revision',productId:'P',sourceRevisionId:'R'})).status,400);assert.equal(sql.prepare("SELECT count(*) n FROM bom_revisions WHERE product_id='P'").get().n,1)});
test('owner clones used revision without rewriting source and captures reason',async()=>{setup();const before=sql.prepare("SELECT * FROM bom_lines WHERE id='L'").get();const r=await post({action:'create-revision',productId:'P',sourceRevisionId:'R',changeReason:'اصلاح مرجع معتبر'});assert.equal(r.status,201,JSON.stringify(await r.json()));assert.deepEqual(sql.prepare("SELECT * FROM bom_lines WHERE id='L'").get(),before);assert.equal(sql.prepare("SELECT bom_revision_id FROM production_plans WHERE id='PLAN'").get().bom_revision_id,'R');assert.ok(sql.prepare("SELECT after_data FROM audit_events WHERE action='create-revision'").all().some(x=>x.after_data.includes('اصلاح مرجع معتبر'))||audit.some(x=>x.after?.changeReason==='اصلاح مرجع معتبر'))});
test('inactive product cannot receive an editable revision',async()=>{setup(false);sql.exec("UPDATE products SET is_active=0 WHERE id='P'");assert.equal((await post({action:'create-revision',productId:'P'})).status,409)});
test('database rejects a history race after preflight',()=>{setup(false);sql.exec(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,bom_revision_id,work_date,created_by_user_id,created_by_name) VALUES('W','module','PLAN','PLAN','ORDER','محصول آزمایشی','R','1405/07/01','test','test')`);assert.throws(()=>sql.exec("UPDATE bom_lines SET quantity='99' WHERE id='L'"),/BOM_REVISION_USED/)});


let orderSource=readFileSync(new URL('app/api/production-orders/route.ts',root),'utf8');
for(const [path,code] of [['../../../db','export const getD1=()=>globalThis.__bomLock.adapter'],['../../../db/runtime-schema',`export const getRuntimeD1=()=>globalThis.__bomLock.adapter;export {runtimeSchemaErrorMessage} from ${JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)}`],['../../../db/auth','export const requireSessionUser=async()=>globalThis.__bomLock.user;export const requireRolePermission=async()=>{};export const isProductionPlanner=()=>true;export const hasRolePermission=async()=>globalThis.__bomLock.editPermission']])orderSource=orderSource.replaceAll(JSON.stringify(path),JSON.stringify(url(code)));
orderSource=orderSource.replace(/["'](\.\.\/\.\.\/lib\/[^"'\n]+\.mjs)["']/g,(_,p)=>JSON.stringify(new URL(p,new URL('app/api/production-orders/route.ts',root)).href));
const orderApi=await import(url(ts.transpileModule(orderSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const change=(extra={})=>orderApi.POST(new Request('http://test.invalid/api/production-orders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'change-bom',id:'O',bomRevisionId:'R2',expectedBomRevisionId:'R',changeReason:'تغییر تأییدشده مدیر',...extra})}));
function orderSetup(){setup();for(const column of ['completed_date','completed_by_name','closed_at','lot_number'])if(!sql.prepare('PRAGMA table_info(production_orders)').all().some(c=>c.name===column))sql.exec(`ALTER TABLE production_orders ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);sql.exec(`INSERT INTO bom_revisions(id,product_id,revision_no,bom_name,status) VALUES('R2','P',2,'BOM 2','active');UPDATE bom_revisions SET status='archived' WHERE id='R';INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES('O','DT-TEST','PLAN','PLAN','محصول آزمایشی','R',1,'1405/07/01',10,'test','test','test')`)}
test('change-bom only lets authenticated owner with reason rebase unstarted order and audit both revisions',async()=>{orderSetup();user.id='other';assert.equal((await change()).status,403);user.id='usr-milad-zamani';assert.equal((await change({changeReason:''})).status,400);assert.equal((await change({expectedBomRevisionId:'stale'})).status,409);const before=sql.prepare("SELECT * FROM production_orders WHERE id='O'").get();const r=await change();assert.equal(r.status,200,JSON.stringify(await r.json()));const after=sql.prepare("SELECT * FROM production_orders WHERE id='O'").get();assert.equal(after.bom_revision_id,'R2');assert.equal(after.target_count,before.target_count);assert.equal(after.work_date,before.work_date);assert.equal(sql.prepare("SELECT bom_revision_id FROM production_plans WHERE id='PLAN'").get().bom_revision_id,'R');const auditRow=sql.prepare("SELECT * FROM audit_events WHERE action='change-bom'").get();assert.equal(JSON.parse(auditRow.before_data).bomRevisionId,'R');assert.equal(JSON.parse(auditRow.after_data).bomRevisionId,'R2')});
test('any workflow history including cancelled blocks order BOM change',async()=>{orderSetup();sql.exec(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,bom_revision_id,work_date,result,created_by_user_id,created_by_name) VALUES('W','production','PLAN','PLAN','DT-TEST','محصول آزمایشی','R','1405/07/01','cancelled','test','test')`);assert.equal((await change()).status,409);assert.equal(sql.prepare("SELECT bom_revision_id FROM production_orders WHERE id='O'").get().bom_revision_id,'R')});

test('used revision remains frozen after allocation removal',async()=>{setup();sql.exec("DELETE FROM production_plans WHERE id='PLAN'");assert.equal((await post({action:'delete-line',lineId:'L'})).status,409)});
function insertHistory(table,values){const columns=sql.prepare('PRAGMA table_info('+table+')').all();const all={};for(const c of columns)if(c.notnull&&c.dflt_value===null)all[c.name]=/INT|REAL/.test(c.type)?1:'fixture';Object.assign(all,values);sql.prepare('INSERT INTO '+table+'('+Object.keys(all).join(',')+') VALUES ('+Object.keys(all).map(()=>'?').join(',')+')').run(...Object.values(all));}
for(const [table,values] of [['module_records',{id:'M',work_order:'DT-TEST'}],['cleanroom_material_requests',{id:'C',production_order_id:'O',bom_revision_id:'R'}],['assembly_consumptions',{id:'A',production_order_id:'O'}],['stock_reservations',{id:'S',source_id:'O'}],['inventory_movements',{id:'I',reference_no:'DT-TEST'}]])test(table+' history blocks rebase including inactive records',async()=>{orderSetup();insertHistory(table,values);assert.equal((await change()).status,409);assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action='change-bom'").get().n,0)});
test('inactive or ambiguous new revision cannot rebase order',async()=>{orderSetup();sql.exec("UPDATE products SET is_active=0 WHERE id='P'");assert.equal((await change()).status,409);sql.exec("UPDATE products SET is_active=1 WHERE id='P';UPDATE bom_revisions SET status='active' WHERE id='R'");assert.equal((await change()).status,409)});

test('GET order canChangeBom fails closed on history, wrong owner and missing edit permission',async()=>{orderSetup();const get=async()=>{const response=await orderApi.GET(new Request('http://test.invalid/api/production-orders'));assert.equal(response.status,200);return(await response.json()).orders.find(o=>o.id==='O')};assert.equal((await get()).canChangeBom,true);editPermission=false;assert.equal((await get()).canChangeBom,false);editPermission=true;user.id='other';assert.equal((await get()).canChangeBom,false);user.id='usr-milad-zamani';insertHistory('stock_reservations',{id:'S',source_id:'O'});assert.equal((await get()).canChangeBom,false)});

test('unused draft BOM is editable without becoming selectable and metadata edits preserve source',async()=>{setup(false);sql.exec("UPDATE bom_revisions SET status='draft' WHERE id='R'");const r=await post({action:'update-revision-label',revisionId:'R',bomName:'پیش‌نویس مرجع',notes:'نیازمند تکمیل نگاشت',expectedMetadataRevision:0});assert.equal(r.status,201,JSON.stringify(await r.json()));const edit=await post({action:'update-line',lineId:'L',quantity:'3',unit:'عدد',itemName:'قطعه مرجع',itemCode:''});assert.equal(edit.status,201,JSON.stringify(await edit.json()));assert.equal(sql.prepare("SELECT status FROM bom_revisions WHERE id='R'").get().status,'draft');});

test('deleting unused alternative does not replace active default or archive other alternatives',async()=>{setup(false);sql.exec("INSERT INTO bom_revisions(id,product_id,revision_no,status,bom_name,created_by_user_id,created_by_name) VALUES('ALT','P',2,'available','الف','test','test'),('ALT2','P',3,'available','ب','test','test')");const r=await post({action:'delete-revision',revisionId:'ALT'});assert.equal(r.status,201);assert.equal(sql.prepare("SELECT status FROM bom_revisions WHERE id='R'").get().status,'active');assert.equal(sql.prepare("SELECT status FROM bom_revisions WHERE id='ALT2'").get().status,'available');});

test('draft BOM cannot be promoted through clone to active or available',async()=>{for(const asAlternative of[false,true]){setup(false);sql.exec("INSERT INTO bom_revisions(id,product_id,revision_no,status,bom_name,created_by_user_id,created_by_name) VALUES('DRAFT','P',2,'draft','ناقص','test','test')");const r=await post({action:'create-revision',productId:'P',sourceRevisionId:'DRAFT',asAlternative});assert.equal(r.status,409);assert.equal(sql.prepare("SELECT status FROM bom_revisions WHERE id='R'").get().status,'active');assert.equal(sql.prepare("SELECT count(*) n FROM bom_revisions WHERE product_id='P'").get().n,2);}});

test('owner edits a used BOM in a single reusable offline draft with complete row controls',async()=>{
  setup();
  const create={action:'create-revision',productId:'P',sourceRevisionId:'R',plannedAmendment:true,bomName:'اصلاح',changeReason:'اصلاح دستور تولید'};
  const start=await post(create);assert.equal(start.status,201);
  const catalog=await start.json(),id=catalog.createdRevisionId;
  const draft=catalog.revisions.find(row=>row.id===id),old=catalog.revisions.find(row=>row.id==='R');
  assert.equal(draft.status,'draft');assert.equal(draft.amendmentVersion,0);
  assert.equal(old.status,'active');assert.equal(old.isUsed,true);
  assert.equal((await (await post(create)).json()).createdRevisionId,id);
  const line=catalog.lines.find(row=>row.bomRevisionId===id);
  const change={action:'update-line',lineId:line.id,itemName:'جزء اصلاحی',itemCode:'LOCAL-1',section:'تولید',quantity:'3',unit:'گرم',notes:'توضیح'};
  user.id='other';
  assert.equal((await post(change)).status,403);assert.equal((await post(create)).status,403);
  user.id='usr-milad-zamani';
  const changed=await post(change);assert.equal(changed.status,201);
  assert.equal((await changed.json()).revisions.find(row=>row.id===id).amendmentVersion,1);
  const add=await post({action:'add-line',bomRevisionId:id,itemName:'ردیف اضافه',itemCode:'TEST-X',quantity:'2',unit:'عدد'});
  assert.equal(add.status,201);
  const added=(await add.json()).lines.find(r=>r.itemCode==='TEST-X');
  assert.equal((await post({action:'delete-line',lineId:added.id})).status,201);
  assert.equal((await post({action:'publish-planned-bom-edit',revisionId:id,expectedVersion:0})).status,409);
  assert.deepEqual({...sql.prepare("SELECT item_name,quantity FROM bom_lines WHERE id='L'").get()},{item_name:'قطعه',quantity:'1'});
  assert.equal(sql.prepare("SELECT bom_revision_id FROM production_plans WHERE id='PLAN'").get().bom_revision_id,'R');
});

test('publish applies only the reviewed draft to remaining plan work and records one atomic audit',async()=>{
  setup();
  const start=await post({action:'create-revision',productId:'P',sourceRevisionId:'R',plannedAmendment:true,bomName:'اصلاح',changeReason:'ردیف تأییدشده'});
  const {createdRevisionId:id}=await start.json();
  const publish=()=>post({action:'publish-planned-bom-edit',revisionId:id,expectedVersion:0});
  user.id='other';assert.equal((await publish()).status,403);
  user.id='usr-milad-zamani';
  sql.exec("CREATE TRIGGER test_reject_audit BEFORE INSERT ON audit_events WHEN NEW.action='publish-planned-bom-edit' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END");
  assert.equal((await publish()).status,500);
  assert.equal(sql.prepare("SELECT bom_revision_id FROM production_plans WHERE id='PLAN'").get().bom_revision_id,'R');
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM bom_plan_cutovers").get().n,0);
  sql.exec('DROP TRIGGER test_reject_audit');
  const response=await publish();assert.equal(response.status,201,JSON.stringify(await response.json()));
  assert.equal(sql.prepare("SELECT status FROM bom_revisions WHERE id='R'").get().status,'archived');
  assert.equal(sql.prepare("SELECT status FROM bom_revisions WHERE id=?").get(id).status,'active');
  assert.equal(sql.prepare("SELECT bom_revision_id FROM production_plans WHERE id='PLAN'").get().bom_revision_id,id);
  assert.deepEqual({...sql.prepare("SELECT source_revision_id,target_revision_id,remaining_count,actor_id FROM bom_plan_cutovers WHERE scope='plan' AND entity_id='PLAN'").get()},
    {source_revision_id:'R',target_revision_id:id,remaining_count:10,actor_id:user.id});
  assert.equal((await publish()).status,201);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='publish-planned-bom-edit'").get().n,1);
});

test('late draft edits abort publication even when the initial read and quantity check succeeded',async()=>{
  setup();
  const {createdRevisionId:id}=await (await post({action:'create-revision',productId:'P',sourceRevisionId:'R',plannedAmendment:true,bomName:'اصلاح',changeReason:'تغییر'})).json();
  beforeBatch=()=>sql.prepare("UPDATE bom_lines SET quantity='9' WHERE bom_revision_id=?").run(id);
  assert.equal((await post({action:'publish-planned-bom-edit',revisionId:id,expectedVersion:0})).status,409);
  assert.equal(sql.prepare("SELECT version.status FROM bom_revisions version WHERE id=?").get(id).status,'draft');
  assert.equal(sql.prepare("SELECT bom_revision_id FROM production_plans WHERE id='PLAN'").get().bom_revision_id,'R');
});
for(const hasActive of [false,true])test(`an archived BOM requires owner review before publication with active BOM=${hasActive}`,async()=>{
 setup(false);
 sql.exec("UPDATE bom_revisions SET status='archived' WHERE id='R'; INSERT INTO bom_pdf_retired_revisions VALUES('R','fixture-retirement','active')");
 if(hasActive)sql.exec("INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('CURRENT','P',2,'active')");
 const original=sql.prepare("SELECT * FROM bom_revisions WHERE id='R'").get();
 const originalLine=sql.prepare("SELECT * FROM bom_lines WHERE id='L'").get();
 const create={action:'create-revision',productId:'P',sourceRevisionId:'R',plannedAmendment:true,bomName:'بازبینی',changeReason:'بررسی منبع قدیمی'};
 user.id='other';
 assert.equal((await post(create)).status,403);
 user.id='usr-milad-zamani';
 assert.equal((await post({...create,plannedAmendment:false})).status,409);
 assert.equal((await post({...create,changeReason:''})).status,400);
 const response=await post(create);assert.equal(response.status,201);
 const result=await response.json(),id=result.createdRevisionId;
 assert.equal(result.revisions.find(r=>r.id===id).status,'draft');
 assert.equal((await (await post(create)).json()).createdRevisionId,id);
 const countActive=()=>sql.prepare("SELECT count(*) AS n FROM bom_revisions WHERE product_id='P' AND status='active'").get().n;
 assert.equal(countActive(),Number(hasActive));
 const publish={action:'publish-planned-bom-edit',revisionId:id,expectedVersion:0,archiveStatus:hasActive?'available':'active'};
 assert.equal((await post({...publish,archiveStatus:undefined})).status,409);
 assert.equal((await post(publish)).status,422,'unmapped archived items must be reviewed');
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-ARCH','ARCH-1','قلم آزمون','عدد')");
 const copyLine=result.lines.find(l=>l.bomRevisionId===id);
 const edit=await post({action:'update-line',lineId:copyLine.id,section:'قطعه',itemName:'قلم آزمون',catalogItemId:'CAT-ARCH',quantity:'2',unit:'عدد',explicitConsumptionUnit:true});
 assert.equal(edit.status,201,JSON.stringify(await edit.clone().json()));
 const version=(await edit.json()).revisions.find(r=>r.id===id).amendmentVersion;
 assert.equal((await post({...publish,expectedVersion:version})).status,201);
 assert.equal(countActive(),1);
 assert.equal(sql.prepare('SELECT status FROM bom_revisions WHERE id=?').get(id).status,publish.archiveStatus);
 assert.deepEqual(sql.prepare("SELECT * FROM bom_revisions WHERE id='R'").get(),original);
 assert.deepEqual(sql.prepare("SELECT * FROM bom_lines WHERE id='L'").get(),originalLine);
 assert.throws(()=>sql.exec("UPDATE bom_revisions SET status='active' WHERE id='R'"),/BOM_REVISION_RETIRED/);
});

test('inactive product permits a private editable owner draft with no publication',async()=>{
 setup(false);
 sql.exec("UPDATE products SET is_active=0 WHERE id='P'");
 const body={action:'create-revision',productId:'P',sourceRevisionId:'R',plannedAmendment:true,changeReason:'بازبینی'};
 assert.equal((await post({...body,plannedAmendment:false})).status,409);
 user.id='other';assert.equal((await post(body)).status,409);user.id='usr-milad-zamani';
 const response=await post(body);assert.equal(response.status,201);
 const result=await response.json(),id=result.createdRevisionId;
 assert.equal(result.revisions.find(r=>r.id===id).canEdit,true);
 const update=await post({action:'update-revision',revisionId:id,bomName:'اصلاح پیش‌نویس'});
 assert.equal(update.status,201);
 const expectedVersion=sql.prepare('SELECT content_version FROM bom_revision_amendments WHERE revision_id=?').get(id).content_version;
 assert.equal((await post({action:'publish-planned-bom-edit',revisionId:id,expectedVersion})).status,409);
 assert.equal(sql.prepare('SELECT is_active FROM products WHERE id=?').get('P').is_active,0);
 assert.equal(sql.prepare('SELECT status FROM bom_revisions WHERE id=?').get(id).status,'draft');
});

test('archive copies retire exact authenticity rows and retain ordinary labels and historical source',async()=>{
 setup(false);
 sql.exec(`UPDATE bom_revisions SET status='archived' WHERE id='R';
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CLIP','EC001','کلیپس مدیوم','عدد'),('LABEL','EL022','لیبل محصول کلیپس','رول');
  UPDATE bom_lines SET item_name='کلیپس مدیوم',item_code='EC001',catalog_item_id='CLIP',quantity='6' WHERE id='L';
  INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES
   ('LABEL-LINE','R','بسته‌بندی','لیبل محصول کلیپس','EL022','LABEL','1','رول'),
   ('AUTH-LINE','R','بسته‌بندی','ليبل اصالت کالا','/','','1 عدد','');`);
 const original=sql.prepare("SELECT * FROM bom_lines WHERE bom_revision_id='R' ORDER BY id").all();
 const create={action:'create-revision',productId:'P',sourceRevisionId:'R',plannedAmendment:true,changeReason:'تأیید حذف مصرف اصالت'};
 const response=await post(create);assert.equal(response.status,201,await response.clone().text());
 const result=await response.json(),id=result.createdRevisionId;
 assert.equal((await (await post(create)).json()).createdRevisionId,id);
 assert.deepEqual(result.lines.filter(line=>line.bomRevisionId===id).map(line=>[line.itemCode,line.quantity]).sort(),[['EC001','6'],['EL022','1']]);
 const auditRow=sql.prepare("SELECT after_data FROM audit_events WHERE entity_id=? AND action='create-revision'").get(id);
 assert.deepEqual(JSON.parse(auditRow.after_data).excludedAuthenticityLines,['AUTH-LINE']);
 const add={action:'add-line',bomRevisionId:id,section:'بسته‌بندی',itemName:'برچسب اصالت',quantity:'1',unit:'عدد'};
 assert.equal((await post(add)).status,422);
 const copiedLabel=result.lines.find(line=>line.bomRevisionId===id&&line.itemCode==='EL022');
 assert.equal((await post({...add,action:'update-line',lineId:copiedLabel.id})).status,422);
 assert.equal((await post({action:'publish-planned-bom-edit',revisionId:id,expectedVersion:0,archiveStatus:'active'})).status,201);
 assert.deepEqual(sql.prepare("SELECT * FROM bom_lines WHERE bom_revision_id='R' ORDER BY id").all(),original);
 assert.equal(sql.prepare("SELECT status FROM bom_revisions WHERE id='R'").get().status,'archived');
 assert.equal(isAuthenticityBomLine({itemName:'برچسب اصالت',catalogCode:'EL022'}),false);
 assert.equal(isAuthenticityBomLine({itemName:'نام ثبت شده انبار',catalogItemId:'CAT-AO-EL006'}),true);
 assert.equal(isAuthenticityBomLine({itemName:'نصب برچسب اصالت/ برچسب جعبه'}),false);
});

for (const archived of [true,false]) test(`owner can repair uncertain EL009 in an isolated amendment, archived=${archived}`,async()=>{
 labelSetup({used:!archived,notes:{quantityBasis:'pieceCount',sourceQuantity:'1',sourceUnit:'عدد'},id:'UNCERTAIN'});
 if(archived)sql.prepare("UPDATE bom_revisions SET status='archived' WHERE id=?").run(labelRevision);
 const source=sql.prepare("SELECT * FROM bom_lines WHERE id='UNCERTAIN'").get();
 const create={action:'create-revision',productId:'P',sourceRevisionId:labelRevision,plannedAmendment:true,bomName:'بازبینی',changeReason:'بازبینی مستند لیبل'};
 const response=await post(create);assert.equal(response.status,201,await response.clone().text());
 const data=await response.json(),id=data.createdRevisionId,line=data.lines.find(r=>r.bomRevisionId===id);
 assert.equal(line.quantity,'');assert.match(line.notes,/UNCERTAIN/);
 assert.equal(data.revisions.find(r=>r.id===id).status,'draft');
 const publish={action:'publish-planned-bom-edit',revisionId:id,expectedVersion:0,...(archived?{archiveStatus:'active'}:{})};
 assert.equal((await post(publish)).status,422);
 const correction=await post({action:'update-line',lineId:line.id,section:'بسته‌بندی',itemName:'لیبل 8*10',itemCode:'EL009',catalogItemId:'C',quantity:'1',unit:'عدد',explicitConsumptionUnit:true,notes:'مقدار تأیید شده'});
 assert.equal(correction.status,201,await correction.clone().text());
 const version=(await correction.json()).revisions.find(r=>r.id===id).amendmentVersion;
 const issued=await post({...publish,expectedVersion:version});
 assert.equal(issued.status,201,await issued.clone().text());
 assert.deepEqual(sql.prepare("SELECT * FROM bom_lines WHERE id='UNCERTAIN'").get(),source);
});
