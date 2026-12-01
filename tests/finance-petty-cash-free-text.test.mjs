import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,canEdit=true,beforeBatch;
const adapter={prepare(sql){let args=[];return{sql,bind(...a){args=a;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},run(){return /^(SELECT|PRAGMA)/.test(sql.trim())?{results:db.prepare(sql).all(...args),meta:{changes:0}}:{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){if(beforeBatch&&ss.some(s=>s.sql.startsWith('INSERT INTO finance_transactions')||s.sql.startsWith('UPDATE finance_transactions SET'))){const fn=beforeBatch;beforeBatch=null;fn();}db.exec('BEGIN');try{const r=ss.map(s=>s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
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

test('Tehran free text can create and edit a linked historical payment without changing master or other payment fields',async()=>{
 setup();db.exec("INSERT INTO finance_counterparties(id,name,name_key,kind,canonical_id,created_by_user_id,created_by_name) VALUES('P','مرجع','مرجع','other','P','TEST','TEST');INSERT INTO finance_transactions(id,account_id,entry_source,transaction_date,transaction_type,counterparty,counterparty_id,description,credit,reference_no,created_by_user_id,created_by_name) VALUES('TEHRAN','','tehran','1405/07/21','payment','متن قدیم','P','پرداخت قدیمی',1200,'OLD-DOC','TEST','TEST')");
 const h=await api();const prior=db.prepare("SELECT * FROM finance_transactions WHERE id='TEHRAN'").get();const masters=JSON.stringify(db.prepare('SELECT * FROM finance_counterparties').all());
 let res=await post(h,{action:'save-tehran-payment',transactionDate:'1405/07/21',description:'پرداخت تازه',counterparty:'نام آزاد جدید',counterpartyId:'MISSING',credit:99,direction:'credit'});
 assert.equal(res.status,200,await res.clone().text());const created=db.prepare("SELECT * FROM finance_transactions WHERE description='پرداخت تازه'").get();assert.equal(created.counterparty,'نام آزاد جدید');assert.equal(created.counterparty_id,null);
 const old=(await get(h)).tehranPayments.find(r=>r.id==='TEHRAN');res=await post(h,{action:'update-tehran-payment',id:'TEHRAN',expectedRevision:old.revision,transactionDate:old.transactionDate,description:old.description,counterparty:'نام اصلاحی آزاد',credit:1200,direction:'credit',referenceNo:old.referenceNo});
 assert.equal(res.status,200,await res.clone().text());const saved=db.prepare("SELECT * FROM finance_transactions WHERE id='TEHRAN'").get();assert.equal(saved.counterparty,'نام اصلاحی آزاد');assert.equal(saved.counterparty_id,null);for(const key of ['id','credit','reference_no','transaction_date','description','created_by_user_id','created_by_name'])assert.equal(saved[key],prior[key]);
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM finance_counterparties').all()),masters);const audit=db.prepare("SELECT * FROM audit_events WHERE action='update_transaction' AND entity_id='TEHRAN'").get();assert.equal(JSON.parse(audit.before_data).counterparty_id,'P');assert.equal(JSON.parse(audit.after_data).counterparty_id,null);
 assert.equal((await post(h,{action:'update-tehran-payment',id:'TEHRAN',expectedRevision:old.revision,transactionDate:old.transactionDate,description:old.description,counterparty:'کهنه',credit:1200,direction:'credit'})).status,409);
 assert.equal((await post(h,{action:'save-tehran-payment',transactionDate:'1405/07/21',description:'بدون نام',counterpartyId:'P',credit:100,direction:'credit'})).status,400);
});

test('eix petty receipts and payments keep arbitrary text and ignore reference IDs without master writes',async()=>{
 setup();const h=await api();const masters=JSON.stringify(db.prepare('SELECT * FROM finance_counterparties').all());
 for(const [direction,name,id] of [['debit','نام کاملاً جدید بدون مرجع','MISSING'],['credit','علي شرکت ۱۲۳','']]){
  const response=await post(h,{action:'save-transaction',accountId:'A',transactionDate:'1405/07/21',description:'FREE-'+direction,counterparty:name,counterpartyId:id,debit:direction==='debit'?1234567:0,credit:direction==='credit'?7654321:0,direction,referenceNo:'DOC-UNCHANGED'});
  assert.equal(response.status,200,await response.clone().text());
  const row=db.prepare('SELECT * FROM finance_transactions WHERE description=?').get('FREE-'+direction);
  assert.equal(row.counterparty,name);assert.equal(row.counterparty_id,null);assert.equal(row.reference_no,'DOC-UNCHANGED');
  assert.equal(row[direction==='debit'?'debit':'credit'],direction==='debit'?1234567:7654321);
 }
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM finance_counterparties').all()),masters);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,3);
});

test('eix petty edit without a supplied counterparty preserves the previous text while detaching its link',async()=>{
 setup();db.exec("INSERT INTO finance_counterparties(id,name,name_key,kind,canonical_id,created_by_user_id,created_by_name) VALUES('P','مرجع','مرجع','other','P','TEST','TEST');UPDATE finance_transactions SET counterparty='متن ثبت قبلی',counterparty_id='P' WHERE id='T'");
 const h=await api(),row=(await get(h)).transactions[0];
 const response=await post(h,{action:'update-transaction',id:'T',expectedRevision:row.revision,accountId:'A',transactionDate:row.transactionDate,description:row.description,credit:1200,direction:'credit'});
 assert.equal(response.status,200,await response.clone().text());const saved=db.prepare("SELECT counterparty,counterparty_id FROM finance_transactions WHERE id='T'").get();
 assert.equal(saved.counterparty,'متن ثبت قبلی');assert.equal(saved.counterparty_id,null);
});

test('eix account type change before atomic write cannot apply petty name policy to a bank account',async()=>{
 setup();const h=await api();await get(h);const original=db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n;
 beforeBatch=()=>db.exec("UPDATE finance_accounts SET account_type='bank' WHERE id='A'");
 const response=await post(h,{action:'save-transaction',accountId:'A',transactionDate:'1405/07/21',description:'RACE',counterparty:'نام آزاد',credit:100,direction:'credit'});
 assert.equal(response.status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,original);assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_events').get().n,0);
});

test('eix editing a linked petty row changes only requested text and link with CAS and full audit; GET never cleans up',async()=>{
 setup();db.exec("INSERT INTO finance_counterparties(id,name,name_key,kind,canonical_id,created_by_user_id,created_by_name) VALUES('P','نام مرجع','نام مرجع','other','P','TEST','TEST');UPDATE finance_transactions SET counterparty='متن قدیمی',counterparty_id='P',reference_no='ORIGINAL-DOC' WHERE id='T'");
 const h=await api();const original=db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get();
 const masters=JSON.stringify(db.prepare('SELECT * FROM finance_counterparties').all());const row=(await get(h)).transactions[0];
 assert.deepEqual(db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get(),original);
 const payload={action:'update-transaction',id:'T',expectedRevision:row.revision,accountId:'A',transactionDate:row.transactionDate,description:row.description,counterparty:'هر نام دلخواه جدید',counterpartyId:'P',referenceNo:row.referenceNo,debit:0,credit:1200,direction:'credit'};
 const response=await post(h,payload);assert.equal(response.status,200,await response.clone().text());
 const saved=db.prepare("SELECT * FROM finance_transactions WHERE id='T'").get();assert.equal(saved.counterparty,'هر نام دلخواه جدید');assert.equal(saved.counterparty_id,null);
 for(const field of ['id','account_id','debit','credit','reference_no','created_at','created_by_name','created_by_user_id'])assert.equal(saved[field],original[field]);
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM finance_counterparties').all()),masters);
 const audit=db.prepare("SELECT * FROM audit_events WHERE action='update_transaction'").get();assert.equal(JSON.parse(audit.before_data).counterparty_id,'P');assert.equal(JSON.parse(audit.after_data).counterparty_id,null);assert.equal(audit.created_by_user_id,'TEST');
 assert.equal((await post(h,payload)).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,1);
});
