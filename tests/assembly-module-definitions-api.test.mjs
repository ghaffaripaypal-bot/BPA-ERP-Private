import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';

// Real route, session authentication, permission resolution and store; only the
// runtime database binding is replaced with an isolated, in-memory SQLite DB.
const root=new URL('../',import.meta.url),cache=new Map();
let sql;
const db={prepare(query){let args=[];return{bind(...values){args=values;return this},async first(){return sql.prepare(query).get(...args)||null},async all(){return{results:sql.prepare(query).all(...args)}},async run(){return sql.prepare(query).run(...args)}}},async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const results=[];for(const statement of statements)results.push(await statement.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}};
function load(file){
 if(file.href===new URL('db/runtime-schema.ts',root).href||file.href===new URL('db/index.ts',root).href)return{getRuntimeD1:()=>db,getD1:()=>db};
 if(!file.href.startsWith(root.href))throw Error('API test import outside repository');
 if(file.pathname.endsWith('.json'))return JSON.parse(readFileSync(file,'utf8'));
 if(cache.has(file.href))return cache.get(file.href).exports;
 const loaded={exports:{}};cache.set(file.href,loaded);
 const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},fileName:file.pathname+'.ts'}).outputText;
 new Function('require','module','exports',code)((name)=>{if(!name.startsWith('.'))throw Error('Unbound API dependency '+name);const target=new URL(name==='.'?'./index':name,file);if(!/\.(ts|mjs|json)$/.test(target.pathname))target.pathname+='.ts';return load(target)},loaded,loaded.exports);
 return loaded.exports;
}
const api=load(new URL('app/api/module-definitions/route.ts',root));
function fixture(schema=true){
 sql?.close();sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE inventory_catalog(id TEXT PRIMARY KEY,code TEXT,name TEXT,base_unit TEXT,is_active INTEGER);
 INSERT INTO inventory_catalog VALUES('test-part','TEST-PART','قطعه مستقیم تست','عدد',1),('inactive-part','TEST-OLD','قطعه قدیمی','عدد',0),('weight-part','TEST-WEIGHT','ماده وزنی','گرم',1);
 CREATE TABLE factory_users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,email TEXT DEFAULT '',mobile TEXT DEFAULT '',avatar_key TEXT DEFAULT '',is_active INTEGER DEFAULT 1);
 CREATE TABLE app_sessions(id TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT,revoked_at TEXT DEFAULT '');
 CREATE TABLE role_permissions(id TEXT,role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
 CREATE TABLE user_permission_overrides(user_id TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
 CREATE TABLE audit_events(id TEXT,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);`);
 for(const [id,edit,record]of[['manager',1,1],['creator',0,1],['editor',1,0],['reader',0,0]]){
  sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(id,id,'آزمایش محلی',id);
  sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))").run('session-'+id,id);
  sql.prepare("INSERT INTO role_permissions VALUES(?,?,'master-definitions',1,?,?,0)").run(id,id,record,edit);
 }
 if(schema)sql.exec(readFileSync(new URL('drizzle/0123_assembly_module_definitions.sql',root),'utf8'));
}
test.after(()=>sql?.close());
const request=(actor,body)=>new Request('http://local/api/module-definitions',{method:body===undefined?'GET':'POST',headers:{...(actor?{cookie:'bpa_session=session-'+actor}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
const get=actor=>api.GET(request(actor));
const post=(actor,body)=>api.POST(request(actor,body));
const read=async(actor='manager')=>{const response=await get(actor);assert.equal(response.status,200,await response.clone().text());return response.json()};
const payload=data=>({baseRevisionId:data.revisionId,modules:structuredClone(data.modules),reason:'اصلاح تعریف در آزمون محلی'});
const snapshot=()=>JSON.stringify({schema:sql.prepare("SELECT type,name,sql FROM sqlite_master ORDER BY type,name").all(),changes:sql.prepare('SELECT total_changes() n').get().n});
const added=()=>({id:'clips:مرحله تست API',family:'clips',name:'مرحله تست API',code:'TEST-MODULE',kind:'module',inputs:[{name:'قطعه مستقیم تست',catalogItemId:'test-part',quantity:1,unit:'عدد',source:'manual'}],references:[],source:'manual'});
test('new module requires an owner code without writes; old uncoded modules still save unchanged',async()=>{
 fixture();const data=await read();
 for(const code of [undefined,'','   ']){const body=payload(data);body.modules.push({...added(),code});const before=snapshot(),response=await post('manager',body);assert.equal(response.status,422,await response.clone().text());assert.equal(snapshot(),before);}
 const body=payload(data);body.modules[0].displayName='نام قدیمی ویرایش شده';body.modules.push(added());const response=await post('manager',body);assert.equal(response.status,200,await response.clone().text());const saved=await response.json();assert.equal(saved.modules[0].code,undefined);assert.deepEqual(saved.modules.slice(1,-1),data.modules.slice(1));assert.equal(saved.modules.at(-1).code,'TEST-MODULE');
 const removal=payload(saved);delete removal.modules.at(-1).code;const before=snapshot();assert.equal((await post('manager',removal)).status,422);assert.equal(snapshot(),before);
});

test('real session auth returns401 without writes for anonymous, expired, revoked or inactive actors',async()=>{fixture();for(const actor of[null,'missing']){const before=snapshot();assert.equal((await get(actor)).status,401);assert.equal((await post(actor,{})).status,401);assert.equal(snapshot(),before);}for(const update of["UPDATE app_sessions SET expires_at='2000-01-01' WHERE user_id='reader'","UPDATE app_sessions SET expires_at='2999-01-01',revoked_at='2020-01-01' WHERE user_id='reader'","UPDATE app_sessions SET revoked_at='' WHERE user_id='reader'; UPDATE factory_users SET is_active=0 WHERE id='reader'"]){sql.exec(update);const before=snapshot();assert.equal((await get('reader')).status,401);assert.equal(snapshot(),before);}});
test('GET reads bundled definitions and actual permissions without DDL, data writes or module schema',async()=>{fixture(false);const before=snapshot();const data=await read('creator');assert.equal(data.schemaReady,false);assert.equal(data.modules.length,57);assert.deepEqual(data.catalog,[{id:'test-part',code:'TEST-PART',name:'قطعه مستقیم تست',unit:'عدد'}]);assert.deepEqual(data.permissions,{canManage:false,canCreate:true});assert.equal(snapshot(),before);assert.equal((await post('manager',payload(data))).status,503);assert.equal(snapshot(),before);});
test('reader cannot save; editor can edit with immutable audited revision and stale CAS409',async()=>{fixture();const data=await read('reader'),body=payload(data);body.modules[0].inputs[0].quantity=2;const before=snapshot();assert.equal((await post('reader',body)).status,403);assert.equal(snapshot(),before);const saved=await post('editor',body);assert.equal(saved.status,200,await saved.clone().text());const after=await saved.json();assert.notEqual(after.revisionId,data.revisionId);assert.equal(after.modules[0].inputs[0].quantity,2);assert.equal(sql.prepare('SELECT count(*) n FROM audit_events').get().n,1);const checkpoint=snapshot();assert.equal((await post('editor',body)).status,409);assert.equal(snapshot(),checkpoint);assert.throws(()=>sql.exec("UPDATE assembly_module_revisions SET reason='rewrite'"));});
test('422 invalid quantity, identity, physical outputs, zero-only and QC mutations leave no revision',async()=>{fixture();const data=await read();for(const change of[body=>body.reason='x',body=>body.modules[0].inputs[0].quantity=-1,body=>body.modules[0].inputs[0].quantity=0.5,body=>body.modules[0].inputs.forEach(row=>row.quantity=0),body=>body.modules[0].name='forged',body=>body.modules.find(row=>row.kind==='disassembly').outputs[0].quantity=99,body=>body.modules.find(row=>row.kind==='qc').inputs.push({name:'forged',quantity:1,unit:'عدد',source:'manual'})]){const body=payload(data);change(body);const before=snapshot();const response=await post('manager',body);assert.equal(response.status,422,await response.clone().text());assert.equal(snapshot(),before);}});
test('create-only may append new module while every existing definition remains identical',async()=>{fixture();const data=await read('creator'),body=payload(data);body.modules.push(added());const response=await post('creator',body);assert.equal(response.status,200,await response.clone().text());const saved=await response.json();assert.deepEqual(saved.modules.slice(0,-1),data.modules);assert.deepEqual(saved.modules.at(-1),added());});
test('create-only mixed edit is403; edit-only create is403; both permissions allow a mixed save',async()=>{fixture();const data=await read(),body=payload(data);body.modules[0].displayName='نام نمایشی ویرایش';body.modules.push(added());for(const actor of['creator','editor']){const before=snapshot();assert.equal((await post(actor,body)).status,403);assert.equal(snapshot(),before);}const response=await post('manager',body);assert.equal(response.status,200,await response.clone().text());});
test('authenticated raw payload cannot forge component selection or duplicate module code',async()=>{
 fixture();const data=await read();
 for(const change of [
  body=>body.modules.push({...added(),inputs:[{name:'قطعه ساختگی',quantity:1,unit:'عدد',source:'manual'}]}),
  body=>body.modules[0].inputs=[{name:'قطعه مستقیم تست',catalogItemId:'unknown',quantity:1,unit:'عدد',source:'manual'}],
  body=>body.modules[0].inputs=[{name:'قطعه قدیمی',catalogItemId:'inactive-part',quantity:1,unit:'عدد',source:'manual'}],
  body=>{const foreign=body.modules.find(m=>m.family!==body.modules[0].family&&m.kind==='module');body.modules[0].inputs=[{name:foreign.name,moduleId:foreign.id,quantity:1,unit:'عدد',source:'manual'}]},
  body=>{body.modules[0].code='OWNER-1';body.modules[1].code='owner-1'},
 ]){const body=payload(data);change(body);const before=snapshot(),response=await post('manager',body);assert.equal(response.status,422,await response.clone().text());assert.equal(snapshot(),before);}
});

test('product tree reads the installed 10D assembly chain and active BOM without changing production data',async()=>{
 fixture();
 const apiFile=new URL('app/api/product-definition-tree/route.ts',root),treeApi=load(apiFile);
 sql.exec(`CREATE TABLE products(id TEXT PRIMARY KEY,code TEXT,name TEXT,family TEXT,variant TEXT,is_active INTEGER);
 INSERT INTO products VALUES('ten','BPD-10','تروکار دوقلو ۱۰','تروکار','دوقلو',1),('old','OLD','محصول بایگانی','تروکار','',0);
 CREATE TABLE bom_revisions(id TEXT PRIMARY KEY, product_id TEXT,bom_name TEXT,revision_no INTEGER,status TEXT);
 CREATE TABLE bom_lines(id TEXT PRIMARY KEY,bom_revision_id TEXT,section TEXT,item_name TEXT,item_code TEXT,catalog_item_id TEXT,quantity TEXT,unit TEXT);
 INSERT INTO bom_revisions VALUES('B1','ten','فرمول فعلی',7,'active'),('B0','ten','قبلی',6,'archived');
 INSERT INTO bom_lines VALUES('line','B1','بسته‌بندی','قطعه اصلی آزمون','TEST-PART','test-part','۲','عدد');
 INSERT INTO inventory_catalog VALUES('tyvek','ET057','تایوک چاپدار تروکار سایز 10','عدد',1);
 INSERT INTO bom_lines VALUES('tyvek-line','B1','بسته‌بندی','تایوک چاپدار','ET057','tyvek','1','عدد');
 INSERT INTO role_permissions VALUES('bom-manager','manager','bom',1,1,1,0);
 CREATE TABLE warehouses(id TEXT,code TEXT,is_active INTEGER);
 INSERT INTO warehouses VALUES('assembly','WH-ASSEMBLY',1);
 CREATE TABLE assembly_flow_versions(id TEXT PRIMARY KEY,manifest_hash TEXT,cutoff TEXT);
 INSERT INTO assembly_flow_versions VALUES('installed','fixture','');
 CREATE TABLE assembly_flow_entities(version_id TEXT,entity_key TEXT,kind TEXT,family TEXT,name TEXT,catalog_id TEXT,catalog_code TEXT,unit TEXT,stock_status TEXT);
 CREATE TABLE assembly_flow_inputs(version_id TEXT,parent_key TEXT,component_key TEXT,quantity REAL,source_row INTEGER);`);
 const prefix='trocar:', pack=prefix+'بسته بندی 10 دوقلو - ولو یک تکه',joined=prefix+'کانولا شیرخورده سایز 10',
  pre=prefix+'پیش تولید کانولا سایز 10',cap=prefix+'پیش تولید در کانولا',tyvek=prefix+'تایوک 10';
 for (const [id,kind] of [[pack,'ready'],[pre,'module'],[joined,'module'],[cap,'module'],[prefix+'مغزی شیر','raw'],[prefix+'شیر','raw'],[prefix+'کانولا سایز ۱۰','raw'],[prefix+'فنر در','raw']]) sql.prepare('INSERT INTO assembly_flow_entities VALUES(?,?,?,?,?,?,?,?,?)').run('installed',id,kind,'trocar',id.slice(prefix.length),kind==='raw'?'test-part':'',kind==='raw'?'TEST-PART':'','عدد','linked');
 sql.prepare('INSERT INTO assembly_flow_entities VALUES(?,?,?,?,?,?,?,?,?)').run('installed',tyvek,'raw','trocar','تایوک 10','','','','unit_or_code_missing');
 for(const [parent,child,qty,row=1] of [[pack,pre,2],[pack,cap,2],[pack,tyvek,0.04,175],[cap,prefix+'فنر در',4],[pre,joined,1],[pre,prefix+'مغزی شیر',1],[joined,prefix+'شیر',1],[joined,prefix+'کانولا سایز ۱۰',1]])sql.prepare('INSERT INTO assembly_flow_inputs VALUES(?,?,?,?,?)').run('installed',parent,child,qty,row);
 const getTree=async(actor,query='')=>treeApi.GET(new Request('http://local/api/product-definition-tree'+query,{headers:{cookie:'bpa_session=session-'+actor}}));
 const before=snapshot();
 assert.equal((await getTree('missing')).status,401);
 sql.prepare("UPDATE role_permissions SET can_view=0 WHERE role_title='creator' AND view_id='master-definitions'").run();
 assert.equal((await getTree('creator')).status,403);
 const afterPermission=snapshot(), list=await (await getTree('manager')).json();
 assert.deepEqual(list.products.map(p=>p.id),['ten']);
 const response=await getTree('manager','?productId=ten');assert.equal(response.status,200,await response.clone().text());
 const tree=await response.json();
 assert.deepEqual(tree.operational.roots,[pack]);
 assert.equal(tree.operational.revisionId,'installed');
 const packing=tree.operational.stages.find(row=>row.id===pack);
 assert.deepEqual(packing.inputs.filter(r=>r.childId).map(({childId,quantity,unit})=>[childId,quantity,unit]),[[cap,2,'عدد'],[pre,2,'عدد']]);
 assert.deepEqual(packing.inputs.find(row=>row.id===tyvek),{id:tyvek,childId:null,name:'تایوک 10',code:'ET057',quantity:1,unit:'عدد',deferred:false,review:false});
 assert.equal(tree.operational.stages.find(row=>row.id===cap).inputs[0].quantity,4);
 assert.ok(tree.operational.stages.find(row=>row.id===pre).inputs.some(row=>row.childId===joined));
 assert.deepEqual(tree.operational.stages.find(row=>row.id===joined).inputs.map(row=>row.quantity),[1,1]);
 assert.ok(tree.editableModuleIds.includes(joined));
 assert.equal(tree.bom.revision.id,'B1');assert.equal(tree.bom.lines.find(row=>row.id==='line').quantity,'۲');
 assert.equal((await(await getTree('reader','?productId=ten')).json()).bom.state,'restricted');
 assert.equal((await getTree('manager','?productId=old')).status,404);
 assert.notEqual(before,afterPermission);assert.equal(snapshot(),afterPermission);
});
