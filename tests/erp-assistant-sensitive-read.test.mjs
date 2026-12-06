import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { setup } from './helpers/production-supply-db.mjs';
import { factoryManagerAccountId } from '../app/lib/factory-hr-approval.mjs';
import { factoryManagerRole, factoryManagerScope } from '../app/lib/jk4-access-names.mjs';

const require = createRequire(import.meta.url);
const {build} = require(require.resolve('esbuild',{paths:[dirname(require.resolve('wrangler/package.json'))]}));
const route = new URL('../app/server/erp-assistant-sensitive-read.ts',import.meta.url);
const origin = 'https://erp.example.test';
const from='1405/08/01',to='1405/08/30';
const request = key => new Request(origin+'/api/erp-assistant',{
  headers:{cookie:'bpa_session='+key,origin},
});
const bounds = {from,to};
const permits = (row,code) => row instanceof Error && row.code===code;

const buildResult = await build({
  stdin:{contents:"export * from './erp-assistant-sensitive-read'; export { resolveAssistantLeaveQuery } from './erp-assistant-leave-query';",
    resolveDir:dirname(fileURLToPath(route)),loader:'ts'},
  bundle:true,write:false,platform:'node',format:'cjs',target:'node24',
  plugins:[{name:'synthetic-d1',setup(bundle){
    bundle.onResolve({filter:/^cloudflare:workers$/},()=>({path:'cloudflare:workers',external:true}));
  }}],
});

