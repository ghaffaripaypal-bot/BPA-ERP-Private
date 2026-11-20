import fs from 'node:fs';import ts from 'typescript';import {DatabaseSync} from 'node:sqlite';import {createRequire} from 'node:module';
export function rpt07Fixture(){
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,created_by_name TEXT,created_at TEXT,before_data TEXT,after_data TEXT)');
 const insert=db.prepare('INSERT INTO audit_events VALUES (?,?,?,?,?,?,?,?,?,?)');
 for(let i=0;i<601;i++)insert.run(String(i).padStart(4,'0'),i%2?'production':'inventory',i===600?'unknown_rpt07':'review','workflow','ENTITY-'+i,'رویداد ساختگی '+i,i%2?'ممیز ب':'ممیز الف','2026-09-01 09:30:00','PRIVATE-BEFORE','PRIVATE-AFTER');
 for(const [index,type] of ['production_plan','production_plan_batch','monthly_closing'].entries())insert.run('PRIVATE-'+index,'private-area','private-action',type,'PRIVATE-ID','PRIVATE-SUMMARY','PRIVATE-USER','2026-09-01 09:30:00','PRIVATE-BEFORE','PRIVATE-AFTER');
 const stats={reads:[],before:db.prepare('SELECT COUNT(*) AS n FROM audit_events').get().n};
 const adapter={prepare(sql){if(!/^SELECT /i.test(sql))throw Error('Fixture forbids writes: '+sql);stats.reads.push(sql);return{bind(...args){return{all:async()=>({results:db.prepare(sql).all(...args)})};}};}};
 const require=createRequire(new URL('../../app/api/audit-log/route.ts',import.meta.url)),module={exports:{}};
 new Function('require','module','exports',ts.transpileModule(fs.readFileSync(new URL('../../app/api/audit-log/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(name=>{
 if(name==='../../../db/auth')return{requireSessionUser:async request=>{if(request.headers.get('x-test-auth')==='none')throw Error('AUTH_REQUIRED');if(request.headers.get('x-test-owner')!=='1')return{id:'LOCAL'};
  // JK4: confidential plan visibility follows the explicit monthly-plan grant of the system-owner role, not an account id.
  return{id:'usr-milad-zamani',roleTitle:'ممیز جامع سامانه',permissions:['plan','plan:monthly'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1}))};},hasRolePermission:async(user,_area,_op)=>user.id!=='DENIED'};
 if(name==='../../../db/audit')return{ensureAuditSchema:async()=>adapter};return require(name);
 },module,module.exports);
 return{GET:module.exports.GET,db,stats};
}
