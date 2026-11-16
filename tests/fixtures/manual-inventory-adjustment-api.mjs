import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
const root=new URL('../../',import.meta.url);
export function adjustmentApiFixture(){
 const sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 sql.exec(`INSERT INTO warehouses(id,code,name) VALUES('TEST-WH','TEST-WH','انبار آزمون');INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('TEST-CAT','TEST-CODE','قطعه آزمون','عدد',1);INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('TEST-ITEM','TEST-WH','TEST-CAT','قطعه آزمون','عدد',10,'LOT-TEST');`);
 for(const [id,role,approve] of [['manager','مدیر تولید آزمون',1],['reader','آزمون مشاهده',0],['scoped','آزمون محدود',1]]){
  sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(id,id,'عامل آزمون',role);
  sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))").run('session-'+id,id);
  sql.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,'inventory-counts',1,1,0,?)").run('perm-'+id,role,approve);
 }
 const grant=sql.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,? ,?,1,0,0,0)");
 for(const scope of ['admin','admin:system-owner','factory-manager'])grant.run('owner-scope-'+scope,'مدیر تولید آزمون',scope);
 const db={prepare(q){let args=[];return{bind(...a){args=a;return this},async first(){return sql.prepare(q).get(...args)||null},async all(){return{results:sql.prepare(q).all(...args)}},async run(){return sql.prepare(q).run(...args)}}},async batch(ss){sql.exec('BEGIN IMMEDIATE');try{for(const s of ss)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
 const cache=new Map();function load(file){if(['db/runtime-schema.ts','db/index.ts'].some(p=>file.href===new URL(p,root).href))return{getRuntimeD1:()=>db,getD1:()=>db};if(file.pathname.endsWith('.json'))return JSON.parse(readFileSync(file,'utf8'));if(cache.has(file.href))return cache.get(file.href).exports;const loaded={exports:{}};cache.set(file.href,loaded);const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},fileName:file.pathname+'.ts'}).outputText;new Function('require','module','exports',code)(name=>{if(!name.startsWith('.'))throw Error('unbound '+name);const url=new URL(name==='.'?'./index':name,file);if(!/\.(ts|mjs|json)$/.test(url.pathname))url.pathname+='.ts';return load(url)},loaded,loaded.exports);return loaded.exports}
 const api=load(new URL('app/api/inventory-adjustments/route.ts',root));
 const request=(actor,body,key='test-adjustment-key-0001')=>new Request('http://local/api/inventory-adjustments',{method:body?'POST':'GET',headers:{...(actor?{cookie:'bpa_session=session-'+actor}:{}),'Content-Type':'application/json','Idempotency-Key':key},...(body?{body:JSON.stringify(body)}:{})});
 return {sql,db,close:()=>sql.close(),get:actor=>api.GET(request(actor)),post:(actor,body,key)=>api.POST(request(actor,body,key))};
}