function fixture(t) {
  const {sql,db} = setup({});
  t.after(()=>sql.close());
  sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active,last_seen_at) VALUES
    ('A','fixture-a','حساب نخست','نقش آزمون الف',1,'unchanged'),
    ('B','fixture-b','حساب دوم','نقش آزمون ب',1,'unchanged');
   INSERT INTO app_sessions(id,user_id,expires_at,revoked_at) VALUES
    ('a','A','2099-01-01',''),('b','B','2099-01-01',''),('expired','A','2000-01-01','');
   INSERT INTO personnel(id,personnel_no,full_name) VALUES ('P-A','TEST-A','پرسنل نخست'),('P-B','TEST-B','پرسنل دوم');
   INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES
    ('A','P-A','fixture'),('B','P-B','fixture');
   INSERT INTO finance_accounts(id,account_type,name,created_by_user_id,created_by_name) VALUES
    ('CASH-A','petty_cash','تنخواه نخست','A','آزمایشی'),
    ('CASH-B','petty_cash','تنخواه دوم','B','آزمایشی'),
    ('BANK','bank','حساب بانک','B','آزمایشی');
   INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,description,category,credit,entry_source,created_by_user_id,created_by_name) VALUES
    ('F-FIRST','CASH-A','1405/08/02','payment','ردیف اول','نمونه',10,'account','A','آزمایشی'),
    ('F-SECOND','CASH-A','1405/08/03','payment','ردیف دوم','نمونه',20,'account','A','آزمایشی'),
    ('F-DATE','CASH-A','1405/07/30','payment','OUTSIDE-DATE','نمونه',30,'account','A','آزمایشی'),
    ('F-CANCELED','CASH-A','1405/08/04','payment','CANCELED-LINE','نمونه',40,'account','A','آزمایشی'),
    ('F-FOREIGN','CASH-B','1405/08/02','payment','FOREIGN-ACCOUNT','نمونه',50,'account','B','آزمایشی'),
    ('F-TEHRAN','','1405/08/02','payment','گزارش تهران','نمونه',60,'tehran','A','آزمایشی');
   INSERT INTO finance_transaction_cancellations(transaction_id,reason,cancelled_by_user_id,cancelled_by_name,audit_event_id)
    VALUES('F-CANCELED','آزمایش','A','آزمایشی','FX-CANCEL');
   INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,base_salary,gross_pay,total_deductions,net_pay,notes,created_by_user_id,created_by_name) VALUES
    ('PAY-A','1405/08','P-A','پرسنل نخست',100,125,12,113,'PRIVATE-PAYROLL-NOTE','A','آزمایشی'),
    ('PAY-B','1405/08','P-B','پرسنل دوم',200,225,21,204,'PRIVATE-PAYROLL-NOTE','A','آزمایشی');
   CREATE TABLE IF NOT EXISTS attendance_records (
    id TEXT PRIMARY KEY,personnel_id TEXT NOT NULL,work_date TEXT NOT NULL,first_in TEXT NOT NULL,last_out TEXT NOT NULL,
    worked_minutes INTEGER NOT NULL,status TEXT NOT NULL,hourly_leave_minutes INTEGER NOT NULL
   );
   INSERT INTO attendance_records(id,personnel_id,work_date,first_in,last_out,worked_minutes,status,hourly_leave_minutes)
    VALUES('ATT-B','P-B','1405/08/15','07:00','16:00',460,'مرخصی PRIVATE-ATTENDANCE',80);
   INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_category,leave_date,leave_end_date,minutes,status,notes,created_by_user_id,created_by_name)
    VALUES('LEAVE-A','P-A','پرسنل نخست','hourly','annual','1405/08/15','1405/08/15',60,'registered','PRIVATE-LEAVE-NOTE','A','آزمایشی');
   INSERT INTO conversations(id,type,title,created_by_user_id,created_by_name)
    VALUES('CHAT-A','direct','گفت‌وگوی آزمایشی','A','آزمایشی'),('CHAT-B','group','گفت‌وگوی دوم','B','آزمایشی');
   INSERT INTO conversation_members(id,conversation_id,user_id,role,last_read_at) VALUES
    ('M-A','CHAT-A','A','member','untouched'),('M-B','CHAT-B','B','member','untouched');
   INSERT INTO conversation_messages(id,conversation_id,sender_user_id,sender_name,body,deleted_at,created_at) VALUES
    ('CHAT-ROW','CHAT-A','A','کاربر','پیام نمونه','','2026-11-28 01:02:00'),
    ('CHAT-DELETED','CHAT-A','A','کاربر','PRIVATE-DELETED','2026-11-28 01:04:00','2026-11-28 01:01:00'),
    ('CHAT-B-ROW','CHAT-B','B','کاربر','PRIVATE-FOREIGN','','2026-11-28 01:02:00');`);
  const columns=sql.prepare("PRAGMA table_info('conversation_messages')").all().map(row=>row.name);
  if (!columns.includes('attachment_data')) sql.exec("ALTER TABLE conversation_messages ADD COLUMN attachment_data TEXT NOT NULL DEFAULT ''");
  sql.exec("UPDATE conversation_messages SET attachment_data='PRIVATE-ATTACHMENT' WHERE id='CHAT-ROW'");
  const role=sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,0,0,0)');
  for (const [name,views] of [
    ['نقش آزمون الف',['finance','finance:petty-cash-ledger','finance:tehran-payments','payroll','leave','chat']],
    ['نقش آزمون ب',['finance','forms','chat']],
  ]) for(const view of views)role.run(name+view,name,view);
  const grant=sql.prepare("INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES('role',?,?,?,1)");
  grant.run('نقش آزمون الف','finance:petty-cash-ledger','export');
  grant.run('نقش آزمون الف','finance:tehran-payments','export');
  grant.run('نقش آزمون الف','payroll','print');
  sql.exec('PRAGMA query_only=ON');
  const ambient={env:{DB:db}}, loaded={exports:{}};
  new Function('require','module','exports',buildResult.outputFiles[0].text)(
    name=>name==='cloudflare:workers'?ambient:require(name),loaded,loaded.exports);
  function change(statement) {
    sql.exec('PRAGMA query_only=OFF');
    try { sql.exec(statement); }
    finally { sql.exec('PRAGMA query_only=ON'); }
  }
  return {sql,db,api:loaded.exports,change};
}

test('finance ledger enforces the current petty owner and Tehran export grants independently',async t=>{
  const {api,change}=fixture(t);
  const own=await api.readAssistantSensitiveDataset(request('a'),{dataset:'finance_ledger',accountId:'CASH-A',...bounds,category:'نمونه'});
  assert.deepEqual(own.preview.rows.map(row=>row.credit),[20,10]);
  assert.equal(own.canExport,true);
  assert.equal(own.canPrint,false);
  assert.deepEqual((await api.loadAssistantSensitiveReport(request('a'),own.spec,'xlsx')).rows.map(row=>row.credit),[10,20]);
  await assert.rejects(api.loadAssistantSensitiveReport(request('a'),own.spec,'pdf'),error=>permits(error,'ACCESS_DENIED'));
  for (const [key,accountId] of [['a','CASH-B'],['b','CASH-A']]) {
    await assert.rejects(api.readAssistantSensitiveDataset(request(key),{dataset:'finance_ledger',accountId,...bounds}),error=>permits(error,'ACCESS_DENIED'));
  }
  const tehran=await api.readAssistantSensitiveDataset(request('a'),{dataset:'tehran_payments',...bounds});
  assert.deepEqual(tehran.preview.rows.map(row=>row.credit),[60]);
  assert.equal(tehran.canPrint,false);
  assert.equal(tehran.source.href,'/?view=finance&finance=tehran');
  await assert.rejects(api.readAssistantSensitiveDataset(request('b'),{dataset:'tehran_payments',...bounds}),error=>permits(error,'ACCESS_DENIED'));
  change(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('${factoryManagerAccountId}','report-manager','Synthetic manager','${factoryManagerRole}');
    INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES('SYN-MANAGER-OVERVIEW','${factoryManagerRole}','${factoryManagerScope}',1)
      ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1;
    INSERT INTO app_sessions(id,user_id,expires_at) VALUES('tehran-only','${factoryManagerAccountId}','2099-01-01');
    INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
      VALUES('${factoryManagerAccountId}','finance:tehran-payments',1,0,0,0,'A');
    INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed)
      VALUES('user','${factoryManagerAccountId}','finance:tehran-payments','export',1);`);
  const dedicatedSession=request('tehran-only');
  const dedicated=await api.readAssistantSensitiveDataset(dedicatedSession,{dataset:'tehran_payments',...bounds});
  assert.equal(dedicated.source.href,'/?view=tehran-payments');
  assert.deepEqual(dedicated.preview.rows,tehran.preview.rows);
  await assert.rejects(api.readAssistantSensitiveDataset(dedicatedSession,{dataset:'finance_ledger',accountId:'CASH-A',...bounds}),error=>permits(error,'ACCESS_DENIED'));
  assert.equal(await api.recheckSensitiveSpec(dedicatedSession,dedicated.spec,'export'),true);
  change("DELETE FROM access_operation_grants WHERE scope='finance:tehran-payments'");
  assert.equal(await api.recheckSensitiveSpec(dedicatedSession,dedicated.spec,'export'),false);
});

