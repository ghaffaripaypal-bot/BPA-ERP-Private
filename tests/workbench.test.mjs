import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
import {loadWorkbench,workbenchPeriod} from '../app/lib/workbench-data.mjs';
import {materialsKeeperRole} from '../app/lib/jk4-access-names.mjs';
import {workbenchTarget,workbenchShortcuts,workbenchDisplayDate} from '../app/lib/workbench-navigation.mjs';

const root=new URL('../',import.meta.url),now=new Date('2026-10-02T09:00:00Z');
function setup(){
  const db=new DatabaseSync(':memory:');
  for(const file of readdirSync(new URL('drizzle/',root)).filter(file=>/^\d{4}_.+\.sql$/.test(file)).sort())db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
  let writes=0,queries=0;
  const adapter={prepare(sql){let args=[];return{bind(...values){args=values;return this;},async all(){queries++;return{results:db.prepare(sql).all(...args)};},async first(){queries++;return db.prepare(sql).get(...args)||null;},async run(){writes++;return db.prepare(sql).run(...args);}};}};
  adapter.batch=async statements=>{db.exec('BEGIN');try{const results=await Promise.all(statements.map(statement=>statement.all()));db.exec('COMMIT');return results;}catch(error){db.exec('ROLLBACK');throw error;}};
  return {db,adapter,get writes(){return writes;},get queries(){return queries;}};
}
const can=(...permissions)=>(view,action='view')=>permissions.includes(view+':'+action);
const user=(id,roleTitle='نقش محلی',displayName='همکار محلی',stages=[])=>({id,roleTitle,displayName,permissions:stages.map(stage=>({viewId:'purchase:'+stage,canView:1,canRecord:0,canEdit:0,canApprove:0}))});
const addPurchase=(db,id,status='pending',buyerId=['purchasing','awaiting_confirmation'].includes(status)?'usr-saghian':'')=>db.prepare("INSERT INTO purchase_requests(id,request_no,subject,status,requested_by_user_id,requested_by_name,buyer_user_id,created_at) VALUES(?,?,'قطعه',?,'LOCAL','همکار',?,'2026-10-01 10:00:00')").run(id,id,status,buyerId);

test('workbench finance sums exclude cancellations while retaining original rows',async()=>{
 const state=setup(),db=state.db;
 db.exec("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,credit,created_by_user_id,created_by_name) VALUES('ACTIVE','A','1405/07/10','receipt',50,0,'LOCAL','LOCAL'),('CANCELED','A','1405/07/10','payment',0,20,'LOCAL','LOCAL');INSERT INTO finance_transaction_cancellations(transaction_id,reason,cancelled_by_user_id,cancelled_by_name,audit_event_id) VALUES('CANCELED','mistake','LOCAL','LOCAL','AUD')");
 const result=await loadWorkbench(state.adapter,user('LOCAL'),can('finance:view'),{now});
 assert.equal(result.metrics.find(m=>m.id==='finance-expenses').value,0);assert.equal(result.metrics.find(m=>m.id==='finance-receipts').value,50);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,2);assert.equal(state.writes,0);
});

test('workbench counts all 105 pending purchases, paginates the preview and is independent of notification read state',async()=>{
  const state=setup();for(let i=0;i<105;i++)addPurchase(state.db,'P-'+String(i).padStart(3,'0'));
  const actor=user('usr-milad-zamani','نقش محلی','همکار محلی',['decision']),permission=can('purchase:view','purchase:approve','purchase:decision:view');
  const first=await loadWorkbench(state.adapter,actor,permission,{now});
  assert.equal(first.totalTasks,105);assert.equal(first.groups[0].tasks.length,4);assert.equal(first.groups[0].tasks[0].id,'P-000');
  state.db.exec("INSERT INTO user_notifications(id,dedupe_key,user_id,title,target_view,is_read) VALUES('READ','purchase-approve-P-000-usr-milad-zamani','usr-milad-zamani','خرید','purchase',1)");
  const page=await loadWorkbench(state.adapter,actor,permission,{now,group:'purchase-approve',offset:4});
  assert.equal(page.groups[0].total,105);assert.equal(page.groups[0].tasks.length,20);assert.equal(page.page.nextOffset,24);
  assert.equal(page.groups[0].tasks[0].id,'P-004');
  state.db.exec("UPDATE purchase_requests SET status='approved' WHERE id='P-000'");
  assert.equal((await loadWorkbench(state.adapter,actor,permission,{now})).totalTasks,104);
  assert.equal(state.writes,0);assert.ok(state.queries<20);
  state.db.close();
});

