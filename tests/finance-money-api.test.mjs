import {explicitFinancePayload} from './fixtures/finance-payload.mjs';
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
const post=(h,p)=>h.POST(new Request('http://test.invalid/api/finance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...explicitFinancePayload(p),ledgerAccountId:'A'})}));

test('FIN-01 invalid transaction amounts return Persian422 before writing transaction or audit',async()=>{
 setup();const h=await api();const initial=await get(h),row=initial.transactions[0];
 const snapshot=()=>JSON.stringify({accounts:db.prepare('SELECT * FROM finance_accounts').all(),transactions:db.prepare('SELECT * FROM finance_transactions').all(),audits:db.prepare('SELECT * FROM audit_events').all()});
 const baseline=snapshot();
 for(const action of ['save-transaction','update-transaction','save-tehran-payment'])for(const credit of ['-500','abc','1234567.89',0,'10000000000001','12345678901234567890','1,23','1 2']){
  const r=await post(h,{action,...(action==='update-transaction'?{id:'T',expectedRevision:row.revision}:{}),accountId:action.includes('tehran')?'':'A',transactionDate:'1405/07/22',counterparty:'TEST',description:'TEST',debit:0,credit});
  assert.equal(r.status,422,action+' '+credit+' '+await r.clone().text());assert.match((await r.json()).error,/[آ-ی]/);assert.equal(snapshot(),baseline);
 }
});
test('FIN-01 localized cap persists exactly, update and Tehran stay independent; existing balances/history unchanged on rejection',async()=>{
 setup();const h=await api();await get(h);const original=db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get();
 const base={accountId:'A',transactionDate:'1405/07/22',counterparty:'TEST',description:'EXACT',credit:0};
 let r=await post(h,{...base,action:'save-transaction',debit:'۱۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰'});assert.equal(r.status,200,await r.clone().text());let data=await r.json();
 assert.equal(data.accounts[0].balance,10000000008800);let row=data.transactions.find(r=>r.description==='EXACT');assert.equal(row.debit,10000000000000);assert.equal(db.prepare('SELECT debit FROM finance_transactions WHERE id=?').get(row.id).debit,10000000000000);
 r=await post(h,{...base,action:'update-transaction',id:row.id,expectedRevision:row.revision,reason:'amount correction',debit:0,credit:'٥٠٠٬٠٠٠'});assert.equal(r.status,200,await r.clone().text());data=await r.json();assert.equal(data.accounts[0].balance,-491200);
 r=await post(h,{action:'save-tehran-payment',transactionDate:base.transactionDate,counterparty:'TEST',description:'TEHRAN',credit:'۵۰۰٬۰۰۰'});assert.equal(r.status,200,await r.clone().text());data=await r.json();assert.equal(data.accounts[0].balance,-491200);row=data.tehranPayments.find(r=>r.description==='TEHRAN');assert.equal(row.credit,500000);
 r=await post(h,{action:'update-tehran-payment',id:row.id,expectedRevision:row.revision,transactionDate:base.transactionDate,counterparty:'TEST',description:'TEHRAN',credit:'10000000000001'});assert.equal(r.status,422);assert.equal(db.prepare('SELECT credit FROM finance_transactions WHERE id=?').get(row.id).credit,500000);
 assert.deepEqual(db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get(),original);
 r=await post(h,{action:'save-account',accountType:'cash',name:'ZERO',openingBalance:0});assert.equal(r.status,200,await r.clone().text());assert.equal(db.prepare("SELECT opening_balance FROM finance_accounts WHERE name='ZERO'").get().opening_balance,0);
});