test('real payroll grants, masked attendance and leave row membership stay separate',async t=>{
  const {api}=fixture(t);
  const query={dataset:'payroll_period',personnelId:'P-A',period:'1405/08'};
  const payroll=await api.readAssistantSensitiveDataset(request('a'),query);
  assert.deepEqual(payroll.preview.rows,[{period:'1405/08',base:100,gross:125,deductions:12,net:113}]);
  assert.equal(payroll.canPrint,true);
  assert.doesNotMatch(JSON.stringify(payroll),/PRIVATE-PAYROLL/);
  await assert.rejects(api.readAssistantSensitiveDataset(request('b'),query),error=>permits(error,'ACCESS_DENIED'));
  const attendance=await api.readAssistantSensitiveDataset(request('a'),{dataset:'attendance_window',personnelId:'P-B',...bounds});
  assert.deepEqual(attendance.preview.rows,[{date:'1405/08/15',firstIn:'07:00',lastOut:'16:00',worked:460}]);
  const leave=await api.readAssistantSensitiveDataset(request('a'),{dataset:'leave_window',personnelId:'P-A',...bounds});
  assert.equal(leave.preview.rows[0].minutes,60);
  assert.doesNotMatch(JSON.stringify(leave),/PRIVATE-LEAVE/);
  await assert.rejects(api.readAssistantSensitiveDataset(request('a'),{dataset:'leave_window',personnelId:'P-B',...bounds}),error=>permits(error,'ACCESS_DENIED'));
});

