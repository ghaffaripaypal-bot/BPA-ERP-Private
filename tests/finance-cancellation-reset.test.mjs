import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
test('privileged reset backup includes sidecar and reset rolls both finance tables back on failure',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE finance_transactions(id TEXT PRIMARY KEY);CREATE TABLE finance_transaction_cancellations(transaction_id TEXT PRIMARY KEY);INSERT INTO finance_transactions VALUES('T');INSERT INTO finance_transaction_cancellations VALUES('T')");
 let beforeReset;
 const d1={prepare(sql){let args=[];return{sql,bind(...a){args=a;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},async run(){return{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){if(beforeReset&&ss.some(st=>st.sql.startsWith('UPDATE maintenance_reset_tokens SET used_at'))){const run=beforeReset;beforeReset=null;run();}db.exec('BEGIN');try{const r=[];for(const s of ss)r.push(await s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
 globalThis.__financeReset={d1};
 let source=readFileSync(new URL('../app/api/admin/system-maintenance/route.ts',import.meta.url),'utf8').replace('"../../../lib/maintenance-reset-snapshot.mjs"',JSON.stringify(new URL('../app/lib/maintenance-reset-snapshot.mjs',import.meta.url).href))
 .replace('"../../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__financeReset.d1;')))
 .replace('"../../../../db/auth"',JSON.stringify(mod("export const requireSessionUser=async()=>({id:'TEST',displayName:'TEST'});export const hasRolePermission=async()=>true;")))
 .replace('"../../../../db/audit"',JSON.stringify(mod('export const ensureAuditSchema=async()=>{};export const prepareAudit=d1=>d1.prepare("SELECT 1");')))
 .replace('"../../../lib/monthly-plan-policy.mjs"',JSON.stringify(mod('export const canReadMonthlyPlan=()=>true;export const canManageMonthlyPlan=()=>true;')));
 const api=await import(mod(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
 const backupNow=async()=>await(await api.GET(new Request('http://test.invalid/api/admin/system-maintenance?action=backup'))).json();
 let backup=await backupNow();assert.equal(backup.backup.data.finance_transaction_cancellations.length,1);
 const post=()=>api.POST(new Request('http://test.invalid/api/admin/system-maintenance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmation:'شروع واقعی BPA',resetToken:backup.resetToken})}));
 beforeReset=()=>db.exec("UPDATE finance_transactions SET id='newer' WHERE id='T'");
 assert.equal((await post()).status,409);assert.equal(db.prepare('SELECT id FROM finance_transactions').get().id,'newer');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transaction_cancellations').get().n,1);
 backup=await backupNow();
 db.exec("CREATE TRIGGER fail_reset BEFORE DELETE ON finance_transactions BEGIN SELECT RAISE(ABORT,'injected'); END");assert.equal((await post()).status,500);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transaction_cancellations').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,1);
 db.exec('DROP TRIGGER fail_reset');assert.equal((await post()).status,200);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transaction_cancellations').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,0);
});
