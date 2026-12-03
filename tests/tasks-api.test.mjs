import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {TASK_SCHEMA_STATEMENTS,taskMigrationSql,TASK_REPORT_SCHEMA_STATEMENTS,taskReportMigrationSql} from '../app/lib/task-schema.mjs';
import {releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import {chartSource} from '../app/lib/org-chart-publication.mjs';

const root=new URL('../',import.meta.url),moduleUrl=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
let db,actor,denied,audits;
// Real D1 rejects a placeholder/bind mismatch (node:sqlite silently binds NULL), so fail loudly here too.
const placeholders=sql=>(sql.replace(/'[^']*'/g,'').match(/\?/g)||[]).length;
const adapter={prepare(sql){let args=[];return {sql,bind(...values){if(placeholders(sql)!==values.length)throw new Error(`Wrong number of parameter bindings: ${placeholders(sql)} vs ${values.length} in ${sql.slice(0,80)}`);args=values;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},
 async batch(statements){db.exec('BEGIN');try{const results=[];for(const row of statements)results.push(/^\s*(SELECT|PRAGMA)/i.test(row.sql)?await row.all():await row.run());db.exec('COMMIT');return results;}catch(error){db.exec('ROLLBACK');throw error;}}};
const r2Objects=new Map();
globalThis.__tasks={adapter,get user(){return actor;},can:(view,action)=>!denied.has(view+':'+action),audit:event=>audits.push(event),
 env:{BPA_FILES:{head:async key=>r2Objects.has(key)?{customMetadata:r2Objects.get(key)}:null}}};
const routeUrl=new URL('app/api/tasks/route.ts',root);
const source=readFileSync(routeUrl,'utf8')
 .replace('"cloudflare:workers"',JSON.stringify(moduleUrl('export const env=globalThis.__tasks.env;')))
 .replace('"../../../db"',JSON.stringify(moduleUrl('export const getD1=()=>globalThis.__tasks.adapter;')))
 .replace('"../../../db/auth"',JSON.stringify(moduleUrl("export const requireSessionUser=async()=>{if(!globalThis.__tasks.user)throw Error('AUTH_REQUIRED');return globalThis.__tasks.user;};export const requireRolePermission=async(u,v,a='view')=>{if(!globalThis.__tasks.can(v,a))throw Error('ROLE_PERMISSION_DENIED');};")))
 .replace('"../../../db/audit"',JSON.stringify(moduleUrl('export const writeAudit=async(u,e)=>globalThis.__tasks.audit(e);')))
 .replace('"../../lib/system-access.mjs"',JSON.stringify(moduleUrl('export const isSystemOwner=u=>Boolean(u?.owner);export const isFactoryManager=u=>Boolean(u?.factoryManager);')))
 .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,path)=>JSON.stringify(new URL(path,routeUrl).href));
const api=await import(moduleUrl(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const store=await import('../app/lib/task-store.mjs');
const users={fm:{id:'u-fm',displayName:'مدیر کارخانه',roleTitle:'مدیر کارخانه',factoryManager:true},pm:{id:'u-pm',displayName:'مدیر تولید',roleTitle:'مدیر تولید'},
 sup:{id:'u-sup',displayName:'سرپرست تولید',roleTitle:'سرپرست تولید'},op:{id:'u-op',displayName:'اپراتور',roleTitle:'اپراتور'},out:{id:'u-out',displayName:'بیرونی',roleTitle:'انباردار'}};
const as=key=>{actor=users[key];};
const get=async query=>{const response=await api.GET(new Request('http://local.invalid/api/tasks?'+new URLSearchParams(query)));return {status:response.status,body:await response.json()};};
const post=async payload=>{const response=await api.POST(new Request('http://local.invalid/api/tasks',{method:'POST',body:JSON.stringify(payload)}));return {status:response.status,body:await response.json()};};

function setup(){
 db?.close();db=new DatabaseSync(':memory:');denied=new Set();audits=[];r2Objects.clear();store.resetTaskSchemaCache();
 for(const file of readdirSync(new URL('drizzle/',root)).filter(file=>/^\d{4}_.+\.sql$/.test(file)).sort())db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES
  ('u-fm','fm','مدیر کارخانه','مدیر کارخانه',1),('u-pm','pm','مدیر تولید','مدیر تولید',1),('u-sup','sup','سرپرست تولید','سرپرست تولید',1),
  ('u-op','op','اپراتور','اپراتور',1),('u-out','out','بیرونی','انباردار',1);
 INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active) VALUES
  ('P-FM','1','مدیر کارخانه','مدیریت','مدیر',1),('P-PM','2','مدیر تولید','تولید','مدیر',1),('P-SUP','3','سرپرست تولید','تولید','سرپرست',1),
  ('P-OP','4','اپراتور','تولید','اپراتور',1),('P-OUT','5','بیرونی','انبار','انباردار',1);
 INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('u-fm','P-FM','t'),('u-pm','P-PM','t'),('u-sup','P-SUP','t'),('u-op','P-OP','t'),('u-out','P-OUT','t');
 INSERT INTO hr_positions(id,title,parent_id,is_final_approver) VALUES('POS-FM','مدیر کارخانه','',1),('POS-PM','مدیر تولید','POS-FM',0),('POS-SUP','سرپرست تولید','POS-PM',0),('POS-OP','اپراتور تزریق','POS-SUP',0),('POS-OUT','انباردار','',0);
 INSERT INTO hr_position_assignments(id,position_id,personnel_id) VALUES('A1','POS-FM','P-FM'),('A2','POS-PM','P-PM'),('A3','POS-SUP','P-SUP'),('A4','POS-OP','P-OP'),('A5','POS-OUT','P-OUT');`);
}
async function seedTask(extra={}){
 as('pm');
 const project=await post({action:'create-project',title:'راه‌اندازی خط تزریق ۲',memberUserIds:['u-sup','u-op']});
 assert.equal(project.status,200,JSON.stringify(project.body));
 const task=await post({action:'create-task',projectId:project.body.result,title:'جبران تأخیر دستور تولید MO-3307',assigneePositionId:'POS-OP',checklist:['تنظیم قالب'],...extra});
 assert.equal(task.status,200,JSON.stringify(task.body));
 return {projectId:project.body.result,taskId:task.body.result};
}

test('0143 is additive, registered for the host release, and matches the runtime schema',()=>{
 const lf=value=>value.replace(/\r\n/g,'\n'),sql=lf(readFileSync(new URL('drizzle/0143_tasks_projects.sql',root),'utf8'));
 assert.equal(sql,taskMigrationSql());
 assert.equal(lf(readFileSync(new URL('deployment/node-host/release-migrations/0143_tasks_projects.sql',root),'utf8')),sql);
 assert.deepEqual(releaseMigrations.find(row=>row.id==='0143-tasks-projects'),{id:'0143-tasks-projects',file:'0143_tasks_projects.sql',mode:'additive'});
 for(const statement of TASK_SCHEMA_STATEMENTS)assert.match(statement,/^CREATE (UNIQUE )?(TABLE|INDEX) IF NOT EXISTS (task|idx_task)/);
 assert.doesNotMatch(sql,/\b(ALTER|DROP|DELETE|UPDATE|INSERT)\b/i);
 setup();
 const before=db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'task%' AND name NOT LIKE 'idx_task%' ORDER BY name").all();
 db.exec(sql);db.exec(sql);
 assert.deepEqual(db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'task%' AND name NOT LIKE 'idx_task%' ORDER BY name").all(),before);
});

test('the task picker resolves current published titles while retaining unassigned people and existing position IDs',async()=>{
 setup();as('pm');
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES
  ('u-unassigned','unassigned','همکار بی‌جایگاه','نقش قدیمی',1),('u-inactive','inactive','همکار غیرفعال','نقش قدیمی',0);
  INSERT INTO hr_positions(id,title) VALUES('POS-VACANT','بدون متصدی');`);
 const positions=[{id:10,title:'سرپرست نت',holders:[{type:'person',id:'P-SUP'}]},
  {id:11,title:'مسئول نگهداری',holders:[{type:'account',id:'u-sup'}]}];
 db.prepare('INSERT INTO org_chart_publications(source_hash,revision,holders_json,created_by_user_id) VALUES(?,?,?,?)')
  .run(chartSource,'fixture-chart',JSON.stringify({positions}),'u-pm');
 const response=await get({scope:'directory'});
 assert.equal(response.status,200);
 const {users,positions:assignable}=response.body;
 assert.deepEqual(users.find(u=>u.id==='u-sup').positionTitles,['سرپرست نت','مسئول نگهداری']);
 assert.deepEqual(users.find(u=>u.id==='u-unassigned').positionTitles,[]);
 assert.equal(users.some(u=>u.id==='u-inactive'),false);
 assert.deepEqual(assignable.find(p=>p.id==='POS-SUP').holders,[{userId:'u-sup',name:'سرپرست تولید'}]);
 assert.deepEqual(assignable.find(p=>p.id==='POS-VACANT').holders,[],'already selected vacant IDs are still readable');
 denied.add('dashboard:tasks:view');
 assert.equal((await get({scope:'directory'})).status,403);
});

test('creating a task by position adds the org-chart supervisor as follower and opens one task conversation',async()=>{
 setup();
 const {taskId,projectId}=await seedTask();
 const followers=db.prepare('SELECT user_id,reason FROM task_followers WHERE task_id=? ORDER BY user_id').all(taskId).map(row=>[row.user_id,row.reason]);
 assert.deepEqual(followers,[['u-pm','creator'],['u-sup','supervisor']]);
 const conversation=db.prepare('SELECT c.id,c.type FROM conversations c JOIN tasks t ON t.conversation_id=c.id WHERE t.id=?').get(taskId);
 assert.equal(conversation.type,'task');
 assert.deepEqual(db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id=? ORDER BY user_id').all(conversation.id).map(row=>row.user_id),['u-op','u-pm','u-sup']);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id='u-op' AND target_view='tasks' AND dedupe_key LIKE 'task-assigned:%'").get().n,1);
 as('op');
 const overview=await get({scope:'overview'});
 assert.equal(overview.status,200);
 assert.equal(overview.body.counters.open,1);
 assert.equal(overview.body.tasks[0].assigneePositionTitle,'اپراتور تزریق');
 assert.equal(overview.body.tasks[0].mine,true);
 assert.equal(overview.body.projects[0].id,projectId);
 assert.ok(audits.some(event=>event.action==='create-task'&&event.entityId===taskId));
});

test('visibility follows the org chart and fails closed for outsiders and denied roles',async()=>{
 setup();
 const {taskId,projectId}=await seedTask();
 as('out');
 assert.equal((await get({scope:'task',taskId})).status,404);
 assert.equal((await post({action:'update-task',taskId,status:'done'})).status,404);
 assert.equal((await get({scope:'project',projectId})).status,404);
 assert.equal((await get({scope:'overview'})).body.tasks.length,0);
 as('fm');
 const detail=await get({scope:'task',taskId});
 assert.equal(detail.status,200);assert.equal(detail.body.access.edit,true);
 as('sup');
 assert.equal((await get({scope:'task',taskId})).body.access.edit,true);
 denied.add('dashboard:tasks:view');
 assert.equal((await get({scope:'overview'})).status,403);
 assert.equal((await post({action:'create-task',title:'x'})).status,403);
});

test('assignee moves a card to done, a plain follower cannot, and stale revisions conflict',async()=>{
 setup();
 const {taskId}=await seedTask();
 as('pm');
 assert.equal((await post({action:'set-followers',taskId,followerUserIds:['u-out']})).status,200);
 as('out');
 assert.equal((await get({scope:'task',taskId})).status,200);
 assert.equal((await post({action:'update-task',taskId,status:'done'})).status,403);
 as('op');
 const moved=await post({action:'move-task',taskId,status:'done',expectedRevision:1});
 assert.equal(moved.status,200,JSON.stringify(moved.body));
 const row=db.prepare('SELECT status,completed_by_user_id,revision FROM tasks WHERE id=?').get(taskId);
 assert.deepEqual([row.status,row.completed_by_user_id,row.revision],['done','u-op',2]);
 assert.equal((await post({action:'update-task',taskId,status:'doing',expectedRevision:1})).status,409);
 const undo=await post({action:'update-task',taskId,status:'todo',expectedRevision:2});
 assert.equal(undo.status,200);
 assert.equal(db.prepare('SELECT completed_at FROM tasks WHERE id=?').get(taskId).completed_at,'');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id='u-pm' AND dedupe_key LIKE 'task-done:%'").get().n,1);
});

test('checklist, links and validation keep who and when',async()=>{
 setup();
 const {taskId}=await seedTask();
 as('sup');
 const item=await post({action:'add-checklist',taskId,title:'تولید ۱۸۰ عدد',assigneeUserId:'u-op'});
 assert.equal(item.status,200);
 as('op');
 assert.equal((await post({action:'toggle-checklist',itemId:item.body.result})).status,200);
 const row=db.prepare('SELECT is_done,done_by_name,done_at FROM task_checklist_items WHERE id=?').get(item.body.result);
 assert.equal(row.is_done,1);assert.equal(row.done_by_name,'اپراتور');assert.ok(row.done_at);
 as('sup');
 assert.equal((await post({action:'add-link',taskId,kind:'production-order',refId:'MO-3307',label:'دستور تولید'})).status,200);
 assert.equal((await post({action:'add-link',taskId,kind:'unknown',refId:'X'})).status,400);
 assert.equal((await post({action:'update-task',taskId,dueDate:'1405/09/03'})).status,400);
 assert.equal((await post({action:'create-task',title:'',assigneeUserId:'u-op'})).status,400);
 assert.equal((await post({action:'create-task',title:'دو مسئول',assigneeUserId:'u-op',assigneePositionId:'POS-OP'})).status,400);
 const detail=await get({scope:'task',taskId});
 assert.equal(detail.body.task.links[0].refId,'MO-3307');
 assert.equal(detail.body.checklist.length,2);
 assert.ok(detail.body.events.some(event=>event.action==='checklist-done'));
});

test('progress reports feed the daily report and position mentions reach holders as followers',async()=>{
 setup();
 const {taskId}=await seedTask();
 as('op');
 const report=await post({action:'add-report',taskId,body:'امروز ۲ از ۴ کالیبره شد @مدیر کارخانه',progressPercent:'۵۰',mentions:[{kind:'position',id:'POS-FM'}]});
 assert.equal(report.status,200,JSON.stringify(report.body));
 const daily=await get({scope:'daily'});
 assert.equal(daily.body.items.length,1);assert.equal(daily.body.items[0].progressPercent,50);
 as('sup');assert.equal((await get({scope:'daily',userId:'u-op'})).status,200);
 as('out');assert.equal((await get({scope:'daily',userId:'u-op'})).status,403);
 as('op');
 assert.equal((await post({action:'add-report',taskId,body:'گزارش شخصی',addToDaily:false})).status,200);
 assert.equal((await get({scope:'daily'})).body.items.length,1);
 as('fm');
 const box=await get({scope:'inbox'});
 assert.equal(box.body.unseenMentions,1);
 assert.equal(box.body.mentions[0].source,'task-report');
 assert.equal(box.body.mentions[0].viaPositionTitle,'مدیر کارخانه');
 assert.equal(db.prepare("SELECT reason FROM task_followers WHERE task_id=? AND user_id='u-fm'").get(taskId).reason,'mention');
 assert.equal((await post({action:'mentions-seen',mentionIds:[box.body.mentions[0].id]})).status,200);
 assert.equal((await get({scope:'inbox',unseen:'1'})).body.mentions.length,0);
 assert.equal((await get({scope:'task',taskId})).body.task.progress,50);
});

test('chat mentions widen task conversations (and project rooms), never other rooms',async()=>{
 setup();
 const {taskId}=await seedTask();
 const conversationId=db.prepare('SELECT conversation_id id FROM tasks WHERE id=?').get(taskId).id;
 db.exec(`INSERT INTO conversations(id,type,title,created_by_user_id,created_by_name) VALUES('G1','group','گروه تولید','u-pm','مدیر تولید');
  INSERT INTO conversation_members(id,conversation_id,user_id) VALUES('m1','G1','u-pm'),('m2','G1','u-sup');`);
 const context=await store.taskContext(adapter,users.pm);
 assert.equal(await store.recordChatMentions(adapter,context,{conversationId:'G1',messageId:'MSG-1',body:'@بیرونی سلام',mentions:[{kind:'user',id:'u-out'},{kind:'user',id:'u-sup'}]}),1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM conversation_members WHERE conversation_id='G1' AND user_id='u-out'").get().n,0);
 assert.equal(await store.recordChatMentions(adapter,context,{conversationId,messageId:'MSG-2',body:'@بیرونی لطفاً بررسی کن',mentions:[{kind:'user',id:'u-out'}]}),1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM conversation_members WHERE conversation_id=? AND user_id='u-out'").get(conversationId).n,1);
 const mention=db.prepare("SELECT source,message_id,task_id FROM task_mentions WHERE user_id='u-out'").get();
 assert.deepEqual([mention.source,mention.message_id,mention.task_id],['chat','MSG-2',taskId]);
});

test('escalation climbs supervisor, manager and factory manager once each and reminders can be snoozed',async()=>{
 setup();
 const {taskId}=await seedTask();
 const today=new Date('2026-11-22T08:00:00Z');
 db.prepare("UPDATE tasks SET due_date='2026-11-20' WHERE id=?").run(taskId);
 let summary=await store.runTaskEscalations(adapter,today);
 assert.equal(db.prepare('SELECT escalation_level FROM tasks WHERE id=?').get(taskId).escalation_level,1);
 assert.deepEqual(db.prepare("SELECT user_id FROM task_reminders WHERE kind='escalation' ORDER BY user_id").all().map(row=>row.user_id),['u-sup']);
 db.prepare("UPDATE tasks SET due_date='2026-11-17' WHERE id=?").run(taskId);
 summary=await store.runTaskEscalations(adapter,today);
 assert.equal(db.prepare('SELECT escalation_level FROM tasks WHERE id=?').get(taskId).escalation_level,3);
 assert.deepEqual(db.prepare("SELECT user_id,level FROM task_reminders WHERE kind='escalation' AND dedupe_key LIKE '%2026-11-17%' ORDER BY level").all().map(row=>[row.user_id,row.level]),[['u-pm',2],['u-fm',3]],'raw due-date edits keep the reached level; the API resets it');
 const count=db.prepare('SELECT COUNT(*) n FROM task_reminders').get().n;
 await store.runTaskEscalations(adapter,today);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM task_reminders').get().n,count,'second run must not duplicate reminders');
 assert.ok(summary.checked>=1);
 as('op');
 let box=await get({scope:'inbox'});
 const overdue=box.body.reminders.find(row=>row.kind==='overdue');
 assert.ok(overdue);
 assert.equal((await post({action:'reminder-act',reminderId:overdue.id,choice:'later'})).status,200);
 box=await get({scope:'inbox'});
 assert.equal(box.body.reminders.some(row=>row.id===overdue.id),false);
 as('sup');
 const escalated=(await get({scope:'inbox'})).body.reminders.find(row=>row.kind==='escalation');
 assert.equal((await post({action:'reminder-act',reminderId:escalated.id,choice:'done'})).status,200);
 assert.equal(db.prepare('SELECT status FROM tasks WHERE id=?').get(taskId).status,'done','«انجام شد» on an escalation card closes the task itself');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM task_reminders WHERE task_id=? AND status<>'done'").get(taskId).n,0,'closing the task closes every open reminder');
 as('op');
 assert.equal((await post({action:'reminder-act',reminderId:escalated.id,choice:'done'})).status,404);
});

test('project escalation settings are validated and only the owner manages them',async()=>{
 setup();
 const {projectId}=await seedTask();
 as('op');
 assert.equal((await post({action:'update-project',projectId,escalation:[{target:'supervisor',afterDays:2}]})).status,403);
 as('pm');
 assert.equal((await post({action:'update-project',projectId,escalation:[{target:'manager',afterDays:2},{target:'supervisor',afterDays:1}]})).status,400);
 assert.equal((await post({action:'update-project',projectId,escalation:[{target:'supervisor',afterDays:2},{target:'factory-manager',afterDays:4}]})).status,200);
 const project=(await get({scope:'project',projectId})).body.project;
 assert.deepEqual(project.escalation,[{target:'supervisor',afterDays:2},{target:'factory-manager',afterDays:4}]);
 assert.equal(project.members.length,3);
});

test('task bell notifications open the exact task or conversation', async()=>{
 const {assignmentRecordIdFromNotificationKey:target}=await import('../app/lib/notification-target.mjs');
 const dates=await import('../app/lib/task-dates.mjs');
 setup();as('pm');
 const taskId=(await post({action:'create-task',title:'هدف اعلان',assigneeUserId:'u-op'})).body.result;
 const assigned=db.prepare("SELECT dedupe_key k FROM user_notifications WHERE user_id='u-op' AND dedupe_key LIKE 'task-assigned:%'").get().k;
 assert.equal(target(assigned,'u-op'),taskId);
 as('op');assert.equal((await post({action:'update-task',taskId,status:'done'})).status,200);
 const done=db.prepare("SELECT dedupe_key k FROM user_notifications WHERE user_id='u-pm' AND dedupe_key LIKE 'task-done:%'").get().k;
 assert.equal(target(done,'u-pm'),taskId);
 assert.equal(target(`task-mention:task-report:${taskId}:TRP-1:u-sup`,'u-sup'),taskId);
 assert.equal(target('task-mention:chat:CNV-1:MSG-1:u-sup','u-sup'),'CNV-1');
 assert.equal(target(`task-escalation:${taskId}:2026-11-20:1:u-sup`,'u-sup'),taskId);
 assert.equal(dates.isoToJalali('2026-11-22'),'1405/09/01');
 assert.equal(dates.jalaliToIso('۱۴۰۵/۰۹/۰۳'),'2026-11-24');
 assert.equal(dates.jalaliToIso('1405/13/01'),'');
 assert.equal(dates.dueLabel('2026-11-21','2026-11-22'),'۱ روز از مهلت گذشته');
});

test('chat send records @position mentions for the assistant inbox without failing the message',async()=>{
 const chatUrl=new URL('app/api/chat/route.ts',root);
 const chatSource=readFileSync(chatUrl,'utf8')
  .replace('"../../../db"',JSON.stringify(moduleUrl('export const getD1=()=>globalThis.__tasks.adapter;')))
  .replace('"../../../db/auth"',JSON.stringify(moduleUrl("export const isProductionManager=()=>false;export const requireSessionUser=async()=>globalThis.__tasks.user;export const requireRolePermission=async(u,v,a='view')=>{if(!globalThis.__tasks.can(v,a))throw Error('ROLE_PERMISSION_DENIED');};")))
  .replace('"../../../db/audit"',JSON.stringify(moduleUrl('export const writeAudit=async()=>{};')))
  .replace('"../../../db/files"',JSON.stringify(moduleUrl('export const storePrivateAttachment=async()=>"";')))
  .replace('"../../lib/system-access.mjs"',JSON.stringify(moduleUrl('export const isSystemOwner=()=>false;export const isFactoryManager=u=>Boolean(u?.factoryManager);')))
  .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,path)=>JSON.stringify(new URL(path,chatUrl).href));
 const chat=await import(moduleUrl(ts.transpileModule(chatSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
 const send=async payload=>{const response=await chat.POST(new Request('http://local.invalid/api/chat',{method:'POST',body:JSON.stringify({action:'send',...payload})}));return {status:response.status,body:await response.json()};};
 setup();const {taskId}=await seedTask();
 const conversationId=db.prepare('SELECT conversation_id c FROM tasks WHERE id=?').get(taskId).c;
 as('pm');
 const sent=await send({conversationId,body:'@سرپرست تولید لطفاً پیگیری شود',mentions:[{kind:'position',id:'POS-SUP'},{kind:'user',id:'u-missing'}]});
 assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(sent.body.mentioned,1);assert.equal(sent.body.mentionWarning,'');
 db.exec(`INSERT INTO conversations(id,type,title,created_by_user_id,created_by_name) VALUES('G-CLOSED','group','گروه نمونه','u-pm','مدیر تولید');
  INSERT INTO conversation_members(id,conversation_id,user_id) VALUES('member-sender','G-CLOSED','u-pm');`);
 const outside=await send({conversationId:'G-CLOSED',body:'@همکار',mentions:[{kind:'user',id:'u-sup'}]});
 assert.equal(outside.status,200);assert.equal(outside.body.mentioned,0);assert.match(outside.body.mentionWarning,/هیچ گیرنده/);
 assert.ok(db.prepare("SELECT 1 FROM conversation_messages WHERE conversation_id='G-CLOSED' AND body='@همکار'").get());
 assert.equal(db.prepare("SELECT 1 FROM conversation_members WHERE conversation_id='G-CLOSED' AND user_id='u-sup'").get(),undefined);
 as('sup');
 const inboxed=(await get({scope:'inbox'})).body;
 assert.equal(inboxed.unseenMentions,1);
 const mention=inboxed.mentions[0];
 assert.equal(mention.conversationId,conversationId);assert.equal(mention.taskId,taskId);assert.equal(mention.viaPositionTitle,'سرپرست تولید');
 assert.equal(mention.messageId,sent.body.messages.at(-1).id);
 const key=db.prepare("SELECT dedupe_key k,target_view v FROM user_notifications WHERE user_id='u-sup' AND dedupe_key LIKE 'task-mention:%'").get();
 assert.equal(key.v,'chat');
 const {assignmentRecordIdFromNotificationKey:target}=await import('../app/lib/notification-target.mjs');
 assert.equal(target(key.k,'u-sup'),conversationId);
 assert.equal((await post({action:'mentions-seen',mentionIds:[mention.id]})).status,200);
 assert.equal((await get({scope:'inbox',unseen:'1'})).body.mentions.length,0);
 // A broken mention list never loses the message.
 as('pm');
 const plain=await send({conversationId,body:'بدون منشن'});assert.equal(plain.status,200);assert.equal(plain.body.mentioned,0);
 const bad=await send({conversationId,body:'منشن خراب',mentions:Array.from({length:30},(_,i)=>({kind:'user',id:'x'+i}))});
 assert.equal(bad.status,200);assert.ok(db.prepare("SELECT COUNT(*) n FROM conversation_messages WHERE body='منشن خراب'").get().n===1);
});

test('home scope gives «کارهای من» counters and only the user\'s open tasks, overdue first',async()=>{
 setup();
 const {taskId}=await seedTask();
 as('op');
 const home=await get({scope:'home'});
 assert.equal(home.status,200);
 assert.equal(home.body.counters.open,1);
 assert.deepEqual(home.body.tasks.map(task=>task.id),[taskId]);
 assert.equal(home.body.totalOpen,1);
 assert.match(home.body.today,/^\d{4}-\d{2}-\d{2}$/);
 assert.equal((await post({action:'update-task',taskId,status:'done'})).status,200);
 assert.equal((await get({scope:'home'})).body.tasks.length,0);
 as('out');
 assert.equal((await get({scope:'home'})).body.tasks.length,0);
});

test('anyone with task access assigns to anyone and creates projects, with no org-chart restriction',async()=>{
 setup();
 as('out');
 const project=await post({action:'create-project',title:'انبارگردانی پایان سال'});
 assert.equal(project.status,200,JSON.stringify(project.body));
 // «بیرونی» has no org-chart link to the factory manager, yet may give them a task.
 const task=await post({action:'create-task',projectId:project.body.result,title:'تأیید فهرست شمارش',assigneeUserId:'u-fm'});
 assert.equal(task.status,200,JSON.stringify(task.body));
 const byPosition=await post({action:'create-task',title:'بررسی قالب',assigneePositionId:'POS-SUP'});
 assert.equal(byPosition.status,200,JSON.stringify(byPosition.body));
 as('fm');
 assert.ok((await get({scope:'home'})).body.tasks.some(row=>row.id===task.body.result));
 denied.add('dashboard:tasks:view');
 as('op');
 assert.equal((await post({action:'create-project',title:'بدون دسترسی'})).status,403);
});

test('«انجام شد» on a reminder needs change rights on the task',async()=>{
 setup();
 const {taskId}=await seedTask();
 as('pm');
 assert.equal((await post({action:'set-followers',taskId,followerUserIds:['u-out']})).status,200);
 db.prepare(`INSERT INTO task_reminders(id,task_id,user_id,kind,level,detail,dedupe_key) VALUES('R-X',?,'u-out','overdue',0,'','x')`).run(taskId);
 as('out');
 assert.equal((await post({action:'reminder-act',reminderId:'R-X',choice:'done'})).status,403);
 assert.equal(db.prepare('SELECT status FROM tasks WHERE id=?').get(taskId).status,'todo');
});

test('each project has one «گروه پروژه» room in the existing chat tables that follows membership',async()=>{
 setup();
 const {projectId}=await seedTask();
 const roomId='CNV-PROJECT-'+projectId;
 const room=db.prepare('SELECT type,title FROM conversations WHERE id=?').get(roomId);
 assert.deepEqual({...room},{type:'project',title:'راه‌اندازی خط تزریق ۲'});
 const members=()=>db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id=? ORDER BY user_id').all(roomId).map(row=>row.user_id);
 assert.deepEqual(members(),['u-op','u-pm','u-sup']);
 as('pm');
 // Giving a project task to a non-member makes them a member and brings them into the room (like Mizito).
 assert.equal((await post({action:'create-task',projectId,title:'شمارش مواد',assigneeUserId:'u-out'})).status,200);
 assert.ok(db.prepare("SELECT 1 FROM task_project_members WHERE project_id=? AND user_id='u-out'").get(projectId));
 assert.deepEqual(members(),['u-op','u-out','u-pm','u-sup']);
 assert.equal((await post({action:'update-project',projectId,title:'خط تزریق ۲',memberUserIds:['u-op','u-out']})).status,200);
 assert.deepEqual(members(),['u-op','u-out','u-pm'],'a removed member leaves the room');
 assert.equal(db.prepare('SELECT title FROM conversations WHERE id=?').get(roomId).title,'خط تزریق ۲');
 as('op');
 const opened=await post({action:'project-chat',projectId});
 assert.equal(opened.status,200);assert.equal(opened.body.result,roomId);
 as('sup');
 assert.equal((await post({action:'project-chat',projectId})).status,404,'non-members cannot open the room');
 as('fm');
 assert.equal((await post({action:'project-chat',projectId})).status,200,'oversight may join the room');
 assert.ok(members().includes('u-fm'));
 assert.equal(audits.some(event=>event.action==='project-chat'),false);
});

test('0144 report threads migration is additive, registered and matches the runtime schema',()=>{
 const lf=value=>value.replace(/\r\n/g,'\n'),sql=lf(readFileSync(new URL('drizzle/0144_task_report_threads.sql',root),'utf8'));
 assert.equal(sql,taskReportMigrationSql());
 assert.equal(lf(readFileSync(new URL('deployment/node-host/release-migrations/0144_task_report_threads.sql',root),'utf8')),sql);
 assert.deepEqual(releaseMigrations.find(row=>row.id==='0144-task-report-threads'),{id:'0144-task-report-threads',file:'0144_task_report_threads.sql',mode:'additive'});
 for(const statement of TASK_REPORT_SCHEMA_STATEMENTS)assert.match(statement,/^CREATE (TABLE|INDEX) IF NOT EXISTS (task_report|idx_task_report)/);
 assert.doesNotMatch(sql,/\b(ALTER|DROP|DELETE|UPDATE|INSERT)\b/i);
 setup();
 const before=db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'task_report_%' AND name NOT LIKE 'idx_task_report_%' ORDER BY name").all();
 db.exec(sql);db.exec(sql);
 assert.deepEqual(db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'task_report_%' AND name NOT LIKE 'idx_task_report_%' ORDER BY name").all(),before);
});

test('«ثبت گزارش» keeps attachments, author-only edits with history, and one-level replies',async()=>{
 setup();
 const {taskId}=await seedTask({assigneeUserId:'u-op',assigneePositionId:''});
 const file=(owner,task=taskId,name='photo.jpg')=>{const key=`attachments/task/2026/${owner}-${name}`;r2Objects.set(key,{kind:'task',ownerUserId:owner,taskId:task});return {name,type:'image/jpeg',data:'r2:'+key,size:2048};};
 as('op');
 const mine=file('u-op');
 const first=await post({action:'add-report',taskId,body:'قالب نصب شد.',progressPercent:30,attachments:[mine]});
 assert.equal(first.status,200,JSON.stringify(first.body));
 // A report may be only files, but someone else's upload (or one for another task) is refused.
 assert.equal((await post({action:'add-report',taskId,body:'',attachments:[file('u-sup')]})).status,403);
 assert.equal((await post({action:'add-report',taskId,body:'x',attachments:[file('u-op','TSK-other','b.pdf')]})).status,403);
 assert.equal((await post({action:'add-report',taskId,body:'x',attachments:[{name:'a',data:'r2:attachments/chat/x',size:1}]})).status,400);
 assert.equal((await post({action:'add-report',taskId,body:'x',attachments:Array.from({length:6},(_,i)=>file('u-op',taskId,`f${i}.png`))})).status,400);
 const onlyFile=await post({action:'add-report',taskId,body:'',attachments:[file('u-op',taskId,'sheet.pdf')]});
 assert.equal(onlyFile.status,200,JSON.stringify(onlyFile.body));
 // Edits: author only, history kept, edited marker.
 assert.equal((await post({action:'edit-report',reportId:first.body.result,body:'قالب نصب و تست شد.'})).status,200);
 as('pm');
 assert.equal((await post({action:'edit-report',reportId:first.body.result,body:'تغییر مدیر'})).status,403);
 // Replies hang under a top-level report, notify its author and never feed the daily report.
 const reply=await post({action:'add-report',taskId,body:'عالی؛ عکس را دیدم.',parentReportId:first.body.result,progressPercent:90});
 assert.equal(reply.status,200,JSON.stringify(reply.body));
 assert.equal((await post({action:'add-report',taskId,body:'پاسخ به پاسخ',parentReportId:reply.body.result})).status,404);
 assert.ok(db.prepare("SELECT 1 FROM user_notifications WHERE user_id='u-op' AND dedupe_key LIKE 'task-report-reply:%'").get());
 const detail=(await get({scope:'task',taskId})).body;
 assert.equal(detail.reports.length,2,'replies are nested, not top-level');
 const top=detail.reports.find(row=>row.id===first.body.result);
 assert.equal(top.body,'قالب نصب و تست شد.');assert.ok(top.editedAt);
 assert.deepEqual(top.history.map(row=>row.previousBody),['قالب نصب شد.']);
 assert.deepEqual(top.attachments.map(row=>row.name),['photo.jpg']);
 assert.equal(top.canEdit,false,'only the author sees the edit action');
 assert.deepEqual(top.replies.map(row=>[row.authorName,row.body,row.progressPercent,row.addToDaily]),[['مدیر تولید','عالی؛ عکس را دیدم.',-1,false]]);
 assert.equal(detail.task.progress,30,'a reply never moves progress');
 const daily=(await get({scope:'daily',userId:'u-pm'})).body.items;
 assert.equal(daily.length,0,'replies stay out of the daily report');
 // File access follows task visibility and the report link.
 const contextOut=await store.taskContext(adapter,users.out),contextPm=await store.taskContext(adapter,users.pm);
 assert.equal(await store.canReadTaskAttachment(adapter,contextPm,{taskId,reference:mine.data,ownerUserId:'u-op'}),true);
 assert.equal(await store.canReadTaskAttachment(adapter,contextOut,{taskId,reference:mine.data,ownerUserId:'u-op'}),false);
 assert.equal(await store.canReadTaskAttachment(adapter,contextPm,{taskId,reference:'r2:attachments/task/2026/not-linked',ownerUserId:'u-op'}),false);
 assert.equal(await store.canUploadTaskAttachment(adapter,contextOut,taskId),false);
 assert.equal(await store.canUploadTaskAttachment(adapter,contextPm,taskId),true);
});

test('an @mention in «گروه پروژه» adds the colleague to the project and room with a system line; unread counts follow the room',async()=>{
 setup();
 const {projectId}=await seedTask();
 const roomId='CNV-PROJECT-'+projectId;
 db.exec(`INSERT INTO conversation_messages(id,conversation_id,sender_user_id,sender_name,body,created_at) VALUES('MSG-A','${roomId}','u-pm','مدیر تولید','@بیرونی لطفاً موجودی را بشمار','2026-11-22 08:00:00.000')`);
 const context=await store.taskContext(adapter,users.pm);
 assert.equal(await store.recordChatMentions(adapter,context,{conversationId:roomId,messageId:'MSG-A',body:'@بیرونی',mentions:[{kind:'user',id:'u-out'}]}),1);
 assert.ok(db.prepare("SELECT 1 FROM task_project_members WHERE project_id=? AND user_id='u-out' AND role='member'").get(projectId));
 assert.ok(db.prepare("SELECT 1 FROM conversation_members WHERE conversation_id=? AND user_id='u-out'").get(roomId));
 const system=db.prepare("SELECT body,created_at FROM conversation_messages WHERE conversation_id=? AND sender_user_id='system'").get(roomId);
 assert.match(system.body,/مدیر تولید «بیرونی» را با منشن به پروژه/);
 assert.ok(system.created_at>'2026-11-22 08:00:00.000','the system line sorts right after the mention');
 assert.ok(db.prepare("SELECT 1 FROM user_notifications WHERE user_id='u-out' AND title LIKE 'عضو پروژهٔ%'").get());
 // Mentioning an existing member adds nobody and writes no second system line.
 await store.recordChatMentions(adapter,context,{conversationId:roomId,messageId:'MSG-B',body:'@اپراتور',mentions:[{kind:'user',id:'u-op'}]});
 assert.equal(db.prepare("SELECT COUNT(*) n FROM conversation_messages WHERE conversation_id=? AND sender_user_id='system'").get(roomId).n,1);
 // Unread: the new member sees both lines in the project card, counters and sidebar source.
 as('out');
 const overview=(await get({})).body;
 assert.equal(overview.projects.find(row=>row.id===projectId).chatUnread,2);
 assert.equal(overview.counters.unreadProjectMessages,2);
 assert.equal(overview.counters.unreadTaskMessages,2,'the sidebar badge counts task and project rooms');
 db.prepare("UPDATE conversation_members SET last_read_at='2099-01-01 00:00:00.000' WHERE conversation_id=? AND user_id='u-out'").run(roomId);
 const after=(await get({scope:'counters'})).body.counters;
 assert.equal(after.unreadProjectMessages,0);
 assert.equal((await get({})).body.projects.find(row=>row.id===projectId).chatUnread,0);
});

test('assignment badge persists until that user reads that particular task',async()=>{
 setup();const {taskId}=await seedTask();
 as('op');const counter=async()=>(await get({scope:'counters'})).body.counters.unreadAssignments;
 const before=await counter();assert.ok(before>0);
 const detail=await get({scope:'task',taskId});const ids=detail.body.assignmentNoticeIds;
 assert.ok(ids.length);assert.equal(await counter(),before);
 as('sup');await post({action:'assignment-read',taskId,ids});
 as('op');assert.equal(await counter(),before);
 assert.equal((await post({action:'assignment-read',taskId,ids})).status,200);
 assert.equal(await counter(),before-ids.length);
});

test('task report history keeps an older parent with 321 replies and pages every entry under task access',async()=>{
 setup();const {taskId}=await seedTask({assigneeUserId:'u-op',assigneePositionId:''});
 const entry=db.prepare(`INSERT INTO task_reports(id,task_id,author_user_id,author_name,body,report_date,created_at)
 VALUES(?,?,'u-op','آزمون',?,'2026-01-01',?)`);
 const link=db.prepare('INSERT INTO task_report_replies(report_id,parent_report_id,task_id) VALUES(?,?,?)');
 entry.run('old-root',taskId,'گزارش اصلی','2020-01-01');entry.run('another-root',taskId,'گزارش پیشین','2019-01-01');
 for(let i=0;i<321;i++){
   const id='reply-'+String(i).padStart(3,'0');entry.run(id,taskId,id,'2026-01-01');link.run(id,'old-root',taskId);
 }
 const {mergeTaskReportPages}=await import('../app/lib/task-report-pages.mjs');
 as('op');const detail=await get({scope:'task',taskId});assert.equal(detail.status,200);
 const first=detail.body.reports[0];assert.equal(first.id,'old-root');assert.equal(first.replies.length,50);
 assert.equal(first.replies.at(-1).id,'reply-320');assert.equal(first.canEdit,true);
 let combined=detail.body.reports,cursor=detail.body.nextReportCursor,pages=1;
 while(cursor){
   const result=await get({scope:'task-reports',taskId,cursor});assert.equal(result.status,200);
   combined=mergeTaskReportPages(combined,result.body.reports);cursor=result.body.nextReportCursor;pages++;
   assert.ok(pages<=7,'pagination must terminate');
 }
 assert.equal(pages,7);assert.deepEqual(combined.map(row=>row.id),['old-root','another-root']);
 assert.deepEqual(combined[0].replies.map(row=>row.id),Array.from({length:321},(_,i)=>'reply-'+String(i).padStart(3,'0')));
 const deep=(await get({scope:'task',taskId,reportId:'reply-000'})).body;
 assert.equal(deep.reports[0].replies[0].id,'reply-000');assert.equal(deep.nextReportCursor,detail.body.nextReportCursor);
 const other=await seedTask({assigneeUserId:'u-op',assigneePositionId:''});
 const otherPage=await get({scope:'task',taskId:other.taskId,reportId:'reply-000'});assert.equal(otherPage.status,200);assert.deepEqual(otherPage.body.reports,[]);
 assert.equal((await get({scope:'task-reports',taskId,cursor:'[123]'})).status,400);
 as('out');assert.equal((await get({scope:'task-reports',taskId,cursor:detail.body.nextReportCursor})).status,404);
 assert.equal((await get({scope:'task',taskId,reportId:'reply-000'})).status,404);
});

test('hourly sweep reaches today after 1,000 older deadlines and revisiting equal dates writes no reminders',async()=>{
 setup();
 const insert=db.prepare(`INSERT INTO tasks(id,title,status,assignee_user_id,assignee_position_id,due_date,escalation_level,created_by_user_id,created_by_name)
  VALUES(?,'نمونه',?,?,?,?,3,'u-pm','نمونه')`);
 for(let i=0;i<1000;i++)insert.run('old-'+i,'todo','u-op','','2026-11-18');
 insert.run('today','waiting','','POS-OP','2026-11-22');
 insert.run('finished','done','u-op','','2026-11-22');insert.run('later','todo','u-op','','2026-11-23');
 const now=new Date('2026-11-22T08:00:00Z');
 assert.deepEqual(await store.runTaskEscalations(adapter,now),{checked:1001,reminders:1001,escalations:0});
 assert.equal(db.prepare("SELECT user_id FROM task_reminders WHERE kind='due' AND task_id='today'").get().user_id,'u-op');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM task_reminders WHERE kind='overdue'").get().n,1000);
 assert.deepEqual(await store.runTaskEscalations(adapter,now),{checked:1001,reminders:0,escalations:0});
});

test('a concurrent task closure before the escalation batch grants nobody new access and sends no escalation',async()=>{
 setup();const {taskId}=await seedTask({assigneeUserId:'u-op',assigneePositionId:'',dueDate:'2026-11-15'});
 const followers=db.prepare('SELECT user_id FROM task_followers WHERE task_id=? ORDER BY user_id').all(taskId);
 const raced={...adapter,batch:async statements=>{
  if(statements[0].sql.startsWith('INSERT INTO task_events'))db.prepare("UPDATE tasks SET status='done',revision=revision+1 WHERE id=?").run(taskId);
  return adapter.batch(statements);
 }};
 const result=await store.runTaskEscalations(raced,new Date('2026-11-22T08:00:00Z'));
 assert.equal(result.escalations,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM task_reminders WHERE kind='escalation'").get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE dedupe_key LIKE 'task-escalation:%'").get().n,0);
 assert.deepEqual(db.prepare('SELECT user_id FROM task_followers WHERE task_id=? ORDER BY user_id').all(taskId),followers);
});

test('overlapping host jobs claim an escalation once and retry a failed batch without duplicate delivery',async t=>{
 let SqliteBinding;
 try{({SqliteBinding}=await import('../deployment/node-host/sqlite.mjs'));}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;t.skip('install independent-host SQLite dependencies');return;}
 const {mkdtemp,rm}=await import('node:fs/promises'),{join}=await import('node:path'),{tmpdir}=await import('node:os');
 setup();const {taskId}=await seedTask({assigneeUserId:'u-op',assigneePositionId:'',dueDate:'2026-11-20'});
 const directory=await mkdtemp(join(tmpdir(),'bpa-task-escalation-')),file=join(directory,'tasks.sqlite');
 db.prepare('VACUUM INTO ?').run(file);
 const a=new SqliteBinding(file),b=new SqliteBinding(file);t.after(async()=>{a.close();b.close();await rm(directory,{force:true,recursive:true});});
 const sql=a.database,now=new Date('2026-11-22T08:00:00Z');
 sql.exec("CREATE TRIGGER simulated_fault BEFORE UPDATE OF escalation_level ON tasks BEGIN SELECT RAISE(ABORT,'simulated fault');END");
 await assert.rejects(store.runTaskEscalations(a,now),/simulated fault/);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM task_events WHERE action='escalated'").get().n,0);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM task_reminders WHERE kind='escalation'").get().n,0);
 sql.exec('DROP TRIGGER simulated_fault');
 // Hold both processes immediately before their atomic writes, after both observed the old level.
 let waiting=0,release;const gate=new Promise(resolve=>{release=resolve;});
 for(const binding of [a,b]){
  const batch=binding.batch.bind(binding);
  binding.batch=async statements=>{
   if(statements[0].sql.startsWith('INSERT INTO task_events')){if(++waiting===2)release();await gate;}
   return batch(statements);
  };
 }
 const runs=await Promise.all([store.runTaskEscalations(a,now),store.runTaskEscalations(b,now)]);
 assert.equal(waiting,2);assert.equal(runs.reduce((n,r)=>n+r.escalations,0),1);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM task_events WHERE action='escalated'").get().n,1);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM task_reminders WHERE kind='escalation'").get().n,1);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM user_notifications WHERE dedupe_key LIKE 'task-escalation:%'").get().n,1);
 assert.equal(sql.prepare('SELECT escalation_level FROM tasks WHERE id=?').get(taskId).escalation_level,1);
});