test('purchase responsibility follows the fixed accounts and action grants, not manager titles',async()=>{
  const state=setup();for(const status of ['pending','approved','purchasing','purchased','received','rejected'])addPurchase(state.db,status,status);
  const permission=can('purchase:view','purchase:record','purchase:approve','purchase:decision:view','purchase:buy:view','purchase:receive:view');
  const stages={ 'usr-saghian':['buy'],'usr-ghavamzadeh':['receive'],'usr-milad-zamani':['decision']};
  const inspect=async(id,perm=permission)=>loadWorkbench(state.adapter,user(id,'مدیر تولید','همکار محلی',stages[id]||[]),perm,{now});
  assert.equal((await inspect('usr-abdoli')).totalTasks,0);
  assert.equal((await inspect('usr-saghian')).totalTasks,2);
  assert.deepEqual((await inspect('usr-saghian')).groups[0].tasks.map(task=>task.status).sort(),['approved','purchasing']);
  assert.equal((await inspect('usr-ghavamzadeh')).totalTasks,1);
  assert.equal((await inspect('usr-milad-zamani',can('purchase:view','purchase:record'))).totalTasks,0);
  await assert.rejects(()=>loadWorkbench(state.adapter,user('usr-abdoli'),permission,{now,group:'purchase-approve'}),/WORKBENCH_GROUP_DENIED/);
  state.db.close();
});
test('purchase under review remains manager actionable with its own status and never enters buyer or receiver queues',async()=>{
 const state=setup();addPurchase(state.db,'REVIEW','under_review');const permission=can('purchase:view','purchase:record','purchase:approve','purchase:decision:view','purchase:buy:view','purchase:receive:view');
 try{const result=await loadWorkbench(state.adapter,user('usr-milad-zamani','نقش محلی','همکار محلی',['decision']),permission,{now});assert.equal(result.totalTasks,1);assert.equal(result.groups[0].tasks[0].status,'under_review');
 for(const actor of ['usr-saghian','usr-ghavamzadeh','OTHER'])assert.equal((await loadWorkbench(state.adapter,user(actor,'نقش محلی','همکار محلی',{'usr-saghian':['buy'],'usr-ghavamzadeh':['receive']}[actor]||[]),permission,{now})).totalTasks,0);
 }finally{state.db.close();}
});
test('equivalent purchase buyer grants show unassigned work and only their own existing assignment',async()=>{
 const s=setup();try{
  addPurchase(s.db,'OPEN','approved');
  for(const id of ['FIRST','SECOND'])addPurchase(s.db,id,'purchasing',id);
  for(const id of ['FIRST','SECOND']){
   const actor={...user(id),accessResolved:true,permissions:[{viewId:'purchase:buy',canView:1}]};
   const result=await loadWorkbench(s.adapter,actor,can('purchase:view','purchase:record','purchase:buy:view'),{now});
   assert.deepEqual(result.groups[0].tasks.map(task=>task.id).sort(),[id,'OPEN'].sort());
  }
 }finally{s.db.close();}
});

test('warehouse work for the renamed materials keeper follows active warehouse action and view grants',async()=>{
  const state=setup();state.db.exec("INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('W1','W1','انبار یک','SELF'),('W2','W2','انبار دو','OTHER'),('W3','W3','انبار سه','OTHER')");
  const insert=state.db.prepare("INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,status,qc_status) VALUES(?,?,?,'W2','I','قطعه','عدد',1,'LOCAL','همکار',?,?)");
  insert.run('OWN','OWN','W1','requested','pending');insert.run('OTHER','OTHER','W2','requested','pending');insert.run('ACCESS','ACCESS','W3','requested','pending');
  state.db.exec("INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_approve) VALUES('A','W3','SELF',1,1)");
  const actor=user('SELF',materialsKeeperRole);
  let result=await loadWorkbench(state.adapter,actor,can('transfer:view'),{now});assert.equal(result.totalTasks,0);
  result=await loadWorkbench(state.adapter,actor,can('transfer:view','transfer:approve'),{now});assert.equal(result.totalTasks,2);
  assert.deepEqual(result.groups.find(group=>group.id==='transfer-dispatch').tasks.map(task=>task.id).sort(),['ACCESS','OWN']);
  state.db.exec("UPDATE warehouse_transfers SET status='returning' WHERE id IN ('OWN','ACCESS')");
  result=await loadWorkbench(state.adapter,actor,can('transfer:view','transfer:approve'),{now});
  assert.deepEqual(result.groups.find(group=>group.id==='transfer-return').tasks.map(task=>task.id),['OWN']);
  state.db.exec("UPDATE warehouse_user_access SET can_view=0 WHERE id='A'");
  assert.equal((await loadWorkbench(state.adapter,actor,can('transfer:view','transfer:approve'),{now})).totalTasks,1);
  assert.equal(state.writes,0);state.db.close();
});

