import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import vm from 'node:vm';
import * as runtimeErrors from './helpers/runtime-schema-errors.mjs';
import * as qaRole from '../app/lib/qa-role.mjs';
import * as accessPolicy from '../app/lib/access-policy.mjs';
import * as systemAccess from '../app/lib/system-access.mjs';

const root=new URL('../',import.meta.url);
function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 for(const name of readdirSync(new URL('drizzle/',root)).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort())sql.exec(readFileSync(new URL('drizzle/'+name,root),'utf8'));
 const db={prepare(query){let args=[];return{bind(...values){args=values;return this;},async first(){return sql.prepare(query).get(...args)||null;},async all(){return{results:sql.prepare(query).all(...args)};},async run(){return{meta:{changes:sql.prepare(query).run(...args).changes}};}};},async batch(statements){sql.exec('BEGIN');try{const out=[];for(const statement of statements)out.push(await statement.run());sql.exec('COMMIT');return out;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const user={id:'usr-milad-zamani',displayName:'آزمون محلی',roleTitle:qaRole.QA_ROLE_TITLE,permissions:['admin','admin:system-owner'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1}))},module={exports:{}};
 const dependencies={'../../../db/runtime-schema':{getRuntimeD1:()=>db,...runtimeErrors},'../../../db/auth':{requireSessionUser:async()=>user,isProductionManager:()=>false},'../../lib/qa-role.mjs':qaRole,'../../lib/system-access.mjs':systemAccess,'../../lib/access-policy.mjs':accessPolicy};
 const source=ts.transpileModule(readFileSync(new URL('app/api/nonconformities/route.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(source,{module,exports:module.exports,require:id=>{if(!(id in dependencies))throw Error('Unexpected import '+id);return dependencies[id];},Request,Response,Error,crypto,Date,console});
 sql.exec("INSERT INTO warehouses(id,code,name) VALUES('A','WH-ASSEMBLY','مونتاژ آزمون'),('S','WH-SCRAP','ضایعات آزمون');INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,unit,lot_number,created_by_user_id,created_by_name) VALUES('Q','Q','production','WF','A','محصول آزمون',2,'عدد','SOURCE-LOT','TEST','آزمون');INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,lot_number,source_type,unit,rejected_qty,status,assigned_to_user_id,created_by_user_id,created_by_name) VALUES('N','N','I','Q','محصول آزمون','SOURCE-LOT','production','عدد',2,'rework_assigned','usr-milad-zamani','TEST','آزمون');");
 const post=body=>module.exports.POST(new Request('http://synthetic.invalid/api/nonconformities',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:'N',...body})}));
 const snapshot=()=>JSON.stringify(['quality_nonconformities','quality_nonconformity_history','quality_releases','inventory_items','inventory_movements','user_notifications','audit_events'].map(table=>sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));
 return{sql,post,snapshot};
}

test('AUD04 rework Lot rejects nonpositive and malformed explicit quantity rather than defaulting to rejected count',async t=>{
 const f=fixture(t),before=f.snapshot();
 for(const quantity of [0,-1,'0','',null,false,[],{},'NaN','Infinity']){
  const response=await f.post({action:'complete-rework',quantity});assert.equal(response.status,400,JSON.stringify(quantity)+': '+await response.clone().text());assert.match((await response.json()).error,/تعداد|مقدار/);assert.equal(f.snapshot(),before);
 }
 const response=await f.post({action:'complete-rework',quantity:'1.25'});assert.equal(response.status,201,await response.clone().text());
 assert.equal(f.sql.prepare("SELECT quantity FROM quality_releases WHERE id<>'Q'").get().quantity,1.25);assert.equal(f.sql.prepare("SELECT lot_number FROM quality_releases WHERE id<>'Q'").get().lot_number,'SOURCE-LOT');
});

test('AUD04 disposal Lot rejects invalid legacy rejected quantity without changing history',async t=>{
 const f=fixture(t);f.sql.exec("UPDATE quality_nonconformities SET status='awaiting_disposition'");
 for(const quantity of [0,-1,'bad']){
  f.sql.prepare('UPDATE quality_nonconformities SET rejected_qty=?').run(quantity);const before=f.snapshot(),response=await f.post({action:'set-disposition',disposition:'scrap',reason:'دلیل آزمون'});
  assert.equal(response.status,400,String(quantity)+': '+await response.clone().text());assert.equal(f.snapshot(),before);
 }
 f.sql.exec('UPDATE quality_nonconformities SET rejected_qty=2');const response=await f.post({action:'set-disposition',disposition:'scrap',reason:'دلیل آزمون'});assert.equal(response.status,201,await response.clone().text());assert.equal(f.sql.prepare("SELECT quantity FROM quality_releases WHERE source_type='ncr_disposal'").get().quantity,2);
});

test('AUD04 omitted optional rework count keeps the existing positive default',async t=>{
 const f=fixture(t),response=await f.post({action:'complete-rework'});assert.equal(response.status,201,await response.clone().text());assert.equal(f.sql.prepare("SELECT quantity FROM quality_releases WHERE id<>'Q'").get().quantity,2);
});
