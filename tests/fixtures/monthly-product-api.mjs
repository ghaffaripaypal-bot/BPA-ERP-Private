// Synthetic SQLite with actual route, session, permission and audit code.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {createRequire} from 'node:module';
import ts from 'typescript';
export function monthlyFixture({pre117=false}={}){
 const raw=new DatabaseSync(':memory:');raw.exec('PRAGMA foreign_keys=ON');
 const root=new URL('../../',import.meta.url);
 for(const file of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&(!pre117||f<'0117')).sort())raw.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
 // Same late runtime columns supplied by the host's auth bootstrap.
 for(const name of ['mobile','avatar_key'])if(!raw.prepare('PRAGMA table_info(factory_users)').all().some(c=>c.name===name))raw.exec(`ALTER TABLE factory_users ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
 raw.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES
 ('usr-milad-zamani','synthetic-owner','مالک آزمایشی','مدیر آزمون برنامه',1),('usr-abdoli','synthetic-planner','برنامه‌ریز آزمایشی','مسئول برنامه‌ریزی',1),('outsider','synthetic-other','کاربر آزمایشی','بدون دسترسی آزمون',1);
 -- JK4 uses explicit plan:monthly grants, never these synthetic account IDs.
 INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES
 ('SYN-PERM','مدیر آزمون برنامه','plan',1,1,1,1),('SYN-MONTH','مدیر آزمون برنامه','plan:monthly',1,1,1,1),
 ('SYN-ABD','مسئول برنامه‌ریزی','plan',1,0,0,0),('SYN-ABD-MONTH','مسئول برنامه‌ریزی','plan:monthly',1,0,0,0)
 ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=excluded.can_view,can_record=excluded.can_record,can_edit=excluded.can_edit,can_approve=excluded.can_approve;
 INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SYN-owner','usr-milad-zamani','2099-01-01'),('SYN-abdoli','usr-abdoli','2099-01-01'),('SYN-other','outsider','2099-01-01');
 INSERT INTO products(id,code,name,is_active) VALUES('SYN-A','SYN-A','نام مشترک',1),('SYN-B','SYN-B','نام مشترک',1),('SYN-INACTIVE','SYN-INACTIVE','غیرفعال آزمایشی',0);
 INSERT INTO bom_revisions(id,product_id,revision_no) VALUES('SYN-RA','SYN-A',1),('SYN-RB','SYN-B',1);`);
 let hook;
 const db={prepare(sql){let args=[];return {sql,bind(...v){args=v;return this;},async first(){return raw.prepare(sql).get(...args)??null;},async all(){return {results:raw.prepare(sql).all(...args)};},async run(){return {meta:{changes:raw.prepare(sql).run(...args).changes}};}};},async batch(statements){if(statements.some(s=>s.sql.includes('INSERT INTO production_plans'))&&hook){const h=hook;hook=null;h();}raw.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());raw.exec('COMMIT');return results;}catch(e){raw.exec('ROLLBACK');throw e;}}};
 const cache=new Map();
 function load(file){const absolute=typeof file==='string'?file:fileURLToPath(file);if(cache.has(absolute))return cache.get(absolute).exports;const mod={exports:{}};cache.set(absolute,mod);const native=createRequire(absolute);
  const req=name=>{const target=resolve(dirname(absolute),name);if(name.startsWith('.')&&(target===fileURLToPath(new URL('db',root))||target===fileURLToPath(new URL('db/runtime-schema',root))))return {getD1:()=>db,getRuntimeD1:()=>db};if(name.startsWith('.')&&existsSync(target+'.ts'))return load(target+'.ts');return native(name);};
  new Function('require','module','exports',ts.transpileModule(readFileSync(absolute,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(req,mod,mod.exports);return mod.exports;
 }
 const route=load(new URL('app/api/production-plans/route.ts',root)),kpi=load(new URL('app/api/production-kpis/route.ts',root));
 const request=(url,options={},session='SYN-owner')=>new Request('http://synthetic.invalid'+url,{...options,headers:{'Content-Type':'application/json',...(session?{Cookie:'bpa_session='+session}:{}),...options.headers}});
 return {raw,db,route,kpi,setHook:h=>hook=h,post:(body,session)=>route.POST(request('/api/production-plans',{method:'POST',body:JSON.stringify(body)},session)),get:(session)=>route.GET(request('/api/production-plans',{},session)),report:(query='')=>kpi.GET(request('/api/production-kpis?period=1405/08'+query)),close:()=>raw.close()};
}
export const monthlyInput=(extra={})=>({action:'create',planMonth:'آبان 1405',startDate:'2026-10-23',dueDate:'2026-11-21',productId:'SYN-A',productName:'forged client name',targetCount:10,...extra});
