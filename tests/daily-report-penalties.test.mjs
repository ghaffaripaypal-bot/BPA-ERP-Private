import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync,readdirSync}from'node:fs';import{DatabaseSync}from'node:sqlite';import{postDailyReportPenalties,reportPenaltyAmount,penaltyPeriod,reportPenaltyRial,prepareLeavePenaltyRelief}from'../app/lib/daily-report-penalties.mjs';
function fixture(){const sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>/^\d{4}_.*\.sql$/.test(n)).sort())sql.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-azizi','azizi','عزیزی','کمک‌سرپرست تولید'),('usr-milad-zamani','owner','زمانی','مدیر');INSERT INTO personnel(id,personnel_no,full_name) VALUES('PER-HR-005','5','مژگان عزیزی');INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,net_pay,gross_pay,total_deductions,created_by_user_id,created_by_name) VALUES('PAY','1405/07','PER-HR-005','مژگان عزیزی',20000000,20000000,0,'test','test');`);const db={prepare(q){let a=[];return{bind(...v){a=v;return this;},async all(){return{results:sql.prepare(q).all(...a)}},async first(){return sql.prepare(q).get(...a)||null},async run(){return{meta:{changes:sql.prepare(q).run(...a).changes}}}}},async batch(st){sql.exec('BEGIN');try{for(const s of st)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};return{sql,db,breach(date,user='usr-azizi'){sql.prepare("INSERT INTO daily_report_breaches(id,user_id,report_date,deadline_at,detected_at) VALUES(?,?,?,?,'test')").run(user+date,user,date,date+'T16:30:00.000Z')}}}
test('monthly penalties increase 200/300/400 thousand toman, reset in next Jalali month and post exactly once to salary',async()=>{const f=fixture();try{for(const d of ['2026-10-19','2026-10-20','2026-10-21','2026-10-24'])f.breach(d);f.breach('2026-10-19','usr-milad-zamani');await postDailyReportPenalties(f.db,new Date('2026-10-24T18:00:00Z'));await postDailyReportPenalties(f.db,new Date('2026-10-24T19:00:00Z'));assert.deepEqual(f.sql.prepare('SELECT ordinal,amount_rial FROM daily_report_penalties ORDER BY report_date').all().map(r=>[r.ordinal,r.amount_rial]),[[1,2000000],[2,3000000],[3,4000000],[1,2000000]]);const p=f.sql.prepare("SELECT * FROM payroll_entries WHERE id='PAY'").get();assert.equal(p.daily_report_fine,9000000);assert.equal(p.total_deductions,9000000);assert.equal(p.net_pay,11000000);assert.equal(await reportPenaltyAmount(f.db,'PER-HR-005','1405/08'),2000000);assert.equal(penaltyPeriod('2026-10-24'),'1405/08');assert.equal(reportPenaltyRial(4),5000000);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,4);}finally{f.sql.close()}});
test('no retroactive, holiday or owner penalties; an audit failure rolls back both penalty and salary',async()=>{const f=fixture();try{for(const d of ['2026-10-05','2026-10-22','2026-12-23'])f.breach(d);await postDailyReportPenalties(f.db,new Date('2027-01-01T18:00:00Z'));assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM daily_report_penalties').get().n,0);f.breach('2026-10-19');f.sql.exec("CREATE TRIGGER fail_fine BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test'); END");await assert.rejects(postDailyReportPenalties(f.db,new Date('2026-10-19T18:00:00Z')));assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM daily_report_penalties').get().n,0);assert.equal(f.sql.prepare("SELECT net_pay FROM payroll_entries WHERE id='PAY'").get().net_pay,20000000);}finally{f.sql.close()}});

test('approved full-day leave prevents new fines and voids an earlier automatic fine for the current period', async()=>{
 const f=fixture();
 try{
  const deposit=date=>f.sql.prepare(`INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_category,leave_date,status,created_by_user_id,created_by_name)
   VALUES(?,'PER-HR-005','test','daily','annual',?,'registered','test','test')`).run(date,date);
  f.breach('2026-10-19');
  await postDailyReportPenalties(f.db,new Date('2026-10-19T18:00:00Z'));
  deposit('1405/07/27');deposit('1405/07/28');
  f.breach('2026-10-20');
  await postDailyReportPenalties(f.db,new Date('2026-10-20T18:00:00Z'));
  await postDailyReportPenalties(f.db,new Date('2026-10-20T19:00:00Z'));
  assert.equal(await reportPenaltyAmount(f.db,'PER-HR-005','1405/07'),0);
  assert.equal(f.sql.prepare("SELECT net_pay FROM payroll_entries WHERE id='PAY'").get().net_pay,20000000);
  assert.deepEqual(f.sql.prepare('SELECT report_date,status FROM daily_report_penalties').all().map(r=>[r.report_date,r.status]),[['2026-10-19','excused_leave']]);
  f.breach('2026-10-21');
  await postDailyReportPenalties(f.db,new Date('2026-10-21T18:00:00Z'));
  assert.equal(await reportPenaltyAmount(f.db,'PER-HR-005','1405/07'),2000000);
 }finally{f.sql.close();}
});

test('absence, hourly leave, excluded dates and pending requests do not cancel an automatic fine; prior payroll is preserved', async()=>{
 const f=fixture();
 try{
  for(const date of ['2026-10-18','2026-10-19','2026-10-20','2026-10-21'])f.breach(date);
  await postDailyReportPenalties(f.db,new Date('2026-10-21T18:00:00Z'));
  const leave=f.sql.prepare(`INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_category,leave_date,leave_end_date,covered_dates,status,created_by_user_id,created_by_name)
   VALUES(?,'PER-HR-005','test',?,?,?,?,?,?, 'test','test')`);
  leave.run('RANGE','daily','annual','1405/07/26','1405/07/29','["1405/07/26","1405/07/29"]','registered');
  leave.run('HOURLY','hourly','sick','1405/07/27','1405/07/27','[]','registered');
  leave.run('ABSENT','daily','absence','1405/07/28','1405/07/28','[]','registered');
  leave.run('PENDING','daily','annual','1405/07/27','1405/07/27','[]','pending_manager');
  const before=f.sql.prepare("SELECT daily_report_fine,net_pay FROM payroll_entries WHERE id='PAY'").get();
  await postDailyReportPenalties(f.db,new Date('2026-10-24T18:00:00Z'));
  assert.deepEqual(f.sql.prepare("SELECT daily_report_fine,net_pay FROM payroll_entries WHERE id='PAY'").get(),before);
  await postDailyReportPenalties(f.db,new Date('2026-10-21T19:00:00Z'));
  assert.deepEqual(f.sql.prepare("SELECT report_date,status FROM daily_report_penalties ORDER BY report_date").all().map(row=>[row.report_date,row.status]),
   [['2026-10-19','posted'],['2026-10-20','posted'],['2026-10-21','excused_leave']]);
 }finally{f.sql.close();}
});

test('final approval batch relieves the fine and prices remaining automatic charges without a phantom first offence',async()=>{
 const f=fixture();
 try{
  for(const date of ['2026-10-19','2026-10-20'])f.breach(date);
  const now=new Date('2026-10-20T18:00:00Z');
  await postDailyReportPenalties(f.db,now);
  const leave={status:'registered',personnelId:'PER-HR-005',leaveType:'daily',leaveCategory:'annual',coveredDates:'["1405/07/27"]'};
  const adjustments=await prepareLeavePenaltyRelief(f.db,leave,now);
  const registration=f.db.prepare(`INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_category,leave_date,created_by_user_id,created_by_name)
   VALUES('L','PER-HR-005','test','daily','annual','1405/07/27','test','test')`);
  await f.db.batch([registration,...adjustments]);
  assert.equal(await reportPenaltyAmount(f.db,'PER-HR-005','1405/07'),2000000);
  assert.equal(f.sql.prepare("SELECT net_pay FROM payroll_entries WHERE id='PAY'").get().net_pay,18000000);
  const audit=f.sql.prepare("SELECT before_data,after_data FROM audit_events WHERE action='daily_report_penalty_reprice'").get();
  assert.deepEqual([JSON.parse(audit.before_data).amountRial,JSON.parse(audit.after_data).amountRial],[3000000,2000000]);
  await postDailyReportPenalties(f.db,now);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='daily_report_penalty_reprice'").get().n,1);
 }finally{f.sql.close();}
});

test('penalty ledger groups by linked personnel or unlinked account id and keeps excused dates at zero',async()=>{
 const {groupDailyReportPenalties}=await import('../app/lib/daily-report-penalty-summary.mjs');
 const row=(id,userId,personnelId,status,amountRial)=>({id,userId,personnelId,status,amountRial,userName:'نام مشترک',personnelName:'',reportDate:'2026-11-20'});
 const data=[row('1','u1','p1','posted',2100),row('2','u2','p1','excused_leave',3600),row('3','u2','p1','posted',1000),row('4','u3','','pending_personnel',50),row('5','u4','','pending_personnel',30)];
 const groups=groupDailyReportPenalties(data);
 assert.deepEqual(groups.map(g=>[g.key,g.totalRial,g.rows.map(r=>r.id)]),[['person:p1',3100,['1','2','3']],['user:u3',50,['4']],['user:u4',30,['5']]]);
 assert.deepEqual(groupDailyReportPenalties([]),[]);
});
