import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {prepareBackupRestore} from '../app/lib/backup-restore-plan.mjs';
const names=['purchase_requests','purchase_request_sources','purchase_shortage_claims'];
const snapshot=data=>({system:'BPA ERP',format:'bpa-backup-v1',tables:Object.keys(data),data});
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE purchase_requests(id TEXT PRIMARY KEY,status TEXT,items TEXT DEFAULT '[]');CREATE TABLE purchase_request_sources(request_id TEXT PRIMARY KEY REFERENCES purchase_requests(id),source_type TEXT);CREATE TABLE purchase_shortage_claims(request_id TEXT REFERENCES purchase_request_sources(request_id),line_id TEXT,order_id TEXT,catalog_item_id TEXT,unit TEXT,bom_revision_id TEXT,expected_shortage REAL CHECK(expected_shortage>0),read_revision INTEGER,active INTEGER CHECK(active IN(0,1)),PRIMARY KEY(request_id,line_id,order_id));CREATE UNIQUE INDEX open_claim ON purchase_shortage_claims(catalog_item_id,unit,order_id) WHERE active=1;INSERT INTO purchase_requests VALUES('R','pending','[]'),('legacy','pending','[]');INSERT INTO purchase_request_sources VALUES('R','production_shortage');INSERT INTO purchase_shortage_claims VALUES('R','L','O','C','u','B',2,1,1);CREATE TABLE unrelated(id TEXT);INSERT INTO unrelated VALUES('before');`);
 db.prepare("UPDATE purchase_requests SET items=? WHERE id='R'").run(JSON.stringify([{lineId:'L',catalogItemId:'C',unit:'u',sourceType:'production_shortage',workOrderIds:['O'],expectedShortage:2,readRevision:1}]));
 const d1={prepare(sql){let args=[];return {sql,bind(...values){args=values;return this;},async all(){return {results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},async run(){return /^(SELECT|WITH|PRAGMA)/i.test(sql.trim())?{results:db.prepare(sql).all(...args)}:{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){db.exec('BEGIN');try{const result=[];for(const s of ss)result.push(await s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,d1,snap:(tables=names)=>snapshot(Object.fromEntries(tables.map(n=>[n,db.prepare('SELECT * FROM '+n).all()])))};
}
test('legacy purchase backup clears newer sources and claims atomically and preserves unlinked requests',async()=>{
 const {db,d1,snap}=fixture();const target=snapshot({purchase_requests:[{id:'R',status:'received',items:'[]'},{id:'legacy',status:'pending',items:'[]'}]});
 await d1.batch((await prepareBackupRestore(d1,target,snap(),names)).statements);
 assert.equal(db.prepare('SELECT count(*) n FROM purchase_shortage_claims').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM purchase_request_sources').get().n,0);assert.equal(db.prepare("SELECT status FROM purchase_requests WHERE id='legacy'").get().status,'pending');
});
test('partial purchase restore is refused even without foreign-key enforcement; unrelated restore preserves claims',async()=>{
 const {db,d1,snap}=fixture();db.exec('PRAGMA foreign_keys=OFF');
 for(const subset of [[names[0]],[names[1]],[names[2]],[names[0],names[1]]])await assert.rejects(()=>prepareBackupRestore(d1,snap(subset),snap(subset),subset),/خرید/);
 await d1.batch((await prepareBackupRestore(d1,snapshot({unrelated:[{id:'after'}]}),snap(['unrelated']),['unrelated'])).statements);assert.equal(db.prepare('SELECT active FROM purchase_shortage_claims').get().active,1);
});
test('restore rejects orphan sources or claims before mutation and does not accept only one missing additive table',async()=>{
 const {db,d1,snap}=fixture();for(const name of [names[1],names[2]]){const target=snap();target.data[name][0].request_id='missing';await assert.rejects(()=>prepareBackupRestore(d1,target,snap(),names),/پشتیبان/);}
 const target=snap();delete target.data.purchase_shortage_claims;target.tables=target.tables.filter(n=>n!==names[2]);await assert.rejects(()=>prepareBackupRestore(d1,target,snap(),names));assert.equal(db.prepare('SELECT active FROM purchase_shortage_claims').get().active,1);
});
test('restore failure and concurrent claim changes preserve complete current group',async()=>{
 const {db,d1,snap}=fixture();const current=snap(),target=snap();target.data.purchase_requests[0].status='approved';db.exec("CREATE TRIGGER restore_fail BEFORE INSERT ON purchase_shortage_claims BEGIN SELECT RAISE(ABORT,'injected_restore');END");
 await assert.rejects(async()=>d1.batch((await prepareBackupRestore(d1,target,current,names)).statements),/injected_restore/);assert.equal(db.prepare("SELECT status FROM purchase_requests WHERE id='R'").get().status,'pending');
 db.exec('DROP TRIGGER restore_fail');const plan=await prepareBackupRestore(d1,snapshot({purchase_requests:current.data.purchase_requests.map(r=>({...r,items:'[]'}))}),current,names);db.exec('UPDATE purchase_shortage_claims SET read_revision=2');await assert.rejects(()=>d1.batch(plan.statements));assert.equal(db.prepare('SELECT read_revision FROM purchase_shortage_claims').get().read_revision,2);
});
const mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
test('maintenance backup includes purchase group and failed reset rolls all three back',async()=>{
 const {db,d1}=fixture();globalThis.__purchaseReset={d1};let source=readFileSync(new URL('../app/api/admin/system-maintenance/route.ts',import.meta.url),'utf8').replace('"../../../lib/maintenance-reset-snapshot.mjs"',JSON.stringify(new URL('../app/lib/maintenance-reset-snapshot.mjs',import.meta.url).href))
 .replace('"../../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__purchaseReset.d1;')))
 .replace('"../../../../db/auth"',JSON.stringify(mod("export const requireSessionUser=async()=>({id:'TEST',displayName:'TEST'});export const hasRolePermission=async()=>true;")))
 .replace('"../../../../db/audit"',JSON.stringify(mod('export const ensureAuditSchema=async()=>{};export const prepareAudit=d1=>d1.prepare("SELECT 1");')))
 .replace('"../../../lib/monthly-plan-policy.mjs"',JSON.stringify(mod('export const canReadMonthlyPlan=()=>true;export const canManageMonthlyPlan=()=>true;')));
 const api=await import(mod(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
 const backup=await(await api.GET(new Request('http://test.invalid/?action=backup'))).json();assert.equal(backup.backup.data.purchase_shortage_claims?.length,1);assert.equal(backup.backup.data.purchase_request_sources?.length,1);
 const post=()=>api.POST(new Request('http://test.invalid/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmation:'شروع واقعی BPA',resetToken:backup.resetToken})}));
 db.exec("CREATE TRIGGER fail_reset BEFORE DELETE ON purchase_requests BEGIN SELECT RAISE(ABORT,'injected');END");assert.equal((await post()).status,500);for(const n of names)assert.ok(db.prepare('SELECT count(*) n FROM '+n).get().n>0);
 db.exec('DROP TRIGGER fail_reset');assert.equal((await post()).status,200);for(const n of names)assert.equal(db.prepare('SELECT count(*) n FROM '+n).get().n,0);
});
test('combined legacy finance and purchase snapshot accepts both additive differences',async()=>{
 const {db,d1,snap}=fixture();db.exec("CREATE TABLE finance_transactions(id TEXT PRIMARY KEY);CREATE TABLE finance_transaction_cancellations(transaction_id TEXT PRIMARY KEY);INSERT INTO finance_transactions VALUES('F');INSERT INTO finance_transaction_cancellations VALUES('F')");
 const allowed=[...names,'finance_transactions','finance_transaction_cancellations'],current=snap(allowed),target=snapshot({purchase_requests:current.data.purchase_requests.map(r=>({...r,items:'[]'})),finance_transactions:current.data.finance_transactions});
 await d1.batch((await prepareBackupRestore(d1,target,current,allowed)).statements);for(const n of ['purchase_shortage_claims','purchase_request_sources','finance_transaction_cancellations'])assert.equal(db.prepare('SELECT count(*) n FROM '+n).get().n,0);
});

test('linked originals cannot masquerade as legacy or restore without source claims',async()=>{
 const {db,d1,snap}=fixture();
 for(const items of [JSON.stringify([{sourceType:'production_shortage',workOrderIds:['O']}]),JSON.stringify([{workOrderIds:['O']}])]){
  const target=snapshot({purchase_requests:snap().data.purchase_requests});target.data.purchase_requests[0].items=items;
  await assert.rejects(()=>prepareBackupRestore(d1,target,snap(),names),/خرید/);
  const full=snap();full.data.purchase_requests[0].items=items;full.data.purchase_request_sources=[];full.data.purchase_shortage_claims=[];
  await assert.rejects(()=>prepareBackupRestore(d1,full,snap(),names),/خرید/);
 }
 const noClaims=snap();noClaims.data.purchase_shortage_claims=[];await assert.rejects(()=>prepareBackupRestore(d1,noClaims,snap(),names),/خرید/);
 assert.equal(db.prepare('SELECT active FROM purchase_shortage_claims').get().active,1);assert.equal(db.prepare("SELECT items FROM purchase_requests WHERE id='R'").get().items,snap().data.purchase_requests.find(r=>r.id==='R').items);
});

test('restore requires exact item/order claims and lifecycle activity without reconstructing metadata',async()=>{
 const {db,d1,snap}=fixture();
 for(const mutate of [
  t=>t.data.purchase_shortage_claims[0].line_id='other',
  t=>t.data.purchase_shortage_claims[0].catalog_item_id='other',
  t=>t.data.purchase_shortage_claims[0].unit='other',
  t=>t.data.purchase_shortage_claims[0].order_id='other',
  t=>t.data.purchase_shortage_claims[0].active=0,
  t=>t.data.purchase_shortage_claims.push({...t.data.purchase_shortage_claims[0],order_id:'extra'}),
  t=>t.data.purchase_requests.find(r=>r.id==='R').status='unknown',
  t=>t.data.purchase_shortage_claims[0].read_revision=2,
  t=>t.data.purchase_shortage_claims[0].expected_shortage=1,
  t=>{const row=t.data.purchase_requests.find(r=>r.id==='R');row.status='received';},
  t=>{const row=t.data.purchase_requests.find(r=>r.id==='R');const items=JSON.parse(row.items);items[0].workOrderIds.push('O2');row.items=JSON.stringify(items);}
 ]){const target=snap();mutate(target);await assert.rejects(()=>prepareBackupRestore(d1,target,snap(),names),/خرید/);}
 for(const status of ['pending','under_review','approved','purchasing','purchased','rejected','received']){
  const target=snap();target.data.purchase_requests.find(r=>r.id==='R').status=status;target.data.purchase_shortage_claims[0].active=['rejected','received'].includes(status)?0:1;
  await d1.batch((await prepareBackupRestore(d1,target,snap(),names)).statements);
 }
 assert.equal(db.prepare('SELECT active FROM purchase_shortage_claims').get().active,0);
});

test('malformed or non-array purchase items cannot establish legacy absence or clear current claims',async()=>{
 const {d1,snap}=fixture();const before=snap();
 for(const items of ['[{"sourceType":"production_shortage"','{','null','{}','"text"','1','true','']){
  for(const full of [false,true]){
   const target=full?snap():snapshot({purchase_requests:structuredClone(before.data.purchase_requests)});
   target.data.purchase_requests.find(row=>row.id==='R').items=items;
   if(full){target.data.purchase_request_sources=[];target.data.purchase_shortage_claims=[];}
   await assert.rejects(async()=>d1.batch((await prepareBackupRestore(d1,target,snap(),names)).statements),/خرید/);
   assert.deepEqual(snap(),before);
  }
 }
 const legacy=snapshot({purchase_requests:before.data.purchase_requests.map(row=>({...row,items:'[]'}))});
 await d1.batch((await prepareBackupRestore(d1,legacy,snap(),names)).statements);
 assert.equal(snap().data.purchase_shortage_claims.length,0);assert.equal(snap().data.purchase_request_sources.length,0);
 assert.equal(JSON.stringify(snap().data.purchase_requests),JSON.stringify(legacy.data.purchase_requests));
});

test('a cancelled linked purchase restores only with inactive claims',async t=>{
 const {db,d1,snap}=fixture();t.after(()=>db.close());
 const target=snap();
 target.data.purchase_requests.find(row=>row.id==='R').status='cancelled';
 await assert.rejects(()=>prepareBackupRestore(d1,target,snap(),names),/خرید/);
 target.data.purchase_shortage_claims[0].active=0;
 await d1.batch((await prepareBackupRestore(d1,target,snap(),names)).statements);
 assert.equal(db.prepare("SELECT status FROM purchase_requests WHERE id='R'").get().status,'cancelled');
 assert.equal(db.prepare('SELECT active FROM purchase_shortage_claims').get().active,0);
});
