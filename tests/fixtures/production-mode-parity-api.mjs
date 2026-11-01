import {DatabaseSync} from 'node:sqlite';
import {copyFileSync,readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import ts from 'typescript';
const root=new URL('../../',import.meta.url);
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64'),compile=s=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
export async function parityApi(t){
 const source=new URL('output/liara-migration/release-0.22.71-offinstance-1792990285238/restored/erp.sqlite',root),sourceHash=()=>createHash('sha256').update(readFileSync(source)).digest('hex'),sourceSha256=sourceHash();
 const dir=mkdtempSync(join(tmpdir(),'bpa-mode-parity-')),path=join(dir,'copy.sqlite');copyFileSync(source,path);const sql=new DatabaseSync(path);t.after(()=>{sql.close();rmSync(dir,{recursive:true,force:true})});
 for(const [table,column,migration] of [['module_records','record_mode','0097_production_record_modes.sql'],['production_consumption_receipts','id','0098_optional_production_consumption.sql']])if(!sql.prepare('PRAGMA table_info('+table+')').all().some(c=>c.name===column))sql.exec(readFileSync(new URL('drizzle/'+migration,root),'utf8'));
 if(!sql.prepare('PRAGMA table_info(factory_users)').all().some(c=>c.name==='password_policy_version'))sql.exec(readFileSync(new URL('drizzle/0107_password_policy_rollout.sql',root),'utf8'));
 if(!sql.prepare('PRAGMA table_info(app_sessions)').all().some(c=>c.name==='revoked_at'))sql.exec(readFileSync(new URL('drizzle/0109_session_management.sql',root),'utf8'));
 const d1={prepare(query){let args=[];return{bind(...v){args=v;return this},async all(){return{results:sql.prepare(query).all(...args)}},async first(){return sql.prepare(query).get(...args)||null},async run(){const st=sql.prepare(query);return st.columns().length?{results:st.all(...args)}:{success:true,meta:{changes:st.run(...args).changes}}}}},async batch(statements){sql.exec('SAVEPOINT parity');try{const result=[];for(const s of statements)result.push(await s.run());sql.exec('RELEASE parity');return result}catch(error){sql.exec('ROLLBACK TO parity; RELEASE parity');throw error}}};
 globalThis.__productionModeParity={d1};
 const authFile=new URL('db/auth.ts',root),authCode=readFileSync(authFile,'utf8').replaceAll("'./session-management.mjs'",JSON.stringify(new URL('db/session-management.mjs',root).href)).replaceAll('"./runtime-schema"',JSON.stringify(data('export const getRuntimeD1=()=>globalThis.__productionModeParity.d1;'))).replaceAll('"./audit"',JSON.stringify(data('export const writeAudit=()=>{throw Error("unexpected auth audit");};'))).replace(/["'](\.\.\/app\/lib\/[^"']+\.mjs)["']/g,(_,p)=>JSON.stringify(new URL(p,authFile).href));
 const authUrl=data(compile(authCode)),auth=await import(authUrl),apis={};
 for(const kind of ['module','workflow']){const file=new URL('app/api/'+kind+'-records/route.ts',root);const code=readFileSync(file,'utf8').replaceAll('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__productionModeParity.d1;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(data('export const getRuntimeD1=()=>globalThis.__productionModeParity.d1;'))).replaceAll('"../../../db/auth"',JSON.stringify(authUrl)).replaceAll('"cloudflare:workers"',JSON.stringify(data('export const env={};'))).replaceAll('"../../data/factory-source-data"',JSON.stringify(data(compile(readFileSync(new URL('app/data/factory-source-data.ts',root),'utf8'))))).replace(/["'](\.\.\/\.\.\/lib\/[^"']+\.mjs)["']/g,(_,p)=>JSON.stringify(new URL(p,file).href));apis[kind]=await import(data(compile(code)))}
 const sessions={};
 const actor=async id=>{if(!sessions[id]){sessions[id]='LOCAL-MODE-'+randomUUID();sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))").run(sessions[id],id)}const request=new Request('http://local.invalid',{headers:{cookie:'bpa_session='+sessions[id]}});return auth.requireSessionUser(request)};
 const post=async(id,kind,payload,key=randomUUID())=>{await actor(id);return apis[kind].POST(new Request('http://local.invalid/api/'+kind+'-records',{method:'POST',headers:{cookie:'bpa_session='+sessions[id],'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload)}))};
 const tables=['factory_users','role_permissions','products','bom_revisions','bom_lines','inventory_catalog','inventory_items','inventory_movements','quality_releases','qc_inspections','production_orders','production_plans','assembly_consumptions','assembly_ready_allocations','workflow_module_outputs','stock_reservations','production_stock_allocations','assembly_record_routes'];
 const snapshot=()=>Object.fromEntries(tables.map(name=>[name,createHash('sha256').update(JSON.stringify(sql.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all())).digest('hex')]));
 const context={module:JSON.parse(readFileSync(new URL('output/azizi-statistics-02271/module-audit/ui-data.json',root))),daily:JSON.parse(readFileSync(new URL('output/azizi-statistics-02271/daily-audit/ui-context.json',root)))};
 return{sql,d1,post,actor,snapshot,context,sourceHash,sourceSha256};
}
