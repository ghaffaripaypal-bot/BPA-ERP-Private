import {explicitFinancePayload} from './fixtures/finance-payload.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,canEdit=true,beforeBatch;
const adapter={prepare(sql){let args=[];return{sql,bind(...a){args=a;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},run(){return /^(SELECT|PRAGMA)/.test(sql.trim())?{results:db.prepare(sql).all(...args),meta:{changes:0}}:{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){if(beforeBatch&&ss.some(s=>s.sql.startsWith('UPDATE finance_transactions SET invoice_received'))){const fn=beforeBatch;beforeBatch=null;fn();}db.exec('BEGIN');try{const r=ss.map(s=>s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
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
test('invoice delivery flag persists independently, can be unchecked and does not alter amounts or balance',async()=>{
 setup();const h=await api();let d=await get(h),t=d.transactions[0];assert.equal(t.invoiceReceived,false);
 const before=db.prepare('SELECT * FROM finance_transactions WHERE id=?').get('T');
 let r=await post(h,{action:'set-invoice-received',id:t.id,expectedRevision:t.revision,invoiceReceived:true,credit:999999});assert.equal(r.status,200,await r.clone().text());d=await r.json();t=d.transactions[0];assert.equal(t.invoiceReceived,true);assert.equal(t.isOfficialInvoice,true);assert.equal(d.accounts[0].balance,8800);
 const after=db.prepare('SELECT * FROM finance_transactions WHERE id=?').get('T');assert.deepEqual({...after,invoice_received:0},{...before});
 r=await post(h,{action:'set-invoice-received',id:t.id,expectedRevision:t.revision,invoiceReceived:false});assert.equal(r.status,200);assert.equal((await r.json()).transactions[0].invoiceReceived,false);
 const audits=db.prepare("SELECT before_data,after_data FROM audit_events WHERE action='set_invoice_received' ORDER BY rowid").all();assert.equal(audits.length,2);assert.equal(JSON.parse(audits[0].after_data).invoice_received,1);
});
test('delivery tracking rejects no-edit roles, stale revisions, invalid flags and Tehran rows',async()=>{
 setup();const h=await api(),t=(await get(h)).transactions[0],p={action:'set-invoice-received',id:'T',expectedRevision:t.revision,invoiceReceived:true};
 canEdit=false;assert.equal((await post(h,p)).status,403);canEdit=true;
 assert.equal((await post(h,{...p,expectedRevision:'old'})).status,409);
 for(const invoiceReceived of ['true',1,null,undefined])assert.equal((await post(h,{...p,invoiceReceived})).status,400);
 db.exec("UPDATE finance_transactions SET entry_source='tehran' WHERE id='T'");assert.equal((await post(h,p)).status,400);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='set_invoice_received'").get().n,0);
});
test('normal transaction edits preserve the flag and concurrent edits cannot overwrite delivery tracking',async()=>{
 setup();const h=await api();let t=(await get(h)).transactions[0];let r=await post(h,{action:'set-invoice-received',id:'T',expectedRevision:t.revision,invoiceReceived:true});assert.equal(r.status,200);t=(await r.json()).transactions[0];
 r=await post(h,{...t,action:'update-transaction',expectedRevision:t.revision,transactionDate:'1405/07/22',reason:'date correction',invoiceReceived:undefined});assert.equal(r.status,200,await r.clone().text());t=(await r.json()).transactions[0];assert.equal(t.invoiceReceived,true);
 beforeBatch=()=>db.exec("UPDATE finance_transactions SET description='CONCURRENT' WHERE id='T'");
 r=await post(h,{action:'set-invoice-received',id:'T',expectedRevision:t.revision,invoiceReceived:false});assert.equal(r.status,409);assert.equal(db.prepare("SELECT invoice_received FROM finance_transactions WHERE id='T'").get().invoice_received,1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='set_invoice_received'").get().n,1);
});