test('my leave window resolves the authenticated personnel link and rechecks it on readback',async t=>{
  const {api,change}=fixture(t);
  const query={dataset:'leave_window',personnelId:'self',...bounds};
  const result=await api.readAssistantSensitiveDataset(request('a'),query);
  assert.equal(result.preview.rows[0].minutes,60);
  assert.equal(result.source.href,'/?view=leave');
  assert.equal(await api.recheckSensitiveSpec(request('b'),result.spec),false);
  change("DELETE FROM daily_report_penalty_links WHERE user_id='A'");
  await assert.rejects(api.readAssistantSensitiveDataset(request('a'),query),error=>permits(error,'LEAVE_PERSONNEL_LINK_MISSING'));
  assert.equal(await api.recheckSensitiveSpec(request('a'),result.spec),false);
  change("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-milad-zamani','synthetic-owner','مالک آزمایشی','نقش آزمون الف'); INSERT INTO app_sessions(id,user_id,expires_at) VALUES('owner','usr-milad-zamani','2099-01-01');");
  await assert.rejects(api.readAssistantSensitiveDataset(request('owner'),query),error=>permits(error,'LEAVE_PERSONNEL_LINK_MISSING'));
  change("INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('usr-milad-zamani','P-A','fixture')");
  assert.equal((await api.readAssistantSensitiveDataset(request('owner'),query)).preview.rows[0].minutes,60);
});

test('a missing self link is distinct from denied access or conflicting personnel links',async t=>{
  const {api,change}=fixture(t);
  const query={dataset:'leave_balance',personnelId:'self'};
  change(`INSERT INTO factory_users(id,username,display_name,role_title)
      VALUES('usr-milad-zamani','synthetic-owner','پرسنل نخست','نقش آزمون الف');
    INSERT INTO app_sessions(id,user_id,expires_at) VALUES('owner','usr-milad-zamani','2099-01-01');
    INSERT INTO personnel_leave_entitlements(personnel_id,effective_from,opening_minutes,annual_minutes,carry_minutes,revision,updated_by_user_id,updated_by_name)
      VALUES('P-A','1405/08/01',120,480,0,1,'A','آزمایشی');`);
  await assert.rejects(api.readAssistantSensitiveDataset(request('owner'),query),{
    code:'LEAVE_PERSONNEL_LINK_MISSING',status:404,
    message:'حساب شما به پروندهٔ پرسنلی وصل نیست، پس ماندهٔ شخصی قابل محاسبه نیست',
  });
  const selected=await api.readAssistantSensitiveDataset(request('owner'),{...query,personnelId:'P-A'});
  assert.equal(selected.preview.rows[0].availableMinutes,540);
  change(`ALTER TABLE daily_report_penalty_links RENAME TO fixture_original_links;
    CREATE TABLE daily_report_penalty_links AS SELECT * FROM fixture_original_links;
    INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES
      ('usr-milad-zamani','P-A','fixture'),('usr-milad-zamani','P-B','fixture');
    DELETE FROM daily_report_penalty_links WHERE user_id='B';
    INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
      VALUES('B','leave',0,0,0,0,'A');`);
  await assert.rejects(api.readAssistantSensitiveDataset(request('owner'),query),error=>permits(error,'ACCESS_DENIED'));
  await assert.rejects(api.readAssistantSensitiveDataset(request('b'),query),error=>permits(error,'ACCESS_DENIED'));
});

test('leave balance uses approved entitlement, reports unknown basis, and keeps person scope',async t=>{
  const {api,change}=fixture(t);
  change(`INSERT INTO personnel_leave_entitlements(personnel_id,effective_from,opening_minutes,annual_minutes,carry_minutes,revision,updated_by_user_id,updated_by_name)
      VALUES('P-A','1405/08/01',120,480,0,1,'A','آزمایشی');
    INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_category,leave_date,minutes,status,created_by_user_id,created_by_name)
      VALUES('PENDING-A','P-A','پرسنل نخست','hourly','annual','1405/08/18',30,'pending_manager','A','آزمایشی');`);
  const query={dataset:'leave_balance',personnelId:'self'};
  const result=await api.readAssistantSensitiveDataset(request('a'),query);
  assert.equal(result.preview.rows[0].availableMinutes,540);
  assert.equal(result.preview.rows[0].dayMinutes,540);
  assert.equal(result.source.href,'/?view=leave');
  assert.equal((await api.readAssistantSensitiveDataset(request('a'),{...query,personnelId:'P-A'})).preview.rows[0].availableMinutes,540);
  await assert.rejects(api.readAssistantSensitiveDataset(request('b'),{...query,personnelId:'P-A'}),error=>permits(error,'ACCESS_DENIED'));
  const unknown=await api.readAssistantSensitiveDataset(request('b'),query);
  assert.equal(unknown.preview.rows[0].availableMinutes,null);
  assert.match(unknown.preview.rows[0].status,/نامشخص/);
  change("UPDATE personnel_leaves SET status='registered' WHERE id='PENDING-A'");
  assert.equal(await api.recheckSensitiveSpec(request('a'),result.spec),false);
  assert.equal((await api.readAssistantSensitiveDataset(request('a'),query)).preview.rows[0].availableMinutes,510);
});

