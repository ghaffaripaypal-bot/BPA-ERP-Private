import {explicitFinancePayload} from './fixtures/finance-payload.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,canEdit=true,beforeBatch;
const adapter={prepare(sql){let args=[];return{sql,bind(...a){args=a;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},run(){return /^(SELECT|PRAGMA)/.test(sql.trim())?{results:db.prepare(sql).all(...args),meta:{changes:0}}:{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){if(beforeBatch&&ss.some(s=>s.sql.startsWith('INSERT INTO audit_events'))){const fn=beforeBatch;beforeBatch=null;fn();}db.exec('BEGIN');try{const r=ss.map(s=>s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__invoiceTest={adapter,allowed:a=>a!=='edit'||canEdit};
function setup(){db?.close();db=new DatabaseSync(':memory:');canEdit=true;beforeBatch=null;
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec("INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES('A','petty_cash','TEST',10000,'TEST','TEST');INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,description,credit,is_official_invoice,created_by_user_id,created_by_name) VALUES('T','A','1405/07/21','payment','TEST',1200,1,'TEST','TEST')");
}
async function api(){let s=readFileSync(new URL('app/api/finance/route.ts',root),'utf8');
 s=s.replace('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__invoiceTest.adapter;')))
 .replace('"../../../db/auth"',JSON.stringify(mod("export const requireSessionUser=async()=>({id:'TEST',displayName:'TEST'});export const hasRolePermission=async(u,v,a)=>globalThis.__invoiceTest.allowed(a);export const requireRolePermission=async(u,v,a)=>{if(!globalThis.__invoiceTest.allowed(a))throw Error('ROLE_PERMISSION_DENIED');};")))
 .replace('"../../../db/audit"',JSON.stringify(mod('export const ensureAuditSchema=async()=>{};')))
 .replace("'../../lib/access-operations.mjs'",JSON.stringify(new URL('app/lib/access-operations.mjs',root).href));
 return import(mod(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
const get=async h=>(await h.GET(new Request('http://test.invalid/api/finance?accountId=A'))).json();
const post=(h,p)=>h.POST(new Request('http://test.invalid/api/finance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...explicitFinancePayload(p),ledgerAccountId:'A'})}));

test('FIN06 cancelled history identifies the original account and document without changing original bytes',async()=>{
 setup();const h=await api();await get(h);
 const original=db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get();
 const preview=await (await h.GET(new Request('http://test.invalid/api/finance?cancelTransactionId=T'))).json();
 assert.equal((await post(h,{action:'delete-transaction',id:'T',reason:'test cancellation',confirmed:true,expectedRevision:preview.preview.revision,expectedLedgerRevision:preview.preview.ledgerRevision})).status,200);
 const data=await (await h.GET(new Request('http://test.invalid/api/finance?history=cancelled&accountId=A'))).json();
 assert.equal(data.history.length,1);assert.equal(data.history[0].id,'T');assert.equal(data.history[0].accountId,'A');assert.equal(data.history[0].accountName,'TEST');
 assert.equal(data.history[0].can_edit,false);assert.equal(data.history[0].can_delete,false);
 assert.deepEqual(db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get(),original);
});

const cancellationPreview=async(h,id='T')=>(await h.GET(new Request('http://test.invalid/api/finance?cancelTransactionId='+id))).json();
test('reasoned cancellation retains original bytes, exact balance preview and immutable visible history',async()=>{
 setup();const h=await api(),before=db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get();
 const {preview}=await cancellationPreview(h);assert.equal(preview.currentBalance,8800);assert.equal(preview.projectedBalance,10000);
 const p={action:'delete-transaction',id:'T',expectedRevision:preview.revision,expectedLedgerRevision:preview.ledgerRevision,confirmed:true,reason:'mistake'};
 assert.equal((await post(h,p)).status,200);assert.deepEqual(db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get(),before);
 const d=await get(h);assert.equal(d.transactions.length,0);assert.equal(d.accounts[0].balance,10000);
 const hist=await(await h.GET(new Request('http://test.invalid/api/finance?history=cancelled&accountId=A'))).json();assert.equal(hist.history[0].can_edit,false);assert.equal(hist.history[0].cancellationReason,'mistake');
 assert.equal((await post(h,p)).status,409);assert.equal((await post(h,{action:'set-invoice-received',id:'T',expectedRevision:preview.revision,invoiceReceived:true})).status,409);
 assert.equal((await post(h,{action:'update-transaction',id:'T',expectedRevision:preview.revision})).status,409);
 assert.equal((await post(h,{action:'delete-account',id:'A',confirmed:true,reason:'reason'})).status,409);
});
test('bank amount or date edits require reason and snapshots; cancellation preview stale on ledger insert',async()=>{
 setup();db.exec("UPDATE finance_accounts SET account_type='bank' WHERE id='A'");const h=await api(),t=(await get(h)).transactions[0];
 const edit={...t,action:'update-transaction',expectedRevision:t.revision,transactionDate:'1405/07/22'};
 assert.equal((await post(h,edit)).status,400);assert.equal((await post(h,{...edit,reason:'correction'})).status,200);
 const {preview}=await cancellationPreview(h);db.exec("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,created_by_user_id,created_by_name) VALUES('NEW','A','1405/07/22','receipt',2,'TEST','TEST')");
 assert.equal((await post(h,{action:'delete-transaction',id:'T',expectedRevision:preview.revision,expectedLedgerRevision:preview.ledgerRevision,confirmed:true,reason:'stale'})).status,409);
});
test('finance cancellation atomic guard rejects after-preview races; audit failure rolls back',async()=>{
 setup();const h=await api();let preview=(await cancellationPreview(h)).preview;
 const payload=()=>({action:'delete-transaction',id:'T',expectedRevision:preview.revision,expectedLedgerRevision:preview.ledgerRevision,confirmed:true,reason:'mistake'});
 beforeBatch=()=>db.exec("UPDATE finance_accounts SET opening_balance=10001 WHERE id='A'");assert.equal((await post(h,payload())).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transaction_cancellations').get().n,0);
 preview=(await cancellationPreview(h)).preview;
 db.exec("CREATE TRIGGER fail_cancellation_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'injected'); END");assert.equal((await post(h,payload())).status,500);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transaction_cancellations').get().n,0);
 db.exec('DROP TRIGGER fail_cancellation_audit');assert.equal((await post(h,{...payload(),reason:' '})).status,400);canEdit=false;assert.equal((await post(h,payload())).status,403);assert.equal((await h.GET(new Request('http://test.invalid/api/finance?cancelTransactionId=T'))).status,403);assert.equal((await get(h)).transactions[0].can_delete,false);
});
test('finance canceled rows stay out of categories expenses official invoices and immutable category rename',async()=>{
 setup();const h=await api();await get(h);db.exec("UPDATE finance_transactions SET category='خدمات' WHERE id='T'");
 const preview=(await cancellationPreview(h)).preview;assert.equal((await post(h,{action:'delete-transaction',id:'T',expectedRevision:preview.revision,expectedLedgerRevision:preview.ledgerRevision,confirmed:true,reason:'mistake'})).status,200);
 let d=await get(h);assert.equal(d.officialInvoices.length,0);const category=d.categories.find(c=>c.name==='خدمات');assert.equal(category.totalExpense,0);
 const report=await(await h.GET(new Request('http://test.invalid/api/finance?report=expenses&from=1405/07/01&to=1405/07/30'))).json();assert.equal(report.report.totalExpense,0);assert.equal(report.report.transactionCount,0);
 assert.equal((await post(h,{action:'save-category',id:category.id,expectedRevision:category.revision,name:'خدمات تازه'})).status,200);assert.equal(db.prepare("SELECT category FROM finance_transactions WHERE id='T'").get().category,'خدمات');
});
test('finance Tehran cancellation has independent exact total and leaves account receipt intact',async()=>{
 setup();const h=await api();await get(h);db.exec("INSERT INTO finance_transactions(id,account_id,entry_source,transaction_date,transaction_type,credit,created_by_user_id,created_by_name) VALUES('TH','','tehran','1405/07/22','payment',500,'TEST','TEST')");
 const preview=(await cancellationPreview(h,'TH')).preview;assert.equal(preview.currentBalance,500);assert.equal(preview.projectedBalance,0);
 db.exec("UPDATE finance_accounts SET opening_balance=10001 WHERE id='A'");assert.equal((await post(h,{action:'delete-transaction',id:'TH',expectedRevision:preview.revision,expectedLedgerRevision:preview.ledgerRevision,confirmed:true,reason:'mistake'})).status,200);
 const d=await get(h);assert.equal(d.tehranTotal,0);assert.equal(d.accounts[0].balance,8801);assert.equal(db.prepare("SELECT credit FROM finance_transactions WHERE id='TH'").get().credit,500);
});
test('finance cancellation migration is idempotent; unsafe preview never fabricates a balance',async()=>{
 setup();const original=db.prepare('SELECT * FROM finance_transactions').all();db.exec(readFileSync(new URL('drizzle/0100_finance_transaction_cancellations.sql',root),'utf8'));assert.deepEqual(db.prepare('SELECT * FROM finance_transactions').all(),original);
 const h=await api();await get(h);db.exec("UPDATE finance_accounts SET opening_balance=9007199254740992 WHERE id='A'");const r=await h.GET(new Request('http://test.invalid/api/finance?cancelTransactionId=T'));assert.equal(r.status,409);assert.match((await r.json()).error,/نامشخص/);
});
test('finance cancellation migration refuses a preexisting wrong sidecar shape',()=>{
 const disposable=new DatabaseSync(':memory:');disposable.exec('CREATE TABLE finance_transaction_cancellations(transaction_id TEXT PRIMARY KEY)');assert.throws(()=>disposable.exec(readFileSync(new URL('drizzle/0100_finance_transaction_cancellations.sql',root),'utf8')),/malformed JSON/);disposable.close();
});
test('finance cancellation between pre-read and batch blocks invoice and normal edit without audit',async()=>{
 for(const action of ['set-invoice-received','update-transaction']){
  setup();const h=await api(),t=(await get(h)).transactions[0],original=db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get();
  beforeBatch=()=>db.exec("INSERT INTO finance_transaction_cancellations(transaction_id,reason,cancelled_by_user_id,cancelled_by_name,audit_event_id) VALUES('T','concurrent','OTHER','OTHER','OTHER-AUDIT')");
  assert.equal((await post(h,{...t,action,expectedRevision:t.revision,invoiceReceived:true,notes:'must not persist'})).status,409);assert.deepEqual(db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get(),original);assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_events').get().n,0);
 }
});
test('finance empty account deletion cannot race a newly inserted original transaction',async()=>{
 setup();const h=await api();await get(h);db.exec("INSERT INTO finance_accounts(id,account_type,name,created_by_user_id,created_by_name) VALUES('EMPTY','cash','EMPTY','TEST','TEST')");
 const preview=await(await h.GET(new Request('http://test.invalid/api/finance?deleteAccountId=EMPTY'))).json();
 beforeBatch=()=>db.exec("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,created_by_user_id,created_by_name) VALUES('LATE','EMPTY','1405/07/22','receipt',2,'TEST','TEST')");
 assert.equal((await post(h,{action:'delete-account',id:'EMPTY',expectedRevision:preview.preview.revision,confirmName:'EMPTY',confirmed:true,reason:'empty'})).status,409);assert.equal(db.prepare("SELECT COUNT(*) n FROM finance_accounts WHERE id='EMPTY'").get().n,1);assert.equal(db.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE id='LATE'").get().n,1);
});