test('module summary uses the whole date range, helper time once, and never calls module output finished production',async()=>{
  const state=setup();state.db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('HELPER','H','کمکی')");
  const insert=state.db.prepare("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES(?,?,'اصلی','ماژول','محصول','ORDER',100,99,'08:00','09:00',60)");
  for(let i=0;i<250;i++)insert.run('M-'+i,'1405/07/10');insert.run('PRIOR','1405/07/09');insert.run('BEFORE','1405/06/31');insert.run('GREGORIAN','2026-10-02');
  state.db.exec("INSERT INTO module_record_helpers(id,module_record_id,personnel_id,name_snapshot,start_time,end_time,actual_minutes,created_by_user_id) VALUES('H','M-0','HELPER','کمکی','08:00','08:30',30,'LOCAL')");
  const inspect=async(period)=>loadWorkbench(state.adapter,user('SELF'),can('module:view'),{now,period});
  let result=await inspect('today');assert.equal(result.metrics[0].value,251);assert.equal(result.metrics[1].value,251.5);
  assert.match(result.metrics[0].detail,/نه تعداد محصول نهایی/);
  result=await inspect('month');assert.equal(result.metrics[0].value,252);assert.equal(result.metrics[1].value,252.5);
  assert.equal((await loadWorkbench(state.adapter,user('SELF'),can(),{now})).metrics.length,0);
  assert.equal(state.writes,0);state.db.close();
});

