import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,canEdit=true,beforeBatch;
const adapter={prepare(sql){let args=[];return{sql,bind(...a){args=a;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},run(){return /^(SELECT|PRAGMA)/.test(sql.trim())?{results:db.prepare(sql).all(...args),meta:{changes:0}}:{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){if(beforeBatch&&ss.some(s=>s.sql.startsWith('UPDATE finance_transactions SET invoice_received'))){const fn=beforeBatch;beforeBatch=null;fn();}db.exec('BEGIN');try{const r=ss.map(s=>s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__moneyTest={adapter,allowed:a=>a!=='edit'||canEdit};
function setup(){db?.close();db=new DatabaseSync(':memory:');canEdit=true;beforeBatch=null;
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec("INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES('A','petty_cash','TEST',10000,'TEST','TEST');INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,description,credit,is_official_invoice,created_by_user_id,created_by_name) VALUES('T','A','1405/07/21','payment','TEST',1200,1,'TEST','TEST')");
}
async function api(){let s=readFileSync(new URL('app/api/finance/route.ts',root),'utf8');
 s=s.replace('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__moneyTest.adapter;')))
 .replace('"../../../db/auth"',JSON.stringify(mod("export const requireSessionUser=async()=>({id:'TEST',displayName:'TEST'});export const hasRolePermission=async(u,v,a)=>globalThis.__moneyTest.allowed(a);export const requireRolePermission=async(u,v,a)=>{if(!globalThis.__moneyTest.allowed(a))throw Error('ROLE_PERMISSION_DENIED');};")))
 .replace('"../../../db/audit"',JSON.stringify(mod('export const ensureAuditSchema=async()=>{};')))
 .replace("'../../lib/access-operations.mjs'",JSON.stringify(new URL('app/lib/access-operations.mjs',root).href));
 return import(mod(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
const get=async h=>(await h.GET(new Request('http://test.invalid/api/finance?accountId=A'))).json();
const post=(h,p)=>h.POST(new Request('http://test.invalid/api/finance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...p,ledgerAccountId:'A'})}));

test('FIN02 explicit direction is required and must agree with monetary side without writes on rejection',async()=>{
 setup();const h=await api();await get(h);
 const base={action:'save-transaction',accountId:'A',transactionDate:'1405/08/05',description:'DIRECTION',debit:250,credit:0};
 const snapshot=()=>JSON.stringify({transactions:db.prepare('SELECT * FROM finance_transactions').all(),audits:db.prepare('SELECT * FROM audit_events').all()});
 for(const direction of ['credit','receipt','',null,{},'DEBIT']){
  const before=snapshot();const response=await post(h,{...base,direction});assert.equal(response.status,422,JSON.stringify(direction));assert.equal(snapshot(),before);
 }
 const unchanged=snapshot();assert.equal((await post(h,base)).status,422);assert.equal(snapshot(),unchanged);
 for(const body of [{...base,direction:'debit'},{...base,direction:'credit',debit:0,credit:250}])assert.equal((await post(h,body)).status,200);
 const row=(await get(h)).transactions.find(r=>r.description==='DIRECTION');const before=snapshot();
 assert.equal((await post(h,{...base,action:'update-transaction',id:row.id,expectedRevision:row.revision,direction:'credit'})).status,422);assert.equal(snapshot(),before);
 const tehran={action:'save-tehran-payment',transactionDate:'1405/08/05',counterparty:'TEST',description:'TEHRAN',credit:100};
 assert.equal((await post(h,{...tehran,direction:'debit'})).status,422);
 assert.equal((await post(h,{...tehran,direction:'credit'})).status,200);
 assert.equal((await post(h,tehran)).status,422);
});
