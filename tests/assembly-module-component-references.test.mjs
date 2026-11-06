import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {validateAssemblyModuleDefinitions,directModuleRequirements} from '../app/lib/assembly-module-definitions.mjs';
import {readModuleDefinitions,saveModuleDefinitions} from '../app/lib/assembly-module-store.mjs';
const definition=(name,inputs,family='stapler')=>({id:family+':'+name,family,name,kind:'module',inputs,references:[],source:'manual'});
const part=(name,reference={})=>({name,quantity:1,unit:'عدد',source:'manual',...reference});
test('explicit module references reject missing, cross-family, name mismatch, QC and cyclic dependencies',()=>{
 const a=definition('A',[part('B',{moduleId:'stapler:B'})]),b=definition('B',[part('raw')]);
 assert.equal(validateAssemblyModuleDefinitions([a,b]),true);
 for(const reference of [{moduleId:'missing'},{moduleId:'clips:B'},{moduleId:'stapler:B',catalogItemId:'cat'}]){
  assert.throws(()=>validateAssemblyModuleDefinitions([{...a,inputs:[part('B',reference)]},b,definition('B',[part('raw')],'clips')]));
 }
 assert.throws(()=>validateAssemblyModuleDefinitions([{...a,inputs:[part('wrong',{moduleId:b.id})]},b]));
 assert.throws(()=>validateAssemblyModuleDefinitions([a,{...b,kind:'qc',inputs:[]}]));
 assert.throws(()=>validateAssemblyModuleDefinitions([a,{...b,inputs:[part('A',{moduleId:a.id})]}]));
 assert.throws(()=>validateAssemblyModuleDefinitions([{...a,inputs:[part('A',{moduleId:a.id,quantity:0}),part('raw')]}]));
});
test('catalog reference does not become a module edge because of an equal name; exact identity survives requirements',()=>{
 const a=definition('A',[part('B',{catalogItemId:'cat-b'})]),b=definition('B',[part('A',{moduleId:a.id})]);
 assert.equal(validateAssemblyModuleDefinitions([a,b]),true);
 assert.deepEqual(directModuleRequirements(a,2),[{name:'B',quantity:2,unit:'عدد',catalogItemId:'cat-b'}]);
});
test('independent optional module codes are validated and duplicates rejected without changing identity',()=>{
 const a=definition('A',[part('raw')]),b=definition('B',[part('raw')]);
 assert.equal(validateAssemblyModuleDefinitions([{...a,code:'MOD-1'},b]),true);
 for(const code of [null,12,'x\ny',' x','x'.repeat(101)])assert.throws(()=>validateAssemblyModuleDefinitions([{...a,code},b]));
 assert.throws(()=>validateAssemblyModuleDefinitions([{...a,code:'MOD-1'},{...b,code:'mod-1'}]));
});
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../drizzle/0123_assembly_module_definitions.sql',import.meta.url),'utf8'));
 sql.exec(`CREATE TABLE inventory_catalog(id TEXT PRIMARY KEY,code TEXT,name TEXT,base_unit TEXT,is_active INTEGER);
 INSERT INTO inventory_catalog VALUES('cat','PART-1','قطعه آزمون','عدد',1),('inactive','OLD','قدیمی','عدد',0),('weight','KG','وزنی','گرم',1);
 CREATE TABLE audit_events(id TEXT,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);`);
 const db={prepare(q){let args=[];return{bind(...v){args=v;return this},async first(){return sql.prepare(q).get(...args)||null},async all(){return{results:sql.prepare(q).all(...args)}},async run(){return sql.prepare(q).run(...args)}}},async batch(ss){db.beforeBatch?.();sql.exec('BEGIN IMMEDIATE');try{for(const s of ss)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
 return{sql,db};
}
const user={id:'test',displayName:'آزمایش'},permissions={canManage:true,canCreate:true};
test('server validates catalog identity and preserves immutable history when code/reference changes',async()=>{
 const{sql,db}=fixture();try{const initial=await readModuleDefinitions(db),modules=structuredClone(initial.modules);modules[0].code='OWNER-7';modules[0].inputs=[part('قطعه آزمون',{catalogItemId:'cat'})];
 const save=rows=>saveModuleDefinitions(db,user,{baseRevisionId:initial.revisionId,modules:rows,reason:'آزمایش انتخاب از کاتالوگ'},permissions);
 for(const line of [part('قطعه آزمون',{catalogItemId:'missing'}),part('قدیمی',{catalogItemId:'inactive'}),part('وزنی',{catalogItemId:'weight'}),part('نام جعلی',{catalogItemId:'cat'})]){const forged=structuredClone(modules);forged[0].inputs=[line];await assert.rejects(()=>save(forged),e=>e.status===422);}
 assert.equal(sql.prepare('SELECT count(*) n FROM assembly_module_revisions').get().n,0);
 const saved=await save(modules),frozen=sql.prepare('SELECT definitions_json FROM assembly_module_revisions WHERE id=?').get(saved.revisionId).definitions_json;
 assert.equal(saved.modules[0].code,'OWNER-7');assert.equal(saved.modules[0].id,initial.modules[0].id);
 const changed=structuredClone(saved.modules);changed[0].code='OWNER-8';await saveModuleDefinitions(db,user,{baseRevisionId:saved.revisionId,modules:changed,reason:'تغییر کد مستقل'},permissions);
 assert.equal(sql.prepare('SELECT definitions_json FROM assembly_module_revisions WHERE id=?').get(saved.revisionId).definitions_json,frozen);
 }finally{sql.close()}
});
test('catalog change between validation and transaction cannot publish a stale reference',async()=>{
 const{sql,db}=fixture();try{const state=await readModuleDefinitions(db);state.modules[0].inputs=[part('قطعه آزمون',{catalogItemId:'cat'})];db.beforeBatch=()=>sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='cat'");
 await assert.rejects(()=>saveModuleDefinitions(db,user,{baseRevisionId:state.revisionId,modules:state.modules,reason:'آزمون تغییر همزمان کالا'},permissions),e=>e.status===409);
 assert.equal(sql.prepare('SELECT count(*) n FROM assembly_module_revisions').get().n,0);assert.equal(sql.prepare('SELECT count(*) n FROM audit_events').get().n,0);
 }finally{sql.close()}
});
test('new free-text components cannot bypass catalog selection; unchanged legacy inputs remain editable',async()=>{
 const{sql,db}=fixture();try{const state=await readModuleDefinitions(db),newModule={...definition('مرحله جدید',[part('قطعه ساختگی')]),code:'TEST-NEW'};
 await assert.rejects(()=>saveModuleDefinitions(db,user,{baseRevisionId:state.revisionId,modules:[...state.modules,newModule],reason:'آزمون جزء بدون مرجع'},permissions),e=>e.status===422);
 const forged=structuredClone(state.modules);forged[0].inputs.push(part('قطعه ساختگی'));await assert.rejects(()=>saveModuleDefinitions(db,user,{baseRevisionId:state.revisionId,modules:forged,reason:'آزمون جزء بدون مرجع'},permissions),e=>e.status===422);
 state.modules[0].inputs[0].quantity+=1;assert.notEqual((await saveModuleDefinitions(db,user,{baseRevisionId:state.revisionId,modules:state.modules,reason:'حفظ ورودی قدیمی'},permissions)).revisionId,state.revisionId);
 }finally{sql.close()}
});