test('QC and finance summary use dated source records, and permissions hide amounts',async()=>{
  const state=setup();
  const finance=readFileSync(new URL('app/api/finance/route.ts',root),'utf8');
  for(const sql of finance.matchAll(/d1\.prepare\(`(CREATE TABLE IF NOT EXISTS finance_[^`]+)`\)/g))state.db.exec(sql[1]);
  state.db.exec("INSERT INTO finance_accounts(id,name,account_type,created_by_user_id,created_by_name) VALUES('A','محلی','petty_cash','LOCAL','همکار');INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,credit,created_by_user_id,created_by_name) VALUES('T','A','1405/07/10','payment',0,12345,'LOCAL','همکار'),('OLD','A','1405/06/01','receipt',100000,0,'LOCAL','همکار')");
  state.db.exec("INSERT INTO qc_inspections(id,inspection_no,template_id,template_name,stage,product_name,result,inspected_by_user_id,inspected_by_name,inspected_at) VALUES('Q','Q','T','محلی','imported','قطعه','pass','LOCAL','همکار','2026-10-02 08:00:00')");
  const result=await loadWorkbench(state.adapter,user('SELF'),can('finance:view','qc-inspections:view'),{now});
  assert.equal(result.metrics.find(metric=>metric.id==='finance-expenses').value,12345);
  assert.equal(result.metrics.find(metric=>metric.id==='finance-receipts').value,0);
  assert.equal(result.metrics.find(metric=>metric.id==='qc-inspections').value,1);
  assert.equal((await loadWorkbench(state.adapter,user('SELF'),can('qc-inspections:view'),{now})).metrics.some(metric=>metric.id.startsWith('finance-')),false);
  assert.equal(state.writes,0);state.db.close();
});

test('injection work follows its assigned actor even when the plan date has passed',async()=>{
  const state=setup();const insert=state.db.prepare("INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,status,announced_by_user_id,announced_by_name) VALUES(?,'هفته','محصول',10,?,'LOCAL','همکار')");
  insert.run('APPROVE','pending_approval');insert.run('EXECUTE','approved');insert.run('DONE','completed');
  let result=await loadWorkbench(state.adapter,user('usr-yazdan'),can('injection-plan:view','injection-plan:approve'),{now});assert.equal(result.totalTasks,1);
  result=await loadWorkbench(state.adapter,user('EXECUTOR'),can('injection-plan:view','injection-plan:record'),{now,executorId:'EXECUTOR'});assert.equal(result.totalTasks,1);assert.equal(result.groups[0].tasks[0].id,'EXECUTE');
  assert.equal((await loadWorkbench(state.adapter,user('OTHER'),can('injection-plan:view','injection-plan:record'),{now,executorId:'EXECUTOR'})).totalTasks,0);
  state.db.close();
});

test('calendar changes at Tehran midnight; links keep exact record identities and shortcuts fail closed',()=>{
  assert.equal(workbenchPeriod('today',new Date('2026-10-01T21:00:00Z')).today,'1405/07/10');
  assert.equal(workbenchPeriod('today',new Date('2026-10-01T20:00:00Z')).today,'1405/07/09');
  assert.throws(()=>workbenchPeriod('all'),/بازه/);
  assert.equal(workbenchDisplayDate('2026-10-01 21:00:00'),'۱۴۰۵/۰۷/۱۰');
  assert.equal(workbenchDisplayDate('1405/07/10'),'۱۴۰۵/۰۷/۱۰');
  assert.equal(workbenchTarget({targetView:'transfer',id:'QR',targetRecordType:'quality-release'}),'/?view=transfer&release=QR');
  assert.equal(workbenchTarget({targetView:'purchase',id:'P & 1'}),'/?view=purchase&request=P+%26+1');
  assert.equal(workbenchTarget({targetView:'injection-plan',id:'IP',section:'schedule'}),'/?view=injection-plan&task=IP&injection=schedule');
  const shortcuts=workbenchShortcuts(user('SELF','سرپرست تولید'),new Set(['module','chat','profile']));
  assert.ok(shortcuts.every(shortcut=>['module','chat','profile'].includes(shortcut.view)));
  assert.equal(shortcuts[0].view,'module');
});

test('workbench API rejects anonymous, invalid period and another role group without writes',async()=>{
  const state=setup(),actor=user('usr-abdoli'),permissions=can('purchase:view','purchase:approve');
  globalThis.__workbenchTest={adapter:state.adapter,actor,permissions,auth:true};
  const url=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
  let source=readFileSync(new URL('app/api/workbench/route.ts',root),'utf8');
  source=source.replace("'../../../db/runtime-schema'",JSON.stringify(url('export const getRuntimeD1=()=>globalThis.__workbenchTest.adapter;')))
    .replace("'../../../db/auth'",JSON.stringify(url("export const requireSessionUser=async()=>{if(!globalThis.__workbenchTest.auth)throw Error('AUTH_REQUIRED');return globalThis.__workbenchTest.actor;};export const hasRolePermission=async(user,view,action)=>globalThis.__workbenchTest.permissions(view,action);export const isProductionManager=()=>false;")))
    .replace(/'\.\.\/\.\.\/lib\/([^']+)'/g,(_,file)=>JSON.stringify(new URL('app/lib/'+file,root).href));
  const route=await import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
  let response=await route.GET(new Request('http://local/api/workbench?userId=usr-milad-zamani'));assert.equal(response.status,200);assert.equal((await response.json()).userId,'usr-abdoli');
  assert.equal((await route.GET(new Request('http://local/api/workbench?group=purchase-approve'))).status,403);
  assert.equal((await route.GET(new Request('http://local/api/workbench?period=all'))).status,400);
  assert.equal((await route.GET(new Request('http://local/api/workbench?offset=-1'))).status,400);
  globalThis.__workbenchTest.auth=false;assert.equal((await route.GET(new Request('http://local/api/workbench'))).status,401);
  assert.equal(state.writes,0);state.db.close();
});


test('all-role workbench avoids large compound SELECTs and keeps every source in one read-only batch',async()=>{
  const state=setup();
  const originalPrepare=state.adapter.prepare.bind(state.adapter),originalBatch=state.adapter.batch.bind(state.adapter);
  let batchCalls=0,statementCount=0;
  state.adapter.prepare=(sql)=>{
    assert.ok(!sql.includes('UNION ALL'),'D1 must not receive a large compound SELECT');
    return originalPrepare(sql);
  };
  state.adapter.batch=async rows=>{batchCalls++;statementCount=rows.length;return originalBatch(rows);};
  const result=await loadWorkbench(state.adapter,user('usr-yazdan','سرپرست تولید'),()=>true,{executorId:'usr-yazdan',globalWarehouse:true,qaOwner:true,now});
  assert.ok(result.groups.length>=8,'exercise all operational groups after removing the two obsolete QC approval queues');
  assert.equal(result.groups.some(group=>['quality-review','transfer-quality'].includes(group.id)),false);
  assert.equal(batchCalls,1);
  assert.equal(statementCount,result.groups.length*2);
  assert.equal(result.totalTasks,0);
  assert.equal(state.writes,0);
});

test('assigned NCR deadlines are ordered before limiting the actionable preview',async()=>{
  const state=setup();
  const insert=state.db.prepare("INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,status,assigned_to_user_id,due_date,created_by_user_id,created_by_name,created_at) VALUES(?,?,'I','R','محصول','rework_assigned','SELF',?,'LOCAL','همکار',?)");
  for(let i=0;i<6;i++)insert.run('N'+i,'N'+i,'1405/08/01','2026-09-01');
  insert.run('URGENT','URGENT','۱۴۰۵/۰۷/۰۱','2026-10-01');
  const result=await loadWorkbench(state.adapter,user('SELF','QC'),can('nonconformities:view'),{now});
  assert.equal(result.groups[0].tasks[0].id,'URGENT');
  assert.equal(result.totalTasks,7);assert.equal(state.writes,0);
  state.db.close();
});

test('cleanroom workbench actions belong only to exact active Vahedi custody and explicit approval',async()=>{
 const state=setup();
 try{
  state.db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','fixture-vahedi','واحدی','برنامه‌ریزی');
   INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('WC','WH-CLEAN','کلین‌روم','usr-vahedi'),('OTHER','OTHER-CLEAN','دیگر','usr-vahedi');
   INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_approve) VALUES('OLD','WC','usr-ghavamzadeh',1,1);`);
  const insert=state.db.prepare(`INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name) VALUES(?,?,'','','محصول','',0,?,'1405/07/10','supervisor','سرپرست')`);
  insert.run('CR','CR','WC');insert.run('FOREIGN','FOREIGN','OTHER');
  const permissions=can('cleanroom-requests:view','cleanroom-requests:approve');
  const load=(actor,permission=permissions)=>loadWorkbench(state.adapter,actor,permission,{now,qaOwner:true,globalWarehouse:true});
  assert.equal((await load(user('usr-ghavamzadeh','سرپرست انبارها'))).totalTasks,0);
  assert.equal((await load(user('usr-milad-zamani','مدیر تولید'))).totalTasks,0);
  assert.equal((await load(user('usr-vahedi'),can('cleanroom-requests:view'))).totalTasks,0);
  let result=await load(user('usr-vahedi'));assert.equal(result.totalTasks,1);assert.equal(result.groups[0].tasks[0].id,'CR');
  state.db.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'");assert.equal((await load(user('usr-vahedi'))).totalTasks,0);
  state.db.exec("UPDATE factory_users SET is_active=1 WHERE id='usr-vahedi';UPDATE warehouses SET is_active=0 WHERE id='WC'");assert.equal((await load(user('usr-vahedi'))).totalTasks,0);
  state.db.exec("UPDATE warehouses SET is_active=1,keeper_user_id='usr-ghavamzadeh' WHERE id='WC'");assert.equal((await load(user('usr-vahedi'))).totalTasks,0);assert.equal((await load(user('usr-ghavamzadeh','سرپرست انبارها'))).totalTasks,0);
  assert.equal(state.writes,0);
 }finally{state.db.close();}
});

