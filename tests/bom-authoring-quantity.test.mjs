import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
const root=new URL('../',import.meta.url),url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let sql,user,audit,editPermission=true,beforeWrite;
const adapter={prepare(q){let args=[];return{bind(...v){args=v;return this},async first(){return sql.prepare(q).get(...args)||null},async all(){return{results:sql.prepare(q).all(...args)}},async run(){if(beforeWrite && /^(INSERT INTO bom_lines|UPDATE bom_lines SET)/.test(q)){const hook=beforeWrite;beforeWrite=null;hook();}return{meta:{changes:sql.prepare(q).run(...args).changes}}}}},async batch(ss){sql.exec('BEGIN');try{const result=[];for(const s of ss)result.push(await s.run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
globalThis.__bomLock={adapter,get user(){return user},get editPermission(){return editPermission},audit:async(u,event)=>audit.push(event)};
let source=readFileSync(new URL('app/api/catalog/route.ts',root),'utf8');
for(const [path,code] of [['../../../db','export const getD1=()=>globalThis.__bomLock.adapter'],['../../../db/runtime-schema','export const getRuntimeD1=()=>globalThis.__bomLock.adapter'],['../../../db/auth','export const requireSessionUser=async()=>globalThis.__bomLock.user;export const requireRolePermission=async()=>{};export const isProductionPlanner=()=>true;export const hasRolePermission=async()=>globalThis.__bomLock.editPermission'],['../../../db/audit','export const writeAudit=(...a)=>globalThis.__bomLock.audit(...a)']])source=source.replaceAll(JSON.stringify(path),JSON.stringify(url(code)));
source=source.replace(/["'](\.\.\/\.\.\/lib\/[^"'\n]+\.mjs)["']/g,(_,p)=>JSON.stringify(new URL(p,new URL('app/api/catalog/route.ts',root)).href));
const api=await import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
function setup(used=true){sql?.close();sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));if(!sql.prepare('PRAGMA table_info(bom_revisions)').all().some(c=>c.name==='bom_name'))sql.exec(`ALTER TABLE bom_revisions ADD COLUMN bom_name TEXT NOT NULL DEFAULT ''`);if(!sql.prepare('PRAGMA table_info(bom_lines)').all().some(c=>c.name==='catalog_item_id'))sql.exec(`ALTER TABLE bom_lines ADD COLUMN catalog_item_id TEXT NOT NULL DEFAULT ''`);user={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر'};audit=[];editPermission=true;sql.exec(`INSERT INTO products(id,code,name) VALUES('P','TEST','محصول آزمایشی');INSERT INTO bom_revisions(id,product_id,revision_no,bom_name) VALUES('R','P',1,'BOM 1');INSERT INTO bom_lines(id,bom_revision_id,item_name,quantity,unit) VALUES('L','R','قطعه','1','عدد');`);if(used)sql.exec(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,bom_revision_id,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/07','محصول آزمایشی','R',10,'1405/07/01','1405/07/30','test','test')`);}
const post=body=>api.POST(new Request('http://test.invalid/api/catalog',{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'}}));

test('a completed owner PDF replacement prevents the catalog POST from resurrecting old seeded recipes',async()=>{
 setup(false);const before=sql.prepare('SELECT id FROM bom_revisions ORDER BY id').all();
 assert.equal((await post({action:'update-revision-label',revisionId:'R',bomName:'نام تازه',notes:'شرح',expectedMetadataRevision:0})).status,201);
 assert.deepEqual(sql.prepare('SELECT id FROM bom_revisions ORDER BY id').all(),before);
});
test('deleting an unused active definition never promotes an archived definition',async()=>{
 setup(false);sql.exec("INSERT INTO bom_revisions(id,product_id,revision_no,status,bom_name) VALUES('ARCH','P',2,'archived','بایگانی')");
 assert.equal((await post({action:'delete-revision',revisionId:'R'})).status,201);
 assert.equal(sql.prepare("SELECT status FROM bom_revisions WHERE id='ARCH'").get().status,'archived');
 assert.equal(sql.prepare("SELECT bom_status FROM products WHERE id='P'").get().bom_status,'needs_source');
});
test('an archived source cannot be cloned back into new selectable choices',async()=>{
 setup(false);sql.exec("INSERT INTO bom_revisions(id,product_id,revision_no,status,bom_name) VALUES('ARCH','P',2,'archived','بایگانی')");
 const r=await post({action:'create-revision',productId:'P',sourceRevisionId:'ARCH',bomName:'بازگشت قدیمی'});
 assert.equal(r.status,409);assert.equal(sql.prepare("SELECT COUNT(*) n FROM bom_revisions WHERE product_id='P'").get().n,2);
});

const snapshot=()=>({lines:sql.prepare('SELECT * FROM bom_lines ORDER BY id').all(),revisions:sql.prepare('SELECT * FROM bom_revisions ORDER BY id').all(),audit:[...audit],events:sql.prepare('SELECT * FROM audit_events ORDER BY id').all()});
test('linked BOM edits preserve the selected SI unit and canonical catalog identity',async()=>{
 setup(false);await post({action:'fixture-initialize'});sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','LOCAL-MASS','ماده آزمون','کیلوگرم')");
 const response=await post({action:'update-line',lineId:'L',itemName:'نام دستکاری‌شده',itemCode:'WRONG',catalogItemId:'C',quantity:'2 گرم',unit:'گرم'});
 assert.equal(response.status,201,JSON.stringify(await response.json()));
 assert.deepEqual({...sql.prepare("SELECT item_name,item_code,catalog_item_id,quantity,unit FROM bom_lines WHERE id='L'").get()},{item_name:'ماده آزمون',item_code:'LOCAL-MASS',catalog_item_id:'C',quantity:'2 گرم',unit:'گرم'});
 assert.equal(sql.prepare("SELECT base_unit FROM inventory_catalog WHERE id='C'").get().base_unit,'کیلوگرم');
});
test('linked BOM rejects an unapproved unit instead of silently replacing it',async()=>{
 setup(false);await post({action:'fixture-initialize'});sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','LOCAL-MASS','ماده آزمون','کیلوگرم')");const before=snapshot();
 const response=await post({action:'update-line',lineId:'L',itemName:'ماده آزمون',catalogItemId:'C',quantity:'2',unit:'بسته'});
 assert.equal(response.status,422);assert.deepEqual(snapshot(),before);
});
test('owner edits a linked unit in a used BOM alternative while preserving the frozen source and plan',async()=>{
 setup(false);await post({action:'fixture-initialize'});sql.exec("UPDATE products SET code='STP-60P',name='کارتریج استپلر 60P' WHERE id='P';INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','LOCAL-MASS','ماده آزمون','کیلوگرم');UPDATE bom_lines SET catalog_item_id='C',unit='کیلوگرم' WHERE id='L';INSERT INTO production_plans(id,plan_code,plan_month,product_name,bom_revision_id,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/07','کارتریج استپلر 60P','R',10,'1405/07/01','1405/07/30','test','test')");const original=sql.prepare("SELECT * FROM bom_lines WHERE id='L'").get();
 const response=await post({action:'create-revision',productId:'P',sourceRevisionId:'R',asAlternative:true,bomName:'اصلاح مستقل',changeReason:'اصلاح واحد از مرجع'});assert.equal(response.status,201);
 const result=await response.json(),clone=result.revisions.find(r=>r.id!=='R'&&r.productId==='P');assert.equal(clone.canEdit,true);assert.equal(clone.status,'available');
 const line=result.lines.find(l=>l.bomRevisionId===clone.id);assert.equal((await post({action:'update-line',lineId:line.id,catalogItemId:'C',itemName:line.itemName,quantity:'2 گرم',unit:'گرم'})).status,201);assert.equal(sql.prepare('SELECT unit FROM bom_lines WHERE id=?').get(line.id).unit,'گرم');
 assert.deepEqual(sql.prepare("SELECT * FROM bom_lines WHERE id='L'").get(),original);assert.equal(sql.prepare("SELECT status FROM bom_revisions WHERE id='R'").get().status,'active');assert.equal(sql.prepare("SELECT bom_revision_id FROM production_plans WHERE id='PLAN'").get().bom_revision_id,'R');
});
for(const action of ['add-line','update-line'])for(const quantity of [[1],['۱٫۵'],[],{},null,true])test(`${action} rejects non-scalar quantity ${JSON.stringify(quantity)} without writes`,async()=>{
 setup(false);await post({action:'fixture-initialize'});const before=snapshot();
 const response=await post({action,bomRevisionId:'R',lineId:'L',itemName:'قلم آزمون',quantity,unit:'عدد'}),body=await response.json();
 assert.equal(response.status,422);assert.equal(body.code,'INVALID_QTY');assert.equal(body.field,'quantity');assert.deepEqual(snapshot(),before);
});
for(const action of ['add-line','update-line'])for(const linked of [false,true])for(const quantity of ['0','۰','٠','0.00000','-1','text','','NaN','Infinity','9'.repeat(400),'0.'+'0'.repeat(400)+'1','1/'+'9'.repeat(400)])test(`${action} ${linked?'catalog':'manual'} rejects ${quantity.length>50?'overflow/underflow':JSON.stringify(quantity)} without writes`,async()=>{
 setup(false);await post({action:"fixture-initialize"});if(linked)sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','TEST-C','کالای آزمون','عدد')");
 const before=snapshot(),payload={action,bomRevisionId:'R',lineId:'L',itemName:'تغییر',catalogItemId:linked?'C':'',quantity,unit:'عدد'},original=structuredClone(payload);
 const response=await post(payload),body=await response.json();assert.equal(response.status,422);assert.equal(body.code,'INVALID_QTY');assert.equal(body.field,'quantity');assert.match(body.error,/مقدار/);assert.deepEqual(snapshot(),before);assert.deepEqual(payload,original);
});
for(const action of ['add-line','update-line'])for(const quantity of ['1/6','1/72','1/5000','1/10000','1.175','1.12345','۱٫۵','١٫٥','1.5 عدد','1000001'])test(`${action} preserves positive quantity ${quantity}`,async()=>{
 setup(false);await post({action:"fixture-initialize"});const response=await post({action,bomRevisionId:'R',lineId:'L',itemName:'تغییر',quantity,unit:'عدد'});assert.equal(response.status,201,JSON.stringify(await response.json()));assert.equal(sql.prepare("SELECT quantity FROM bom_lines WHERE item_name='تغییر'").get().quantity,quantity);assert.equal(audit.length,1);
});
// BASE-01: JSON numbers, localized zero fractions and numeric-looking text
// must follow the same no-write boundary as plain invalid quantity strings.
for(const action of ['add-line','update-line'])for(const linked of [false,true])test(`BASE-01 ${action} ${linked?'catalog':'manual'} rejects numeric and disguised invalid quantities`,async()=>{
 setup(false);await post({action:'fixture-initialize'});
 if(linked)sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','TEST-C','کالای آزمون','عدد')");
 const before=snapshot();
 for(const quantity of [0,-1,-0.25,'  ','۰٫۰۰','٠/٢','-۱','−۱','1/-2','-1/-2','12abc','1 عدد اضافی']){
  const response=await post({action,bomRevisionId:'R',lineId:'L',itemName:'تغییر',catalogItemId:linked?'C':'',quantity,unit:'عدد'});
  const body=await response.json();
  assert.equal(response.status,422,JSON.stringify(quantity));assert.equal(body.code,'INVALID_QTY');assert.equal(body.field,'quantity');assert.deepEqual(snapshot(),before);
 }
});

test('legacy invalid source remains unchanged and clone retains original quantity',async()=>{
 setup(false);await post({action:"fixture-initialize"});sql.exec("UPDATE bom_lines SET quantity='0 عدد' WHERE id='L'");const before=sql.prepare("SELECT * FROM bom_lines WHERE id='L'").get();
 const response=await post({action:'create-revision',productId:'P',sourceRevisionId:'R',changeReason:'مرجع معتبر'});assert.equal(response.status,201,JSON.stringify(await response.json()));assert.deepEqual(sql.prepare("SELECT * FROM bom_lines WHERE id='L'").get(),before);assert.equal(sql.prepare("SELECT l.quantity FROM bom_lines l JOIN bom_revisions r ON r.id=l.bom_revision_id WHERE r.product_id='P' AND l.id<>'L'").get().quantity,'0 عدد');
});

for(const action of ['add-line','update-line'])test(`${action} preserves version conflict and history race rejection`,async()=>{
 const payload={action,bomRevisionId:'R',lineId:'L',itemName:'تغییر',quantity:'1/6',unit:'عدد'};
 setup(true);await post({action:"fixture-initialize"});let before=snapshot();assert.equal((await post(payload)).status,409);assert.deepEqual(snapshot(),before);
 setup(false);await post({action:"fixture-initialize"});sql.exec("UPDATE bom_revisions SET status='archived' WHERE id='R'");before=snapshot();assert.equal((await post(payload)).status,409);assert.deepEqual(snapshot(),before);
 setup(false);await post({action:"fixture-initialize"});before=snapshot();beforeWrite=()=>sql.exec("INSERT INTO bom_revision_locks(bom_revision_id) VALUES('R')");assert.equal((await post(payload)).status,409);assert.deepEqual(snapshot(),before);
});
