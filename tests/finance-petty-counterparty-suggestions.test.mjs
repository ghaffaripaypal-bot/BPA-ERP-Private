import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,canEdit=true,canView=true,authenticated=true,beforeBatch;
const adapter={prepare(sql){let args=[];return{sql,bind(...a){args=a;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},run(){return /^(SELECT|PRAGMA)/.test(sql.trim())?{results:db.prepare(sql).all(...args),meta:{changes:0}}:{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){if(beforeBatch&&ss.some(s=>s.sql.startsWith('INSERT INTO finance_transactions')||s.sql.startsWith('UPDATE finance_transactions SET'))){const fn=beforeBatch;beforeBatch=null;fn();}db.exec('BEGIN');try{const r=ss.map(s=>s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__moneyTest={adapter,allowed:a=>a==='view'?canView:a!=='edit'||canEdit,sessionAllowed:()=>authenticated};
function setup(){db?.close();db=new DatabaseSync(':memory:');canEdit=true;canView=true;authenticated=true;beforeBatch=null;
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec("INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES('A','petty_cash','TEST',10000,'TEST','TEST');INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,description,credit,is_official_invoice,created_by_user_id,created_by_name) VALUES('T','A','1405/07/21','payment','TEST',1200,1,'TEST','TEST')");
}
async function api(){let s=readFileSync(new URL('app/api/finance/route.ts',root),'utf8');
 s=s.replace('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__moneyTest.adapter;')))
 .replace('"../../../db/auth"',JSON.stringify(mod("export const requireSessionUser=async()=>{if(!globalThis.__moneyTest.sessionAllowed())throw Error('AUTH_REQUIRED');return {id:'TEST',displayName:'TEST'};};export const hasRolePermission=async(u,v,a)=>globalThis.__moneyTest.allowed(a);export const requireRolePermission=async(u,v,a)=>{if(!globalThis.__moneyTest.allowed(a))throw Error('ROLE_PERMISSION_DENIED');};")))
 .replace('"../../../db/audit"',JSON.stringify(mod('export const ensureAuditSchema=async()=>{};')))
 .replace("'../../lib/access-operations.mjs'",JSON.stringify(new URL('app/lib/access-operations.mjs',root).href));
 return import(mod(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
const get=async h=>(await h.GET(new Request('http://test.invalid/api/finance?accountId=A'))).json();
const post=(h,p)=>h.POST(new Request('http://test.invalid/api/finance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...p,ledgerAccountId:'A'})}));

test('zwv suggestions include complete permitted petty history, normalize duplicates and retain first stored spelling',async()=>{
 setup();const h=await api();await get(h);
 db.exec("INSERT INTO finance_accounts(id,account_type,name,is_active,created_by_user_id,created_by_name) VALUES('B','bank','BANK',1,'TEST','TEST'),('I','petty_cash','INACTIVE',0,'TEST','TEST');INSERT INTO finance_counterparties(id,name,name_key,kind,canonical_id,created_by_user_id,created_by_name) VALUES('MASTER','نام فقط مرجع','نام فقط مرجع','other','MASTER','TEST','TEST')");
 const insert=db.prepare("INSERT INTO finance_transactions(id,account_id,entry_source,transaction_date,transaction_type,counterparty,description,credit,created_at,created_by_user_id,created_by_name) VALUES(?,?,?,'1405/07/21','payment',?,'TEST',1,?,'TEST','TEST')");
 insert.run('OLD','A','account','علي كاظمي ۱۲','2020-01-01');insert.run('ALIAS','A','account','علی کاظمی 12','2021-01-01');
 insert.run('CANCEL','A','account','نام باطل شده','2022-01-01');insert.run('INACTIVE','I','account','نام تنخواه غیرفعال','2023-01-01');
 insert.run('BANK','B','account','نام بانک','2024-01-01');insert.run('TEHRAN','','tehran','نام تهران','2024-01-01');insert.run('EMPTY','A','account','   ','2024-01-01');
 db.exec("INSERT INTO finance_transaction_cancellations(transaction_id,reason,cancelled_by_user_id,cancelled_by_name,audit_event_id) VALUES('CANCEL','TEST','TEST','TEST','CANCEL-AUDIT')");
 for(let i=0;i<1005;i++)insert.run('RECENT-'+i,'A','account','جدیدترین','2026-11-01');
 const before=JSON.stringify({rows:db.prepare('SELECT * FROM finance_transactions').all(),masters:db.prepare('SELECT * FROM finance_counterparties').all()});
 const data=await(await h.GET(new Request('http://test.invalid/api/finance'))).json();
 assert.equal(data.transactions.length,1000);assert.equal(data.transactions.some(row=>row.id==='OLD'),false);
 assert.deepEqual(data.pettyCounterpartySuggestions,['علي كاظمي ۱۲','نام باطل شده','نام تنخواه غیرفعال','جدیدترین']);
 const selected=await(await h.GET(new Request('http://test.invalid/api/finance?accountId=B'))).json();assert.deepEqual(selected.pettyCounterpartySuggestions,data.pettyCounterpartySuggestions);
 assert.equal(JSON.stringify({rows:db.prepare('SELECT * FROM finance_transactions').all(),masters:db.prepare('SELECT * FROM finance_counterparties').all()}),before);
});

test('zwv suggestions obey view permission and refresh after real free-text save without creating masters',async()=>{
 setup();const h=await api();await get(h);db.prepare("UPDATE finance_transactions SET counterparty='نام قبلی' WHERE id='T'").run();
 authenticated=false;let response=await h.GET(new Request('http://test.invalid/api/finance'));assert.equal(response.status,401);assert.equal((await response.json()).pettyCounterpartySuggestions,undefined);
 authenticated=true;canView=false;response=await h.GET(new Request('http://test.invalid/api/finance'));assert.equal(response.status,403);
 const body={action:'save-transaction',accountId:'A',transactionDate:'1405/07/21',description:'NEW',counterparty:'نام آزاد جدید',credit:123,direction:'credit'};
 const beforeCount=db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n;
 response=await post(h,body);assert.equal(response.status,403);assert.equal((await response.json()).pettyCounterpartySuggestions,undefined);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,beforeCount);
 canView=true;response=await post(h,{...body,counterparty:'پیشنهاد بعد از ثبت'});assert.equal(response.status,200,await response.clone().text());assert.ok((await response.json()).pettyCounterpartySuggestions.includes('پیشنهاد بعد از ثبت'));
 assert.ok((await get(h)).pettyCounterpartySuggestions.includes('پیشنهاد بعد از ثبت'));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_counterparties').get().n,0);assert.equal(db.prepare("SELECT counterparty_id FROM finance_transactions WHERE counterparty='پیشنهاد بعد از ثبت'").get().counterparty_id,null);
});