test('cleanroom warehouse workbench receipt and dispatch reject global keeper bypass without changing other warehouses',async()=>{
 const state=setup();try{
 state.db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','fixture-vahedi','واحدی','برنامه‌ریزی');
 INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('WC','WH-CLEAN','کلین‌روم','usr-vahedi'),('RAW','WH-RAW','مواد','usr-ghavamzadeh');
 INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,status,qc_status) VALUES('OUT','OUT','WC','RAW','I','قطعه','عدد',2,'S','سرپرست','requested','approved'),('IN','IN','RAW','WC','I','قطعه','عدد',2,'S','سرپرست','dispatched','approved'),('RAW-OUT','RAW-OUT','RAW','WC','I','قطعه','عدد',2,'S','سرپرست','requested','approved');
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,status,created_by_user_id,created_by_name) VALUES('Q-C','Q-C','production','S','WC','قطعه','عدد',2,'qc_approved','S','تست'),('Q-R','Q-R','production','S','RAW','قطعه','عدد',2,'qc_approved','S','تست');`);
 const inspect=async(id,permission=can('transfer:view','transfer:approve'))=>loadWorkbench(state.adapter,user(id,'سرپرست انبارها'),permission,{now,globalWarehouse:true,qaOwner:true});
 let result=await inspect('usr-ghavamzadeh');assert.equal(result.totalTasks,2);assert.deepEqual(result.groups.flatMap(g=>g.tasks.map(t=>t.id)).sort(),['Q-R','RAW-OUT']);
 result=await inspect('usr-vahedi');assert.equal(result.totalTasks,5);
 assert.equal((await inspect('usr-vahedi',can('transfer:view'))).totalTasks,0);
 state.db.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'");assert.equal((await inspect('usr-vahedi')).totalTasks,2);
 assert.equal(state.writes,0);
 }finally{state.db.close();}
});

test('manual buyer confirmation-wait remains in buyer follow-up without entering manager approvals',async()=>{const s=setup();try{addPurchase(s.db,'WAIT','awaiting_confirmation');addPurchase(s.db,'BUY','purchasing');const buyer=await loadWorkbench(s.adapter,user('usr-saghian','نقش محلی','همکار محلی',['buy']),can('purchase:view','purchase:record','purchase:buy:view'),{now});assert.deepEqual(buyer.groups.flatMap(g=>g.tasks.map(t=>t.id)).sort(),['BUY','WAIT']);const manager=await loadWorkbench(s.adapter,user('usr-milad-zamani','نقش محلی','همکار محلی',['decision']),can('purchase:view','purchase:approve','purchase:decision:view'),{now});assert.equal(manager.totalTasks,0);assert.equal(s.writes,0);}finally{s.db.close();}});


test('dashboard task and metric sources fail independently without cross-part reads',async()=>{
 const state=setup();addPurchase(state.db,'P');
 const actor=user('usr-milad-zamani','نقش محلی','همکار محلی',['decision']),permission=can('purchase:view','purchase:approve','purchase:decision:view','finance:view');
 const original=state.adapter.prepare;
 state.adapter.prepare=function(sql){if(sql.includes('FROM finance_transactions f'))throw new Error('metric source offline');return original(sql);};
 try{
 const tasks=await loadWorkbench(state.adapter,actor,permission,{now,part:'tasks'});
 assert.equal(tasks.totalTasks,1);assert.deepEqual(tasks.metrics,[]);
 await assert.rejects(()=>loadWorkbench(state.adapter,actor,permission,{now,part:'metrics'}),/metric source offline/);
 assert.equal(state.writes,0);
 }finally{state.db.close();}
});

test('workbench week starts Saturday in Tehran across a Gregorian date boundary',()=>{
 const range=workbenchPeriod('week',new Date('2026-10-02T21:00:00Z'));
 assert.equal(range.start,range.today);assert.equal(range.gregorianStart,'2026/10/03');
 const friday=workbenchPeriod('week',new Date('2026-10-02T09:00:00Z'));
 assert.equal(friday.gregorianStart,'2026/09/26');assert.equal(friday.gregorianEnd,'2026/10/02');
});


test('role KPI metadata, deadline drilldowns and source drilldowns reconcile without writes',async()=>{
 const state=setup();
 try{
  const sql="INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,status,assigned_to_user_id,due_date,created_by_user_id,created_by_name) VALUES(?,?,'I','R','محصول','rework_assigned',?,?,'LOCAL','همکار')";
  const insert=state.db.prepare(sql);insert.run('LATE','LATE','SELF','1405/07/01');insert.run('TODAY','TODAY','SELF','1405/07/10');insert.run('FOREIGN','FOREIGN','OTHER','1405/07/01');
  const permission=can('nonconformities:view');const result=await loadWorkbench(state.adapter,user('SELF','QC'),permission,{now,part:'metrics'});
  assert.equal(result.metrics.length,3);assert.equal(result.metrics.find(m=>m.id==='open-tasks').value,2);assert.equal(result.metrics.find(m=>m.id==='overdue-tasks').value,1);
  for(const metric of result.metrics){assert.ok(metric.scope);assert.ok(metric.calculation);assert.equal(metric.period.zone,'Asia/Tehran');assert.ok(metric.drilldown);}
  const detail=await loadWorkbench(state.adapter,user('SELF','QC'),permission,{now,filter:'overdue',part:'tasks'});assert.equal(detail.totalTasks,1);assert.deepEqual(detail.groups.flatMap(g=>g.tasks).map(t=>t.id),['LATE']);
  state.db.exec("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,credit,description,created_by_user_id,created_by_name) VALUES('IN','A','1405/07/10','receipt',50,0,'داخل بازه','LOCAL','LOCAL'),('OUT','A','1405/07/09','receipt',70,0,'خارج بازه','LOCAL','LOCAL')");
  const finance=await loadWorkbench(state.adapter,user('SELF'),can('finance:view'),{now,metric:'finance-receipts'});assert.equal(finance.detail.total,1);assert.equal(finance.detail.rows[0].id,'IN');assert.equal(finance.detail.rows[0].value,50);
  await assert.rejects(()=>loadWorkbench(state.adapter,user('OTHER'),permission,{now,metric:'finance-receipts'}),/WORKBENCH_GROUP_DENIED/);assert.equal(state.writes,0);
 }finally{state.db.close();}
});


test('NCR preview never hides overdue Gregorian dates behind four future Jalali deadlines',async()=>{
 const state=setup();try{
 const insert=state.db.prepare("INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,status,assigned_to_user_id,due_date,created_by_user_id,created_by_name) VALUES(?,?,'I','R','محصول','rework_assigned','SELF',?,'LOCAL','همکار')");
 for(let i=0;i<4;i++)insert.run('F'+i,'F'+i,'1405/09/01');insert.run('LATE','LATE','2026-11-01');
 const result=await loadWorkbench(state.adapter,user('SELF','QC'),can('nonconformities:view'),{now:new Date('2026-11-07T10:00:00Z')});assert.equal(result.totalTasks,5);assert.equal(result.groups[0].tasks[0].id,'LATE');assert.equal(result.groups[0].tasks.length,4);assert.equal(state.writes,0);
 }finally{state.db.close();}
});


test('QC KPI and drilldown assign UTC inspection instants to Tehran day with exclusive end',async()=>{
 const state=setup();try{
 const insert=state.db.prepare("INSERT INTO qc_inspections(id,inspection_no,template_id,template_name,stage,product_name,result,inspected_by_user_id,inspected_by_name,inspected_at) VALUES(?,?,'T','قالب','in_process','محصول','accepted','LOCAL','همکار',?)");
 insert.run('BEFORE','BEFORE','2026-11-06 20:29:59');insert.run('IN','IN','2026-11-06 21:00:00');insert.run('END','END','2026-11-07 20:30:00');
 const options={now:new Date('2026-11-07T00:00:00Z')},permission=can('qc-inspections:view');
 const result=await loadWorkbench(state.adapter,user('QC','QC'),permission,options);assert.equal(result.metrics.find(m=>m.id==='qc-inspections').value,1);
 const detail=await loadWorkbench(state.adapter,user('QC','QC'),permission,{...options,metric:'qc-inspections'});assert.equal(detail.detail.total,1);assert.equal(detail.detail.rows[0].id,'IN');assert.equal(state.writes,0);
 }finally{state.db.close();}
});

test('finance details exclude the opposite movement type',async()=>{
 const state=setup();
 try{
  state.db.exec("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,credit,description,created_by_user_id,created_by_name) VALUES('IN','A','1405/07/10','receipt',50,0,'دریافت','LOCAL','محلی'),('OUT','A','1405/07/10','payment',0,20,'پرداخت','LOCAL','محلی')");
  const receipts=await loadWorkbench(state.adapter,user('LOCAL'),can('finance:view'),{now,metric:'finance-receipts'});
  assert.equal(receipts.detail.total,1);
  assert.deepEqual(receipts.detail.rows.map(row=>row.id),['IN']);
  assert.equal(receipts.detail.rows[0].value,50);
  const expenses=await loadWorkbench(state.adapter,user('LOCAL'),can('finance:view'),{now,metric:'finance-expenses'});
  assert.equal(expenses.detail.total,1);
  assert.deepEqual(expenses.detail.rows.map(row=>row.id),['OUT']);
  assert.equal(expenses.detail.rows[0].value,20);
  assert.equal(state.writes,0);
 }finally{state.db.close();}
});