test('ordinary leave questions select only a unique visible personnel identity and bounded Jalali dates',async t=>{
  const {api,change}=fixture(t);
  assert.deepEqual(await api.resolveAssistantLeaveQuery(request('a'),'مرخصی‌های من در آذر ۱۴۰۵ را نشان بده'),{
    state:'read',args:{dataset:'leave_window',personnelId:'self',from:'1405/09/01',to:'1405/09/30'},
  });
  assert.deepEqual(await api.resolveAssistantLeaveQuery(request('a'),'مرخصی‌هام از ۱۴۰۵/۰۹/۰۱ تا ۱۴۰۵/۰۹/۱۵ رو نشون بده'),{
    state:'read',args:{dataset:'leave_window',personnelId:'self',from:'1405/09/01',to:'1405/09/15'},
  });
  assert.equal(await api.resolveAssistantLeaveQuery(request('a'),'مرخصی‌های من در آذر ۱۴۰۵ و آبان ۱۴۰۵'),null);
  assert.equal(await api.resolveAssistantLeaveQuery(request('a'),'مرخصی من در ۱۴۰۵/۰۹/۳۱'),null);
  assert.equal(await api.resolveAssistantLeaveQuery(request('a'),'مانده مرخصی TEST-A و TEST-B چقدر است؟'),null);
  assert.deepEqual(await api.resolveAssistantLeaveQuery(request('a'),'ماندهٔ مرخصی پرسنل نخست چقدر است؟'),{
    state:'read',args:{dataset:'leave_balance',personnelId:'P-A'},
  });
  assert.deepEqual(await api.resolveAssistantLeaveQuery(request('a'),'مانده مرخصی شماره پرسنلی TEST-A چقدره؟'),{
    state:'read',args:{dataset:'leave_balance',personnelId:'P-A'},
  });
  assert.deepEqual(await api.resolveAssistantLeaveQuery(request('a'),'مانده مرخصی P-A چقدره؟'),{
    state:'read',args:{dataset:'leave_balance',personnelId:'P-A'},
  });
  assert.deepEqual(await api.resolveAssistantLeaveQuery(request('b'),'مانده مرخصی TEST-A'),{state:'missing'});
  assert.deepEqual(await api.resolveAssistantLeaveQuery(request('a'),'مانده مرخصی نخست'),{state:'ambiguous'});
  change("UPDATE personnel SET full_name='پرسنل نخست' WHERE id='P-B'");
  change("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-milad-zamani','synthetic-owner','مالک آزمایشی','نقش آزمون الف'); INSERT INTO app_sessions(id,user_id,expires_at) VALUES('owner','usr-milad-zamani','2099-01-01');");
  assert.deepEqual(await api.resolveAssistantLeaveQuery(request('owner'),'مانده مرخصی پرسنل نخست چقدر است؟'),{state:'ambiguous'});
});

