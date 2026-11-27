import {DatabaseSync} from 'node:sqlite';
import {copyFileSync,readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import ts from 'typescript';
import {seedSyntheticProductionDb} from './synthetic-production-db.mjs';
const root=new URL('../../',import.meta.url);
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64'),compile=s=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
export async function parityApi(t,{synthetic=false}={}){
 const source=new URL('output/liara-migration/release-0.22.71-offinstance-1792990285238/restored/erp.sqlite',root),sourceHash=()=>synthetic?null:createHash('sha256').update(readFileSync(source)).digest('hex'),sourceSha256=sourceHash();
 const dir=synthetic?null:mkdtempSync(join(tmpdir(),'bpa-mode-parity-'));
 const path=synthetic?':memory:':join(dir,'copy.sqlite');
 if(!synthetic)copyFileSync(source,path);
 const sql=new DatabaseSync(path);
 t.after(()=>{sql.close();if(dir)rmSync(dir,{recursive:true,force:true})});
 if(synthetic)seedSyntheticProductionDb(sql,{readFileSync,readdirSync,root});
 for(const [table,column,migration] of [['module_records','record_mode','0097_production_record_modes.sql'],['production_consumption_receipts','id','0098_optional_production_consumption.sql']])if(!sql.prepare('PRAGMA table_info('+table+')').all().some(c=>c.name===column))sql.exec(readFileSync(new URL('drizzle/'+migration,root),'utf8'));
 if(!sql.prepare('PRAGMA table_info(factory_users)').all().some(c=>c.name==='password_policy_version'))sql.exec(readFileSync(new URL('drizzle/0107_password_policy_rollout.sql',root),'utf8'));
 if(!sql.prepare('PRAGMA table_info(app_sessions)').all().some(c=>c.name==='revoked_at'))sql.exec(readFileSync(new URL('drizzle/0109_session_management.sql',root),'utf8'));
 const d1={prepare(query){let args=[];return{bind(...v){args=v;return this},async all(){return{results:sql.prepare(query).all(...args)}},async first(){return sql.prepare(query).get(...args)||null},async run(){const st=sql.prepare(query);return st.columns().length?{results:st.all(...args)}:{success:true,meta:{changes:st.run(...args).changes}}}}},async batch(statements){sql.exec('SAVEPOINT parity');try{const result=[];for(const s of statements)result.push(await s.run());sql.exec('RELEASE parity');return result}catch(error){sql.exec('ROLLBACK TO parity; RELEASE parity');throw error}}};
 globalThis.__productionModeParity={d1};
 const bindImports=(code,file)=>code.replace(/["'](\.+\/[^"']+\.mjs)["']/g,(_,path)=>JSON.stringify(new URL(path,file).href));
 const sourceText=path=>readFileSync(new URL(path,root),'utf8');
 const runtime=data('export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';export const getRuntimeD1=()=>globalThis.__productionModeParity.d1;');
 const audit=data('export const writeAudit=()=>{throw Error("unexpected audit");};');
 const apiAuth=data(compile(sourceText('db/api-v1-auth.ts').replaceAll('"./runtime-schema"',JSON.stringify(runtime))));
 const authFile='db/auth.ts';
 const authCode=bindImports(sourceText(authFile),new URL(authFile,root))
  .replaceAll('"./runtime-schema"',JSON.stringify(runtime))
  .replaceAll('"./audit"',JSON.stringify(audit))
  .replaceAll('"./api-v1-auth"',JSON.stringify(apiAuth));
 const authUrl=data(compile(authCode)),auth=await import(authUrl),apis={};
 const factoryData=data(compile(sourceText('app/data/factory-source-data.ts')));
 for(const [kind,route] of [['module','module-records'],['workflow','workflow-records'],['catalog','catalog']]){
  const path='app/api/'+route+'/route.ts';
  const code=bindImports(sourceText(path),new URL(path,root))
   .replaceAll('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__productionModeParity.d1;')))
   .replaceAll('"../../../db/runtime-schema"',JSON.stringify(runtime))
   .replaceAll('"../../../db/auth"',JSON.stringify(authUrl))
   .replaceAll('"../../../db/audit"',JSON.stringify(audit))
   .replaceAll('"cloudflare:workers"',JSON.stringify(data('export const env={};')))
   .replaceAll('"../../data/factory-source-data"',JSON.stringify(factoryData));
  apis[kind]=await import(data(compile(code)));
 }
 const sessions=new Map();
 function sessionCookie(id){
  if(!id)return '';
  if(!sessions.has(id)){
   const session='LOCAL-MODE-'+randomUUID();
   sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))").run(session,id);
   sessions.set(id,session);
  }
  return 'bpa_session='+sessions.get(id);
 }
 const actor=id=>auth.requireSessionUser(new Request('http://local.invalid',{headers:{cookie:sessionCookie(id)}}));
 const get=(id,kind,query='')=>apis[kind].GET(new Request('http://local.invalid/api/'+(kind==='catalog'?kind:kind+'-records')+query,{headers:{cookie:sessionCookie(id)}}));
 const post=(id,kind,payload,key=randomUUID())=>apis[kind].POST(new Request('http://local.invalid/api/'+kind+'-records',{
  method:'POST',headers:{cookie:sessionCookie(id),'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload),
 }));
 const tables=['factory_users','role_permissions','products','bom_revisions','bom_lines','inventory_catalog','inventory_items','inventory_movements','quality_releases','qc_inspections','production_orders','production_plans','assembly_consumptions','assembly_ready_allocations','workflow_module_outputs','stock_reservations','production_stock_allocations','assembly_record_routes'];
 const snapshot=()=>Object.fromEntries(tables.map(name=>[name,createHash('sha256').update(JSON.stringify(sql.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all())).digest('hex')]));
 const context=synthetic?undefined:{module:JSON.parse(readFileSync(new URL('output/azizi-statistics-02271/module-audit/ui-data.json',root))),daily:JSON.parse(readFileSync(new URL('output/azizi-statistics-02271/daily-audit/ui-context.json',root)))};
 return{sql,d1,get,post,actor,snapshot,context,sourceHash,sourceSha256};
}

export function modulePayload(f, productName='استپلر 60P', moduleName='تمیزکاری'){
 const person=f.sql.prepare('SELECT id,full_name FROM personnel WHERE is_active=1').get();
 return {recordMode:'statistics_only',inventoryPolicy:'if_available',activityType:'production',productName,moduleName,
  operatorPersonnelId:person.id,operatorName:person.full_name,workDate:'1405/08/04',shift:'1',
  totalCount:2,healthyCount:2,repairedCount:0,repairPendingCount:0,washingCount:0,downtimeMinutes:0,startTime:'08:00',endTime:'09:00'};
}
