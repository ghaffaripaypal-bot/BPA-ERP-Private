import {setup} from '../helpers/production-supply-db.mjs';
import {readFileSync,existsSync} from 'node:fs';import {fileURLToPath} from 'node:url';import {resolve,dirname} from 'node:path';import {createRequire} from 'node:module';import ts from 'typescript';
export function shortageFixture(options){
 const {sql}=setup(options),root=new URL('../../',import.meta.url),queries=[],cache=new Map();let afterStockRead=null,beforeRecheck=null,sessionReads=0;
 for(const name of ['mobile','avatar_key'])if(!sql.prepare('PRAGMA table_info(factory_users)').all().some(c=>c.name===name))sql.exec(`ALTER TABLE factory_users ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
 sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-milad-zamani','synthetic-owner','مالک آزمایشی','ممیز جامع سامانه',1),('usr-abdoli','synthetic-planner','برنامه‌ریز آزمایشی','مسئول برنامه‌ریزی',1),('other','synthetic-other','کاربر آزمایشی','نقش بدون مجوز برنامه',1);
 INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('P1','ممیز جامع سامانه','plan',1,1,1,1),('P2','ممیز جامع سامانه','material-needs',1,0,0,0),('P3','مسئول برنامه‌ریزی','plan',1,0,0,0),('P4','مسئول برنامه‌ریزی','material-needs',1,0,0,0)
 ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=excluded.can_view,can_record=excluded.can_record,can_edit=excluded.can_edit,can_approve=excluded.can_approve;
 UPDATE warehouses SET keeper_user_id='usr-milad-zamani';
 INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SYN-owner','usr-milad-zamani','2099-01-01'),('SYN-planner','usr-abdoli','2099-01-01'),('SYN-other','other','2099-01-01');
 DELETE FROM production_orders WHERE id='O2';INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','AP-TEST','آبان 1405','تروکار 10 دوقلو','P','R1',1,80,'1405/08/01','1405/08/02','test','test');`);
 const assistantEnvironment=options?.assistantEnvironment;
 if(assistantEnvironment)sql.exec('PRAGMA foreign_keys=ON');
 const db={
  prepare(query){
   queries.push(query);
   const readCte=/^\s*WITH (?:candidates AS|catalog AS|stock AS|output_document AS|request\(product_id,)\b/i.test(query)&&
    !/\b(?:INSERT\s+INTO|REPLACE\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|(?:ALTER|DROP|CREATE)\s+TABLE)\b/i.test(query);
   const readonly=/^\s*(?:SELECT|PRAGMA)\b/i.test(query)||readCte||/^\s*WITH RECURSIVE kids AS \([\s\S]*\)\s*SELECT id FROM kids\s*$/i.test(query);
   const ownAssistantWrite=assistantEnvironment&&(
    /^\s*(?:UPDATE|INSERT(?: OR IGNORE)? INTO) erp_assistant_(?:turns|images|documents|document_turns|aliases|preferences)\b/i.test(query) ||
    /^\s*DELETE FROM erp_assistant_aliases\b/i.test(query) ||
    /^\s*INSERT INTO audit_events\b[\s\S]*SELECT \?,'erp-assistant','(?:confirm|forget)','assistant-alias',/i.test(query)
   );
   if(!readonly&&!ownAssistantWrite)throw Error('GET_WRITE_SENTINEL: '+query.slice(0,40));
   let args=[];
   return {
    bind(...values){args=values;return this;},
    async first(){if(query.includes('FROM app_sessions')&&++sessionReads===2&&beforeRecheck){const hook=beforeRecheck;beforeRecheck=null;hook();}return sql.prepare(query).get(...args)??null;},
    async all(){const results=sql.prepare(query).all(...args);if(afterStockRead&&query.includes('SELECT i.*,w.code warehouse_code')){const hook=afterStockRead;afterStockRead=null;hook();}return {results};},
    execute(){
     const statement=sql.prepare(query);
     if(readonly)return {results:statement.all(...args),meta:{changes:0}};
     return {results:[],meta:{changes:Number(statement.run(...args).changes)}};
    },
    async run(){if(!ownAssistantWrite)throw Error('GET_WRITE_SENTINEL_RUN');return this.execute();}
   };
  },
  async batch(statements){
   if(!assistantEnvironment)throw Error('GET_WRITE_SENTINEL_BATCH');
   sql.exec('BEGIN IMMEDIATE');
   try{const data=statements.map(statement=>statement.execute());sql.exec('COMMIT');return data;}
   catch(error){sql.exec('ROLLBACK');throw error;}
  }
 };
 function load(file){const absolute=typeof file==='string'?file:fileURLToPath(file);if(cache.has(absolute))return cache.get(absolute).exports;const mod={exports:{}};cache.set(absolute,mod);const native=createRequire(absolute),req=name=>{if(name==='cloudflare:workers')return {env:assistantEnvironment||{}};const target=resolve(dirname(absolute),name);if(name.startsWith('.')&&target===fileURLToPath(new URL('db',root)))return {getD1:()=>db};if(name.startsWith('.')&&existsSync(target+'.ts'))return load(target+'.ts');return native(name);};new Function('require','module','exports',ts.transpileModule(readFileSync(absolute,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(req,mod,mod.exports);return mod.exports;}
 load(new URL('app/server/erp-assistant-account.ts',root)).registerSyntheticAssistantAccount('usr-abdoli');
 load(new URL('app/server/erp-assistant-account.ts',root)).registerSyntheticAssistantAccount('other');
 const route=load(new URL('app/api/production-plan-shortages/route.ts',root));
 const request=(pathname,session='SYN-owner')=>new Request('http://synthetic.invalid'+pathname,{headers:session?{Cookie:'bpa_session='+session}:{}});
 return {sql,db,queries,route,load,request,get:(session='SYN-owner')=>route.GET(request('/api/production-plan-shortages',session)),afterStockRead:hook=>{afterStockRead=hook;},beforeRecheck:hook=>{sessionReads=0;beforeRecheck=hook;},getPlans:()=>load(new URL('app/api/production-plans/route.ts',root)).GET(request('/api/production-plans')),close:()=>sql.close()};
}
