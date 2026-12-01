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

test('AUD13 petty cash amount edit needs no reason and retains actor, before/after and immutable metadata',async()=>{
 setup();db.exec("UPDATE finance_transactions SET counterparty='نام ثبت اولیه',reference_no='LOCAL-REFERENCE',notes='یادداشت قبلی' WHERE id='T'");const h=await api();const row=(await get(h)).transactions[0];
 const original=db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get();
 const response=await post(h,{action:'update-transaction',id:'T',expectedRevision:row.revision,accountId:'A',transactionDate:row.transactionDate,description:row.description,counterparty:row.counterparty,referenceNo:row.referenceNo,notes:row.notes,credit:1500,debit:0,direction:'credit'});
 assert.equal(response.status,200,await response.clone().text());
 const audit=db.prepare("SELECT * FROM audit_events WHERE action='update_transaction'").get();
 assert.equal(audit.created_by_user_id,'TEST');assert.equal(audit.created_by_name,'TEST');
 assert.equal(JSON.parse(audit.before_data).credit,1200);assert.equal(JSON.parse(audit.after_data).credit,1500);
 const saved=db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get();
 for(const field of ['counterparty','counterparty_id','created_by_user_id','created_by_name','created_at'])assert.equal(saved[field],original[field]);
 const stale=await post(h,{action:'update-transaction',id:'T',expectedRevision:row.revision,accountId:'A',transactionDate:row.transactionDate,description:row.description,credit:1700,debit:0,direction:'credit'});
 assert.equal(stale.status,409);assert.equal(db.prepare("SELECT credit FROM finance_transactions WHERE id='T'").get().credit,1500);
});
test('AUD13 petty cash cancellation still requires its own explicit reason',async()=>{
 setup();const h=await api();await get(h);
 const preview=(await (await h.GET(new Request('http://test.invalid/api/finance?cancelTransactionId=T'))).json()).preview;
 const response=await post(h,{action:'delete-transaction',id:'T',confirmed:true,expectedRevision:preview.revision,expectedLedgerRevision:preview.ledgerRevision});
 assert.equal(response.status,400);assert.match((await response.json()).error,/دلیل/);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transaction_cancellations').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_events').get().n,0);
});
test('AUD13 bank, Tehran, and cross-account edits still require a reason',async()=>{
 setup();const h=await api();await get(h);
 db.exec("INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES('B','bank','BANK',0,'TEST','TEST')");
 for(const [originalId,targetId] of [['B','B'],['B','A'],['A','B']]){
  db.prepare("UPDATE finance_transactions SET account_id=? WHERE id='T'").run(originalId);
  const row=(await get(h)).transactions.find(r=>r.id==='T')|| (await (await h.GET(new Request('http://test.invalid/api/finance?accountId=B'))).json()).transactions.find(r=>r.id==='T');
  const response=await post(h,{action:'update-transaction',id:'T',expectedRevision:row.revision,accountId:targetId,transactionDate:row.transactionDate,description:row.description,credit:1500,debit:0,direction:'credit'});
  assert.equal(response.status,400,originalId+' -> '+targetId);assert.match((await response.json()).error,/دلیل/);
  assert.equal(db.prepare("SELECT credit FROM finance_transactions WHERE id='T'").get().credit,1200);
 }
 const saved=await post(h,{action:'save-tehran-payment',transactionDate:'1405/07/21',description:'TEHRAN',counterparty:'TEST',credit:100,direction:'credit'});
 const row=(await saved.json()).tehranPayments[0];
 const response=await post(h,{action:'update-tehran-payment',id:row.id,expectedRevision:row.revision,transactionDate:row.transactionDate,description:row.description,counterparty:row.counterparty,credit:200,direction:'credit'});
 assert.equal(response.status,400);assert.match((await response.json()).error,/دلیل/);
});