test('chat is participant-only on SQL rows with no presence change, attachment, deletion or file grant',async t=>{
  const {api,sql,change}=fixture(t);
  const query={dataset:'organization_chat',conversationId:'CHAT-A',from:'2026-11-28T00:00:00Z',to:'2026-11-28T23:00:00Z'};
  const result=await api.readAssistantSensitiveDataset(request('a'),query);
  assert.deepEqual(result.preview.rows,[{date:'2026-11-28T01:02:00.000Z',sender:'کاربر',body:'پیام نمونه',shortened:''}]);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE-|attachment/);
  assert.equal(result.canExport,false);
  assert.equal(result.canPrint,false);
  assert.equal(sql.prepare("SELECT last_seen_at FROM factory_users WHERE id='A'").get().last_seen_at,'unchanged');
  assert.equal(sql.prepare("SELECT last_read_at FROM conversation_members WHERE id='M-A'").get().last_read_at,'untouched');
  await assert.rejects(api.loadAssistantSensitiveReport(request('a'),result.spec,'xlsx'),error=>permits(error,'ACCESS_DENIED'));
  await assert.rejects(api.readAssistantSensitiveDataset(request('b'),query),error=>permits(error,'ACCESS_DENIED'));
  assert.equal(await api.recheckSensitiveSpec(request('b'),result.spec),false);
  assert.equal(await api.recheckSensitiveSpec(request('expired'),result.spec),false);
  change("DELETE FROM conversation_members WHERE id='M-A'");
  assert.equal(await api.recheckSensitiveSpec(request('a'),result.spec),false);
});

test('validated bounds and stable keysets prevent cross-account rows and stale snapshots',async t=>{
  const {api,change}=fixture(t);
  const query={dataset:'finance_ledger',accountId:'CASH-A',...bounds};
  assert.equal(api.parseAssistantSensitiveQuery({...query,to:'1405/07/31'}),null);
  assert.equal(api.parseAssistantSensitiveQuery({...query,sql:'ignored'}),null);
  change(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<23)
    INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,description,credit,entry_source,created_by_user_id,created_by_name)
      SELECT printf('TX-%02d',i),'CASH-A','1405/08/12','payment',printf('ردیف %02d',i),i,'account','A','آزمایشی' FROM n;`);
  const first=await api.readAssistantSensitiveDataset(request('a'),query);
  assert.equal(first.preview.rows.length,20);
  assert.ok(first.nextCursor);
  const second=await api.readAssistantSensitiveDataset(request('a'),{...query,cursor:first.nextCursor});
  assert.equal(second.preview.rows.length,5);
  assert.equal(new Set([...first.preview.rows,...second.preview.rows].map(row=>row.description)).size,25);
  assert.equal(await api.recheckSensitiveSpec(request('a'),first.spec),true);
  change("UPDATE finance_transactions SET credit=999 WHERE id='TX-02'");
  assert.equal(await api.recheckSensitiveSpec(request('a'),first.spec),false);
  await assert.rejects(api.loadAssistantSensitiveReport(request('a'),first.spec,'xlsx'),error=>permits(error,'DATA_CHANGED'));
});

test('membership revoked during the real SELECT prevents any preview from leaving the reader',async t=>{
  const {api,db,change}=fixture(t);
  const prepare=db.prepare.bind(db);
  db.prepare=sql=>{
    const statement=prepare(sql);
    if(sql.includes('substr(m.body,1,2000)')){
      const read=statement.all.bind(statement);
      statement.all=async()=>{
        const data=await read();
        assert.equal(data.results[0]?.body,'پیام نمونه');
        change("DELETE FROM conversation_members WHERE id='M-A'");
        return data;
      };
    }
    return statement;
  };
  await assert.rejects(api.readAssistantSensitiveDataset(request('a'),{dataset:'organization_chat',conversationId:'CHAT-A',
    from:'2026-11-28T00:00:00Z',to:'2026-11-28T23:00:00Z'}),error=>permits(error,'ACCESS_DENIED'));
});

test('an oversized finance window remains pageable without silently exporting a partial table',async t=>{
  const {api,change}=fixture(t);
  change(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<501)
    INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,credit,entry_source,created_by_user_id,created_by_name)
      SELECT printf('LIMIT-%03d',i),'CASH-A','1405/08/12','payment',i,'account','A','آزمایشی' FROM n;`);
  const result=await api.readAssistantSensitiveDataset(request('a'),{dataset:'finance_ledger',accountId:'CASH-A',...bounds});
  assert.equal(result.preview.rows.length,20);
  assert.ok(result.nextCursor);
  assert.equal(result.canExport,false);
  await assert.rejects(api.loadAssistantSensitiveReport(request('a'),result.spec,'xlsx'),error=>permits(error,'REPORT_TOO_LARGE'));
});
