import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
import {prepareBackupRestore,BackupValidationError} from '../app/lib/backup-restore-plan.mjs';
import {saveLeaveEntitlement,prepareLeaveAllocation} from '../app/lib/leave-entitlement.mjs';

const root=new URL('../',import.meta.url),url=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
let source=readFileSync(new URL('db/backups.ts',root),'utf8');
for(const p of ['../app/lib/full-backup-health.mjs','../deployment/node-host/full-backup-runs.mjs'])source=source.replace(`'${p}'`,JSON.stringify(new URL(p,new URL('db/backups.ts',root)).href));
const engine=await import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const sidecars=['personnel_leave_entitlements','personnel_leave_allocations','attendance_manual_requests','attendance_manual_audit'];
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec(`CREATE TABLE attendance_records(id TEXT PRIMARY KEY NOT NULL,personnel_id TEXT NOT NULL DEFAULT '',personnel_name TEXT NOT NULL DEFAULT '',device_code TEXT NOT NULL DEFAULT '',work_date TEXT NOT NULL,weekday TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT '',first_in TEXT NOT NULL DEFAULT '',last_out TEXT NOT NULL DEFAULT '',worked_minutes INTEGER NOT NULL DEFAULT 0,overtime_minutes INTEGER NOT NULL DEFAULT 0,undertime_minutes INTEGER NOT NULL DEFAULT 0,delay_minutes INTEGER NOT NULL DEFAULT 0,early_leave_minutes INTEGER NOT NULL DEFAULT 0,hourly_leave_minutes INTEGER NOT NULL DEFAULT 0,source_file TEXT NOT NULL DEFAULT '',created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(device_code,work_date));INSERT INTO personnel(id,personnel_no,full_name) VALUES('P','LOCAL-TEST','آزمایشی محلی')`);
 const d1={prepare(sql){let args=[];return{sql,bind(...v){args=v;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},async run(){return /^\s*(SELECT|WITH|PRAGMA)/i.test(sql)?{results:db.prepare(sql).all(...args)}:{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(statements){db.exec('BEGIN');try{const out=[];for(const s of statements)out.push(await s.run());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 return{db,d1,snapshot:()=>engine.createBackupSnapshot(d1,'synthetic-local-only')};
}
function omit(snapshot,names){const target=structuredClone(snapshot);target.tables=target.tables.filter(n=>!names.includes(n));for(const n of names)delete target.data[n];return target;}
async function entitlement(f){await saveLeaveEntitlement(f.d1,{id:'usr-milad-zamani',displayName:'آزمایشی'},{personnelId:'P',effectiveFrom:'1405/07/01',openingMinutes:60,annualMinutes:0,carryMinutes:0,expectedRevision:0});}
async function allocatedLeave(f){
 const row={id:'L',personnelId:'P',personnelName:'آزمایشی محلی',leaveCategory:'annual',leaveType:'hourly',leaveDate:'1405/07/02',leaveEndDate:'1405/07/02',durationDays:1,coveredDates:'["1405/07/02"]',startTime:'08:00',endTime:'10:00',minutes:120,notes:'',status:'registered'};
 const plan=await prepareLeaveAllocation(f.d1,{after:row});
 await f.d1.batch([...plan.fences,f.d1.prepare(`INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_category,leave_type,leave_date,leave_end_date,covered_dates,start_time,end_time,minutes,created_by_user_id,created_by_name) VALUES('L','P','آزمایشی محلی','annual','hourly','1405/07/02','1405/07/02','["1405/07/02"]','08:00','10:00',120,'TEST','TEST')`),...plan.statements,f.d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) VALUES('AUD-L','payroll','save_leave','personnel_leave','L','synthetic local leave',?,'TEST','TEST')`).bind(JSON.stringify({...row,allocation:plan.allocation}))]);
}
function manual(f,{approved=false}={}){
 const proposal={kind:'manual',personnelId:'P',workDate:'1405/07/20',firstIn:'07:00',lastOut:'17:00',workedMinutes:600,reason:'forgot',notes:'محلی',sourceId:''};
 f.db.prepare(`INSERT INTO attendance_manual_requests(id,kind,personnel_id,personnel_name,work_date,first_in,last_out,worked_minutes,reason,notes,original_data,created_by,created_by_name) VALUES('M','manual','P','آزمایشی محلی','1405/07/20','07:00','17:00',600,'forgot','محلی','null','TEST','TEST')`).run();
 f.db.prepare(`INSERT INTO attendance_manual_audit(id,request_id,action,before_data,after_data,actor_id,actor_name) VALUES('A-REQUEST','M','requested','null',?,'TEST','TEST')`).run(JSON.stringify(proposal));
 if(approved){
  const after={id:'MATATT-M',personnel_id:'P',work_date:'1405/07/20',first_in:'07:00',last_out:'17:00',worked_minutes:600,source_file:'manual-attendance:M'};
  f.db.exec(`INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,first_in,last_out,worked_minutes,source_file,created_by_user_id,created_by_name) VALUES('MATATT-M','P','آزمایشی محلی','manual:P','1405/07/20','07:00','17:00',600,'manual-attendance:M','REVIEW','REVIEW');UPDATE attendance_manual_requests SET status='approved',revision=1,attendance_id='MATATT-M',reviewed_by='REVIEW',reviewed_by_name='REVIEW',reviewed_at='2026-10-29 12:00:00' WHERE id='M'`);
  f.db.prepare(`INSERT INTO attendance_manual_audit(id,request_id,action,before_data,after_data,actor_id,actor_name) VALUES('A-APPROVE','M','approved','null',?,'REVIEW','REVIEW')`).run(JSON.stringify(after));
 }
}

test('complete pre114 portable snapshot clears current entitlement sidecars atomically without inventing balances or retaining present values',async()=>{
 const f=fixture();try{const old=omit(await f.snapshot(),sidecars);old.exportedAt='2020-01-01T00:00:00Z';await entitlement(f);await allocatedLeave(f);const auditBefore=f.db.prepare('SELECT * FROM audit_events').all(),current=await f.snapshot();
 const plan=await prepareBackupRestore(f.d1,old,current,current.tables);await f.d1.batch(plan.statements);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM personnel_leave_entitlements').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM personnel_leave_allocations').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM personnel_leaves').get().n,0);assert.deepEqual(f.db.prepare('SELECT * FROM audit_events').all(),auditBefore);assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{f.db.close();}
});
test('new complete portable snapshot roundtrips immutable pending and approved manual evidence while unrelated personnel changes',async()=>{
 for(const approved of [false,true]){const f=fixture();try{manual(f,{approved});await entitlement(f);await allocatedLeave(f);const current=await f.snapshot(),target=structuredClone(current);target.data.personnel[0].full_name='نام بازیابی‌شده';const before=f.db.prepare('SELECT * FROM attendance_manual_audit ORDER BY id').all();const plan=await prepareBackupRestore(f.d1,target,current,current.tables);await f.d1.batch(plan.statements);assert.deepEqual(f.db.prepare('SELECT * FROM attendance_manual_audit ORDER BY id').all(),before);assert.equal(f.db.prepare('SELECT full_name FROM personnel').get().full_name,'نام بازیابی‌شده');assert.throws(()=>f.db.exec('DELETE FROM attendance_manual_audit'),/immutable/);assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[]);}finally{f.db.close();}}
});
test('old snapshot cannot erase or silently retain current immutable manual requests and decisions',async()=>{
 const f=fixture();try{const old=omit(await f.snapshot(),sidecars);old.exportedAt='2020-01-01T00:00:00Z';manual(f,{approved:true});const current=await f.snapshot();await assert.rejects(()=>prepareBackupRestore(f.d1,old,current,current.tables),/تردد.*(?:تخصصی|بازگردان|حذف|عقب)|دستی/);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM attendance_records').get().n,1);}finally{f.db.close();}
});
test('lost sidecars, partial tables, and incoherent restore selections are rejected before changes',async()=>{
 const f=fixture();try{await entitlement(f);await allocatedLeave(f);const current=await f.snapshot();for(const name of sidecars)await assert.rejects(()=>prepareBackupRestore(f.d1,omit(current,[name]),current,current.tables),BackupValidationError);
 const stripped=omit(current,sidecars);stripped.exportedAt='2099-01-01T00:00:00Z';await assert.rejects(()=>prepareBackupRestore(f.d1,stripped,current,current.tables),/ممیزی|ناقص/);
 for(const selected of [['personnel'],['personnel_leaves','personnel_leave_allocations'],['attendance_records'],['attendance_manual_requests','attendance_manual_audit']]){const partial={...current,tables:selected,data:Object.fromEntries(selected.map(n=>[n,current.data[n]]))};await assert.rejects(()=>prepareBackupRestore(f.d1,partial,partial,selected),/یکپارچه|تردد|مرخصی/);}
 assert.equal(f.db.prepare('SELECT unpaid_minutes FROM personnel_leave_allocations').get().unpaid_minutes,60);
 }finally{f.db.close();}
});
test('restored entitlement and allocation must retain audited amounts and original leave identity without reclassification',async()=>{
 const f=fixture();try{await entitlement(f);await allocatedLeave(f);const current=await f.snapshot();for(const change of [t=>t.data.personnel_leave_entitlements[0].opening_minutes=999,t=>t.data.personnel_leave_allocations[0].unpaid_minutes=0,t=>t.data.personnel_leave_allocations[0].portions='[]',t=>t.data.personnel_leave_allocations[0].personnel_id='MISSING',t=>t.data.personnel_leaves[0].minutes=999,t=>t.data.personnel_leave_allocations=[],t=>{t.data.personnel_leave_allocations=[];t.data.personnel_leaves[0].leave_category='incentive';}]){const target=structuredClone(current);change(target);await assert.rejects(()=>prepareBackupRestore(f.d1,target,current,current.tables),/مرخصی|ممیزی|تخصیص/);}assert.equal(f.db.prepare('SELECT unpaid_minutes FROM personnel_leave_allocations').get().unpaid_minutes,60);}finally{f.db.close();}
});
test('manual source, approval history and approved canonical attendance cannot be detached or fabricated',async()=>{
 const f=fixture();try{manual(f,{approved:true});const current=await f.snapshot();for(const change of [t=>t.data.attendance_manual_audit=[],t=>t.data.attendance_manual_requests[0].reviewed_by='FORGED',t=>t.data.attendance_records[0].worked_minutes=601,t=>t.data.attendance_manual_requests[0].original_data='{}',t=>t.data.attendance_manual_audit.push({...t.data.attendance_manual_audit[0]})]){const target=structuredClone(current);change(target);await assert.rejects(()=>prepareBackupRestore(f.d1,target,current,current.tables),/تردد|دستی|ممیزی/);}assert.equal(f.db.prepare('SELECT worked_minutes FROM attendance_records').get().worked_minutes,600);}finally{f.db.close();}
});
test('portable export includes all HR originals and sidecars but still excludes protected users and audit events',async()=>{
 const f=fixture();try{manual(f,{approved:true});await entitlement(f);const snapshot=await f.snapshot();assert.ok(sidecars.every(n=>snapshot.tables.includes(n)&&Array.isArray(snapshot.data[n])));assert.ok(!snapshot.tables.includes('audit_events'));assert.ok(!snapshot.tables.includes('factory_users'));assert.equal(snapshot.data.attendance_manual_audit.length,2);assert.equal(snapshot.data.personnel_leave_entitlements.length,1);}finally{f.db.close();}
});
test('a complete manual archive can append its audited evidence into an empty destination without removing immutable triggers',async()=>{
 const source=fixture(),destination=fixture();try{manual(source,{approved:true});const target=await source.snapshot(),current=await destination.snapshot();const plan=await prepareBackupRestore(destination.d1,target,current,current.tables);await destination.d1.batch(plan.statements);assert.equal(destination.db.prepare('SELECT COUNT(*) n FROM attendance_manual_audit').get().n,2);assert.equal(destination.db.prepare('SELECT worked_minutes FROM attendance_records').get().worked_minutes,600);assert.throws(()=>destination.db.exec('DELETE FROM attendance_manual_requests'),/immutable/);}finally{source.db.close();destination.db.close();}
});
test('malformed partial original and empty creator fail even when imported into an empty destination',async()=>{
 const source=fixture(),destination=fixture();try{manual(source,{approved:true});const original=await source.snapshot(),current=await destination.snapshot();
 for(const mutate of [t=>{t.data.attendance_manual_requests[0].created_by='';t.data.attendance_manual_audit.find(a=>a.action==='requested').actor_id='';},t=>{const r=t.data.attendance_manual_requests[0];r.kind='device-correction';r.source_id=r.attendance_id;const before={id:r.source_id,personnel_id:r.personnel_id,work_date:r.work_date};r.original_data=JSON.stringify(before);for(const a of t.data.attendance_manual_audit){a.before_data=r.original_data;if(a.action==='requested'){const proposal=JSON.parse(a.after_data);proposal.kind=r.kind;proposal.sourceId=r.source_id;a.after_data=JSON.stringify(proposal);}else a.after_data=JSON.stringify({...before,first_in:r.first_in,last_out:r.last_out,worked_minutes:r.worked_minutes});}}]){const target=structuredClone(original);mutate(target);await assert.rejects(()=>prepareBackupRestore(destination.d1,target,current,current.tables),/تردد|دستی/);}
 }finally{source.db.close();destination.db.close();}
});
test('unknown-basis old allocation stays unknown after later manual entitlement and same-version restore',async()=>{
 const f=fixture();try{await allocatedLeave(f);await entitlement(f);const current=await f.snapshot();await f.d1.batch((await prepareBackupRestore(f.d1,current,current,current.tables)).statements);const row=f.db.prepare('SELECT * FROM personnel_leave_allocations').get();assert.equal(row.known_basis,0);assert.equal(row.annual_minutes,null);assert.equal(row.unpaid_minutes,null);assert.equal(row.portions,'[]');}finally{f.db.close();}
});
test('a concurrent manual decision after preflight is rejected by existing transaction guards without replacing attendance',async()=>{
 const f=fixture();try{manual(f);const current=await f.snapshot(),target=structuredClone(current);target.data.personnel[0].full_name='must not apply';const plan=await prepareBackupRestore(f.d1,target,current,current.tables);f.db.exec("UPDATE attendance_manual_requests SET status='rejected',revision=1 WHERE id='M'");await assert.rejects(()=>f.d1.batch(plan.statements),/malformed JSON/);assert.equal(f.db.prepare('SELECT full_name FROM personnel').get().full_name,'آزمایشی محلی');assert.equal(f.db.prepare('SELECT status FROM attendance_manual_requests').get().status,'rejected');}finally{f.db.close();}
});
test('an exported empty entitlement table cannot erase a basis already evidenced before the archive date',async()=>{
 const f=fixture();try{await entitlement(f);const current=await f.snapshot(),target=structuredClone(current);target.data.personnel_leave_entitlements=[];await assert.rejects(()=>prepareBackupRestore(f.d1,target,current,current.tables),/مرخصی|ممیزی/);assert.equal(f.db.prepare('SELECT revision FROM personnel_leave_entitlements').get().revision,1);}finally{f.db.close();}
});
test('approved manual attendance cannot gain fabricated payroll measurements or lose its explicit reviewer provenance',async()=>{
 const f=fixture();try{manual(f,{approved:true});const current=await f.snapshot();for(const mutate of [t=>t.data.attendance_records[0].overtime_minutes=95,t=>t.data.attendance_records[0].created_by_user_id='SOMEONE',t=>t.data.attendance_records[0].device_code='DEVICE']){const target=structuredClone(current);mutate(target);await assert.rejects(()=>prepareBackupRestore(f.d1,target,current,current.tables),/تردد|دستی/);}}finally{f.db.close();}
});
test('a chain of approved device corrections retains full private originals and measured payroll fields through portable restore',async()=>{
 const source=fixture(),destination=fixture();try{
 source.db.exec("INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,first_in,last_out,worked_minutes,overtime_minutes,delay_minutes,hourly_leave_minutes,source_file,created_by_user_id,created_by_name) VALUES('DEVICE','P','آزمایشی محلی','17','1405/07/20','08:00','16:00',480,12,7,23,'device.xlsx','IMPORT','IMPORT')");
 for(const [id,firstIn,lastOut,workedMinutes] of [['CORRECTION-1','07:00','17:00',600],['CORRECTION-2','07:30','16:30',540]]){
  const before={...source.db.prepare("SELECT * FROM attendance_records WHERE id='DEVICE'").get()},proposal={kind:'device-correction',personnelId:'P',workDate:'1405/07/20',firstIn,lastOut,workedMinutes,reason:'device-failure',notes:'local evidence',sourceId:'DEVICE'},after={...before,first_in:firstIn,last_out:lastOut,worked_minutes:workedMinutes};
  source.db.prepare(`INSERT INTO attendance_manual_requests(id,kind,personnel_id,personnel_name,work_date,first_in,last_out,worked_minutes,reason,notes,source_id,original_data,status,revision,attendance_id,created_by,created_by_name,reviewed_by,reviewed_by_name,reviewed_at) VALUES(?,'device-correction','P','آزمایشی محلی','1405/07/20',?,?,?,'device-failure','local evidence','DEVICE',?,'approved',1,'DEVICE','TEST','TEST','REVIEW','REVIEW','2026-10-29 12:00:00')`).run(id,firstIn,lastOut,workedMinutes,JSON.stringify(before));
  for(const [action,evidence,actor] of [['requested',proposal,'TEST'],['approved',after,'REVIEW']])source.db.prepare(`INSERT INTO attendance_manual_audit(id,request_id,action,before_data,after_data,actor_id,actor_name) VALUES(?,?,?,?,?,?,?)`).run(id+'-'+action,id,action,JSON.stringify(before),JSON.stringify(evidence),actor,actor);
  source.db.prepare("UPDATE attendance_records SET first_in=?,last_out=?,worked_minutes=? WHERE id='DEVICE'").run(firstIn,lastOut,workedMinutes);
 }
 const target=await source.snapshot(),current=await destination.snapshot();await destination.d1.batch((await prepareBackupRestore(destination.d1,target,current,current.tables)).statements);const canonical=destination.db.prepare("SELECT * FROM attendance_records WHERE id='DEVICE'").get();assert.equal(canonical.worked_minutes,540);assert.equal(canonical.overtime_minutes,12);assert.equal(canonical.delay_minutes,7);assert.equal(canonical.hourly_leave_minutes,23);assert.equal(destination.db.prepare('SELECT count(*) n FROM attendance_manual_audit').get().n,4);const original=JSON.parse(destination.db.prepare("SELECT original_data FROM attendance_manual_requests WHERE id='CORRECTION-1'").get().original_data);assert.equal(original.first_in,'08:00');assert.equal(original.hourly_leave_minutes,23);
 }finally{source.db.close();destination.db.close();}
});
