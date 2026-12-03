import {compareTaskReportCreation} from './task-report-pages.mjs';
import {unreadMessageSql} from './chat-read-cursor.mjs';
// Tasks & projects store (phase 1). Works on any D1-compatible binding
// (Cloudflare D1, the Node host SQLite binding, or a test adapter).
import {TASK_SCHEMA_STATEMENTS,TASK_REPORT_SCHEMA_STATEMENTS} from './task-schema.mjs';
import {all,first,descendants,supervisorUserIdsForPerson,resolvableFinalApproverUserIds,hasPositionTables} from './hr-position-tree.mjs';
import {tehranDay} from './daily-work-report.mjs';
import {publishedAccountTitles} from './org-chart-publication.mjs';

export const TASK_STATUSES=Object.freeze(['todo','doing','waiting','done']);
export const TASK_PRIORITIES=Object.freeze(['low','normal','high','urgent']);
export const TASK_LINK_KINDS=Object.freeze(['purchase','production-order','qc','ncr','warehouse','injection','daily-report','other']);
export const ESCALATION_TARGETS=Object.freeze(['supervisor','manager','factory-manager']);
// Approved with Milaad: step-by-step up the org chart; delays are days overdue.
export const DEFAULT_ESCALATION=Object.freeze([
 Object.freeze({target:'supervisor',afterDays:1}),
 Object.freeze({target:'manager',afterDays:3}),
 Object.freeze({target:'factory-manager',afterDays:5}),
]);
export const TASK_LIMITS=Object.freeze({title:200,description:4000,report:4000,checklist:300,waitingOn:300,linkRef:120,linkLabel:200,mentions:20,followers:40,members:80,checklistItems:100,attachments:5});

export class TaskError extends Error{
 constructor(status,message,code='TASK_ERROR'){super(message);this.status=status;this.code=code;}
}
const fail=(status,message,code)=>{throw new TaskError(status,message,code);};
const newId=prefix=>`${prefix}-${crypto.randomUUID()}`;
const text=(value,max,label,required=false)=>{
 const result=String(value??'').replace(/\r\n/g,'\n').trim();
 if(required&&!result)fail(400,`${label} را وارد کنید.`,'TASK_FIELD_REQUIRED');
 if(result.length>max)fail(400,`${label} حداکثر ${max.toLocaleString('fa-IR')} نویسه است.`,'TASK_FIELD_TOO_LONG');
 return result;
};
const latin=value=>String(value??'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
export function normalizeTaskDate(value){
 const raw=latin(value).trim();
 if(!raw)return '';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))fail(400,'تاریخ مهلت معتبر نیست.','TASK_DATE_INVALID');
 const date=new Date(raw+'T12:00:00Z');
 if(Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==raw)fail(400,'تاریخ مهلت معتبر نیست.','TASK_DATE_INVALID');
 return raw;
}
const pick=(value,allowed,fallback,label)=>{
 const result=String(value??'')||fallback;
 if(!allowed.includes(result))fail(400,`${label} معتبر نیست.`,'TASK_FIELD_INVALID');
 return result;
};
const uniqueIds=(values,limit,label)=>{
 const list=[...new Set((Array.isArray(values)?values:[]).map(value=>String(value||'').trim()).filter(Boolean))];
 if(list.length>limit)fail(400,`حداکثر ${limit.toLocaleString('fa-IR')} ${label} مجاز است.`,'TASK_TOO_MANY');
 if(list.some(id=>id.length>120))fail(400,`شناسهٔ ${label} معتبر نیست.`,'TASK_FIELD_INVALID');
 return list;
};
export function daysBetween(fromDay,toDay){
 return Math.round((Date.parse(toDay+'T12:00:00Z')-Date.parse(fromDay+'T12:00:00Z'))/86400000);
}
export function addDays(day,count){return new Date(Date.parse(day+'T12:00:00Z')+count*86400000).toISOString().slice(0,10);}

export function normalizeEscalation(value){
 if(value===undefined||value===null||value==='')return DEFAULT_ESCALATION.map(step=>({...step}));
 let steps=value;
 if(typeof steps==='string'){try{steps=JSON.parse(steps);}catch{fail(400,'زنجیرهٔ ارجاع معتبر نیست.','TASK_ESCALATION_INVALID');}}
 if(!Array.isArray(steps)||steps.length>3)fail(400,'زنجیرهٔ ارجاع حداکثر سه پله دارد.','TASK_ESCALATION_INVALID');
 let previous=-1;const seen=new Set();
 return steps.map(step=>{
  const target=String(step?.target||'');
  const afterDays=Number(latin(step?.afterDays));
  if(!ESCALATION_TARGETS.includes(target)||seen.has(target))fail(400,'پلهٔ ارجاع معتبر نیست.','TASK_ESCALATION_INVALID');
  if(!Number.isInteger(afterDays)||afterDays<0||afterDays>60||afterDays<=previous)fail(400,'روزهای ارجاع باید صعودی و بین ۰ تا ۶۰ باشند.','TASK_ESCALATION_INVALID');
  seen.add(target);previous=afterDays;return {target,afterDays};
 });
}

let schemaReady=new WeakMap();
export async function ensureTaskSchema(db){
 if(schemaReady.get(db))return schemaReady.get(db);
 const ready=(async()=>{await db.batch([...TASK_SCHEMA_STATEMENTS,...TASK_REPORT_SCHEMA_STATEMENTS].map(sql=>db.prepare(sql)));return db;})().catch(error=>{schemaReady.delete(db);throw error;});
 schemaReady.set(db,ready);return ready;
}
export function resetTaskSchemaCache(){schemaReady=new WeakMap();}

// ---------- org-chart context ----------
async function personnelIdForUser(db,userId){
 const row=await first(db,'SELECT personnel_id AS id FROM daily_report_penalty_links WHERE user_id=?',[userId]);
 return row?.id?String(row.id):'';
}
export async function positionHolderUserIds(db,positionId){
 if(!positionId||!await hasPositionTables(db))return [];
 const rows=await all(db,`SELECT DISTINCT l.user_id AS id FROM hr_position_assignments a
  JOIN personnel pe ON pe.id=a.personnel_id AND pe.is_active=1
  JOIN daily_report_penalty_links l ON l.personnel_id=a.personnel_id
  JOIN factory_users u ON u.id=l.user_id AND u.is_active=1
  JOIN hr_positions p ON p.id=a.position_id AND p.is_active=1
  WHERE a.position_id=? AND a.ends_at='' ORDER BY u.display_name,l.user_id`,[positionId]);
 return rows.map(row=>String(row.id));
}
export async function taskAssignmentPositionIds(db,userId){
 if(!await hasPositionTables(db))return [];
 const rows=await all(db,`SELECT DISTINCT a.position_id AS id FROM daily_report_penalty_links l
  JOIN hr_position_assignments a ON a.personnel_id=l.personnel_id AND a.ends_at=''
  JOIN hr_positions p ON p.id=a.position_id AND p.is_active=1
  WHERE l.user_id=?`,[userId]);
 return rows.map(row=>String(row.id));
}
export async function supervisorUserIdsForUser(db,userId){
 const personnelId=await personnelIdForUser(db,userId);
 if(!personnelId||!await hasPositionTables(db))return [];
 return (await supervisorUserIdsForPerson(db,personnelId)).map(row=>row.id).filter(id=>id!==userId);
}
export async function supervisorUserIdsForAssignee(db,{userId='',positionId=''}){
 const base=userId?[userId]:await positionHolderUserIds(db,positionId);
 const result=new Set();
 for(const id of base)for(const supervisor of await supervisorUserIdsForUser(db,id))if(!base.includes(supervisor))result.add(supervisor);
 return [...result];
}
export async function taskContext(db,user,{oversight=false}={}){
 const positionIds=await taskAssignmentPositionIds(db,user.id);
 const subtreePositions=new Set();
 for(const id of positionIds)for(const child of await descendants(db,id))subtreePositions.add(child);
 const subtreeUsers=new Set();
 for(const id of subtreePositions)for(const holder of await positionHolderUserIds(db,id))if(holder!==user.id)subtreeUsers.add(holder);
 const memberships=await all(db,'SELECT project_id AS projectId,role FROM task_project_members WHERE user_id=?',[user.id]);
 return {user,oversight:Boolean(oversight),positionIds:new Set(positionIds),subtreePositions,subtreeUsers,
  projects:new Map(memberships.map(row=>[String(row.projectId),String(row.role)]))};
}
const json=value=>JSON.stringify([...value]);

// ---------- access ----------
export function taskAccess(context,task,followerIds=[]){
 const me=context.user.id;
 const assignee=task.assignee_user_id===me||Boolean(task.assignee_position_id&&context.positionIds.has(task.assignee_position_id));
 const superior=Boolean((task.assignee_user_id&&context.subtreeUsers.has(task.assignee_user_id))||(task.assignee_position_id&&context.subtreePositions.has(task.assignee_position_id)));
 const projectRole=task.project_id?context.projects.get(task.project_id):undefined;
 const follower=followerIds.includes(me);
 const creator=task.created_by_user_id===me;
 const edit=context.oversight||creator||assignee||superior||projectRole==='owner';
 const view=edit||follower||Boolean(projectRole);
 return {view,edit,participate:view,assignee,superior,follower,creator};
}
export function projectAccess(context,project){
 const role=context.projects.get(project.id);
 return {view:context.oversight||Boolean(role),manage:context.oversight||role==='owner',role:role||''};
}

const TASK_COLUMNS=`t.id,t.project_id,t.title,t.description,t.status,t.priority,t.assignee_user_id,t.assignee_position_id,t.due_date,t.waiting_on,t.origin,t.origin_ref,t.sort_order,t.escalation_level,t.escalated_at,t.conversation_id,t.revision,t.created_by_user_id,t.created_by_name,t.created_at,t.updated_at,t.completed_at,t.completed_by_user_id`;
function visibilitySql(context){
 if(context.oversight)return {sql:'1=1',args:[]};
 const me=context.user.id;
 return {sql:`(t.created_by_user_id=? OR t.assignee_user_id=? OR t.assignee_position_id IN (SELECT value FROM json_each(?))
  OR t.assignee_user_id IN (SELECT value FROM json_each(?)) OR t.assignee_position_id IN (SELECT value FROM json_each(?))
  OR EXISTS(SELECT 1 FROM task_followers f WHERE f.task_id=t.id AND f.user_id=?)
  OR t.project_id IN (SELECT project_id FROM task_project_members WHERE user_id=?))`,
  args:[me,me,json(context.positionIds),json(context.subtreeUsers),json(context.subtreePositions),me,me]};
}
async function loadTask(db,taskId){
 const task=await first(db,`SELECT ${TASK_COLUMNS} FROM tasks t WHERE t.id=?`,[String(taskId||'')]);
 if(!task)fail(404,'وظیفه پیدا نشد.','TASK_NOT_FOUND');
 return task;
}
async function followerIds(db,taskId){
 return (await all(db,'SELECT user_id AS id FROM task_followers WHERE task_id=?',[taskId])).map(row=>String(row.id));
}
export async function requireTask(db,context,taskId,need='view'){
 const task=await loadTask(db,taskId);
 const access=taskAccess(context,task,await followerIds(db,task.id));
 if(!access[need])fail(need==='view'?404:403,need==='view'?'وظیفه پیدا نشد.':'اجازهٔ این تغییر روی وظیفه را ندارید.','TASK_ACCESS_DENIED');
 return {task,access};
}
async function requireProject(db,context,projectId,need='view'){
 const project=await first(db,'SELECT * FROM task_projects WHERE id=?',[String(projectId||'')]);
 if(!project)fail(404,'پروژه پیدا نشد.','TASK_PROJECT_NOT_FOUND');
 const access=projectAccess(context,project);
 if(!access[need])fail(need==='view'?404:403,need==='view'?'پروژه پیدا نشد.':'فقط مالک پروژه می‌تواند این تغییر را بدهد.','TASK_PROJECT_ACCESS_DENIED');
 return {project,access};
}
async function activeUser(db,userId){
 return first(db,'SELECT id,display_name AS name FROM factory_users WHERE id=? AND is_active=1',[userId]);
}
async function activePosition(db,positionId){
 if(!await hasPositionTables(db))return null;
 return first(db,'SELECT id,title FROM hr_positions WHERE id=? AND is_active=1',[positionId]);
}

// ---------- statements ----------
const eventStatement=(db,{taskId,projectId='',actor,action,detail=''})=>db.prepare(`INSERT INTO task_events(id,task_id,project_id,actor_user_id,actor_name,action,detail) VALUES(?,?,?,?,?,?,?)`)
 .bind(newId('TEV'),taskId,projectId,actor.id,actor.displayName,action,String(detail).slice(0,500));
const followerStatement=(db,taskId,userId,reason,actorId)=>db.prepare(`INSERT OR IGNORE INTO task_followers(task_id,user_id,reason,added_by_user_id) VALUES(?,?,?,?)`).bind(taskId,userId,reason,actorId);
const notifyStatement=(db,{key,userId,title,detail,view='tasks'})=>db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
 SELECT ?,?,u.id,?,?,? FROM factory_users u WHERE u.id=? AND u.is_active=1`).bind(newId('NTF'),key,String(title).slice(0,200),String(detail).slice(0,300),view,userId);

export async function taskParticipants(db,task){
 const ids=new Set([task.created_by_user_id]);
 if(task.assignee_user_id)ids.add(task.assignee_user_id);
 for(const id of await positionHolderUserIds(db,task.assignee_position_id))ids.add(id);
 for(const id of await followerIds(db,task.id))ids.add(id);
 return [...ids].filter(Boolean);
}
// A task chat and its membership can be committed in the same transaction as an escalation.
function taskConversationStatements(db,task,actor,members,claimEventId=''){
 const room=task.conversation_id||'CNV-TASK-'+task.id;
 const guard=claimEventId?'EXISTS(SELECT 1 FROM task_events WHERE id=?)':'1';
 const args=claimEventId?[claimEventId]:[];
 const statements=[
  db.prepare(`INSERT OR IGNORE INTO conversations(id,type,title,description,created_by_user_id,created_by_name)
    SELECT ?,'task',?,'گفت‌وگوی وظیفه',?,? WHERE ${guard}`).bind(room,task.title,actor.id,actor.displayName,...args),
  db.prepare(`UPDATE conversations SET title=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND type='task' AND title<>? AND ${guard}`).bind(task.title,room,task.title,...args),
  db.prepare(`INSERT OR IGNORE INTO conversation_members(id,conversation_id,user_id,role)
    SELECT 'CM-'||lower(hex(randomblob(16))),?,u.id,CASE WHEN u.id=? THEN 'owner' ELSE 'member' END
    FROM json_each(?) j JOIN factory_users u ON u.id=j.value AND u.is_active=1 WHERE ${guard}`).bind(room,task.created_by_user_id,json(members),...args),
 ];
 if(!task.conversation_id)statements.push(db.prepare(`UPDATE tasks SET conversation_id=? WHERE id=? AND conversation_id='' AND ${guard}`).bind(room,task.id,...args));
 return statements;
}
export async function syncTaskConversation(db,taskId,actor){
 const task=await loadTask(db,taskId);
 const members=await taskParticipants(db,task);
 await db.batch(taskConversationStatements(db,task,actor,members));
 return task.conversation_id||'CNV-TASK-'+task.id;
}

// One «گروه پروژه» room per project, stored in the existing «گفت‌وگو» tables (type 'project').
export const projectConversationId=projectId=>'CNV-PROJECT-'+projectId;
export async function syncProjectConversation(db,projectId,actor,{removeUserIds=[],extraUserIds=[]}={}){
 const project=await first(db,'SELECT id,title,owner_user_id FROM task_projects WHERE id=?',[String(projectId||'')]);
 if(!project)fail(404,'پروژه پیدا نشد.','TASK_PROJECT_NOT_FOUND');
 const conversationId=projectConversationId(project.id);
 const members=(await all(db,'SELECT user_id AS id,role FROM task_project_members WHERE project_id=?',[project.id])).map(row=>({id:String(row.id),role:String(row.role)}));
 for(const id of extraUserIds)if(id&&!members.some(row=>row.id===id))members.push({id,role:'member'});
 await db.batch([
  db.prepare(`INSERT OR IGNORE INTO conversations(id,type,title,description,created_by_user_id,created_by_name) VALUES(?,'project',?,?,?,?)`)
   .bind(conversationId,project.title,'گروه پروژه',actor.id,actor.displayName),
  db.prepare(`UPDATE conversations SET title=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND type='project' AND title<>?`).bind(project.title,conversationId,project.title),
  ...members.map(row=>db.prepare(`INSERT OR IGNORE INTO conversation_members(id,conversation_id,user_id,role)
   SELECT ?,?,u.id,? FROM factory_users u WHERE u.id=? AND u.is_active=1`).bind(newId('CM'),conversationId,row.role==='owner'?'owner':'member',row.id)),
  // Only colleagues explicitly removed from the project lose the room; messages stay in history.
  ...removeUserIds.map(userId=>db.prepare(`DELETE FROM conversation_members WHERE conversation_id=? AND user_id=? AND role<>'owner'`).bind(conversationId,userId)),
 ]);
 return conversationId;
}
export async function openProjectChat(db,context,payload){
 const {project,access}=await requireProject(db,context,payload.projectId,'view');
 // Oversight (factory manager / system owner) may join a project room they are not a member of.
 const extra=access.role?[]:[context.user.id];
 return syncProjectConversation(db,project.id,context.user,{extraUserIds:extra});
}
// Like Mizito, whoever is given a task inside a project becomes a project member (and joins its room).
export const SYSTEM_SENDER='system';
async function joinProjectStatements(db,projectId,userIds,actor,title,{via='task'}={}){
 if(!projectId)return {statements:[],added:[]};
 const current=new Set((await all(db,'SELECT user_id AS id FROM task_project_members WHERE project_id=?',[projectId])).map(row=>String(row.id)));
 const added=[...new Set(userIds)].filter(id=>id&&!current.has(id));
 return {added,statements:added.flatMap(userId=>[
  db.prepare(`INSERT OR IGNORE INTO task_project_members(project_id,user_id,role,added_by_user_id) SELECT ?,u.id,'member',? FROM factory_users u WHERE u.id=? AND u.is_active=1`).bind(projectId,actor.id,userId),
  notifyStatement(db,{key:`task-project:${projectId}:${userId}`,userId,title:`عضو پروژهٔ «${title}» شدید`,detail:via==='mention'?`با منشن ${actor.displayName} در گروه پروژه`:`با سپردن وظیفه توسط ${actor.displayName}`}),
 ])};
}

// ---------- projects ----------
export async function createProject(db,context,payload){
 const actor=context.user;
 const title=text(payload.title,TASK_LIMITS.title,'عنوان پروژه',true);
 const description=text(payload.description,TASK_LIMITS.description,'شرح پروژه');
 const dueDate=normalizeTaskDate(payload.dueDate);
 const escalation=normalizeEscalation(payload.escalation);
 const memberIds=uniqueIds(payload.memberUserIds,TASK_LIMITS.members,'عضو').filter(id=>id!==actor.id);
 for(const id of memberIds)if(!await activeUser(db,id))fail(400,'عضو انتخاب‌شده فعال نیست.','TASK_MEMBER_INVALID');
 const id=newId('PRJ');
 await db.batch([
  db.prepare(`INSERT INTO task_projects(id,title,description,owner_user_id,due_date,escalation_json,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?)`)
   .bind(id,title,description,actor.id,dueDate,JSON.stringify(escalation),actor.id,actor.displayName),
  db.prepare(`INSERT INTO task_project_members(project_id,user_id,role,added_by_user_id) VALUES(?,?,'owner',?)`).bind(id,actor.id,actor.id),
  ...memberIds.map(userId=>db.prepare(`INSERT INTO task_project_members(project_id,user_id,role,added_by_user_id) VALUES(?,?,'member',?)`).bind(id,userId,actor.id)),
  ...memberIds.map(userId=>notifyStatement(db,{key:`task-project:${id}:${userId}`,userId,title:`عضو پروژهٔ «${title}» شدید`,detail:`افزوده‌شده توسط ${actor.displayName}`})),
  eventStatement(db,{taskId:'',projectId:id,actor,action:'project-created',detail:title}),
 ]);
 context.projects.set(id,'owner');
 await syncProjectConversation(db,id,actor);
 return id;
}
export async function updateProject(db,context,payload){
 const {project}=await requireProject(db,context,payload.projectId,'manage');
 const actor=context.user;
 const title=payload.title===undefined?project.title:text(payload.title,TASK_LIMITS.title,'عنوان پروژه',true);
 const description=payload.description===undefined?project.description:text(payload.description,TASK_LIMITS.description,'شرح پروژه');
 const dueDate=payload.dueDate===undefined?project.due_date:normalizeTaskDate(payload.dueDate);
 const escalation=payload.escalation===undefined?project.escalation_json:JSON.stringify(normalizeEscalation(payload.escalation));
 const status=payload.status===undefined?project.status:pick(payload.status,['active','archived'],'active','وضعیت پروژه');
 const removed=[];
 const statements=[db.prepare(`UPDATE task_projects SET title=?,description=?,due_date=?,escalation_json=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
  .bind(title,description,dueDate,escalation,status,project.id)];
 if(payload.memberUserIds!==undefined){
  const wanted=uniqueIds(payload.memberUserIds,TASK_LIMITS.members,'عضو');
  for(const id of wanted)if(!await activeUser(db,id))fail(400,'عضو انتخاب‌شده فعال نیست.','TASK_MEMBER_INVALID');
  const current=(await all(db,'SELECT user_id AS id,role FROM task_project_members WHERE project_id=?',[project.id]));
  const keep=new Set([...wanted,...current.filter(row=>row.role==='owner').map(row=>String(row.id))]);
  for(const row of current)if(!keep.has(String(row.id)))removed.push(String(row.id));
  for(const row of current)if(!keep.has(String(row.id)))statements.push(db.prepare(`DELETE FROM task_project_members WHERE project_id=? AND user_id=? AND role='member'`).bind(project.id,row.id));
  for(const id of wanted)if(!current.some(row=>String(row.id)===id)){
   statements.push(db.prepare(`INSERT OR IGNORE INTO task_project_members(project_id,user_id,role,added_by_user_id) VALUES(?,?,'member',?)`).bind(project.id,id,actor.id));
   statements.push(notifyStatement(db,{key:`task-project:${project.id}:${id}`,userId:id,title:`عضو پروژهٔ «${title}» شدید`,detail:`افزوده‌شده توسط ${actor.displayName}`}));
  }
 }
 statements.push(eventStatement(db,{taskId:'',projectId:project.id,actor,action:'project-updated',detail:title}));
 await db.batch(statements);
 await syncProjectConversation(db,project.id,actor,{removeUserIds:removed});
 return project.id;
}
export async function listProjects(db,context,{includeArchived=false,limit=200}={}){
 const me=context.user.id,today=tehranDay();
 const where=context.oversight?'1=1':'p.id IN (SELECT project_id FROM task_project_members WHERE user_id=?)';
 const rows=await all(db,`SELECT p.id,p.title,p.description,p.owner_user_id AS ownerUserId,p.status,p.due_date AS dueDate,p.escalation_json AS escalationJson,p.created_at AS createdAt,p.updated_at AS updatedAt,
  (SELECT display_name FROM factory_users WHERE id=p.owner_user_id) AS ownerName,
  (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id) AS totalTasks,
  (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id AND t.status='done') AS doneTasks,
  (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id AND t.status<>'done' AND t.due_date<>'' AND t.due_date<?) AS overdueTasks,
  (SELECT COUNT(*) FROM task_events e WHERE e.project_id=p.id AND e.actor_user_id<>? AND e.created_at>COALESCE((SELECT last_seen_at FROM task_project_members m WHERE m.project_id=p.id AND m.user_id=?),'')) AS unreadCount,
  (SELECT role FROM task_project_members m WHERE m.project_id=p.id AND m.user_id=?) AS myRole,
  (SELECT COUNT(*) FROM conversation_messages x JOIN conversation_members cm ON cm.conversation_id=x.conversation_id AND cm.user_id=?
    WHERE x.conversation_id='CNV-PROJECT-'||p.id AND x.deleted_at='' AND x.sender_user_id<>? AND ${unreadMessageSql('x')}) AS chatUnread
  FROM task_projects p WHERE ${where} ${includeArchived?'':"AND p.status='active'"} ORDER BY p.updated_at DESC LIMIT ?`,
  [today,me,me,me,me,me,...(context.oversight?[]:[me]),Math.min(Math.max(Number(limit)||200,1),200)]);
 const members=rows.length?await all(db,`SELECT m.project_id AS projectId,m.user_id AS userId,m.role,u.display_name AS name,u.avatar_key AS avatarKey
  FROM task_project_members m JOIN factory_users u ON u.id=m.user_id WHERE m.project_id IN (SELECT value FROM json_each(?)) ORDER BY m.role DESC,u.display_name`,[JSON.stringify(rows.map(row=>row.id))]):[];
 return rows.map(row=>({...row,escalation:safeEscalation(row.escalationJson),escalationJson:undefined,
  chatUnread:Number(row.chatUnread||0),
  progress:Number(row.totalTasks)?Math.round(Number(row.doneTasks)*100/Number(row.totalTasks)):0,
  members:members.filter(member=>member.projectId===row.id).map(({projectId:_,...member})=>member)}));
}
function safeEscalation(value){try{return normalizeEscalation(value);}catch{return DEFAULT_ESCALATION.map(step=>({...step}));}}
export async function markProjectSeen(db,context,projectId){
 await requireProject(db,context,projectId,'view');
 await db.prepare(`UPDATE task_project_members SET last_seen_at=CURRENT_TIMESTAMP WHERE project_id=? AND user_id=?`).bind(projectId,context.user.id).run();
}

// ---------- tasks ----------
async function validateAssignee(db,payload){
 const userId=String(payload.assigneeUserId||'').trim(),positionId=String(payload.assigneePositionId||'').trim();
 if(userId&&positionId)fail(400,'مسئول را یا فرد یا جایگاه انتخاب کنید، نه هر دو.','TASK_ASSIGNEE_INVALID');
 if(userId&&!await activeUser(db,userId))fail(400,'مسئول انتخاب‌شده فعال نیست.','TASK_ASSIGNEE_INVALID');
 if(positionId&&!await activePosition(db,positionId))fail(400,'جایگاه انتخاب‌شده در چارت سازمانی فعال نیست.','TASK_ASSIGNEE_INVALID');
 return {userId,positionId};
}
export async function createTask(db,context,payload){
 const actor=context.user;
 const projectId=String(payload.projectId||'').trim();
 if(projectId){const {access}=await requireProject(db,context,projectId,'view');if(!access.view)fail(403,'عضو این پروژه نیستید.','TASK_PROJECT_ACCESS_DENIED');
  const project=await first(db,'SELECT status FROM task_projects WHERE id=?',[projectId]);if(project?.status!=='active')fail(409,'پروژهٔ بایگانی‌شده وظیفهٔ تازه نمی‌پذیرد.','TASK_PROJECT_ARCHIVED');}
 const title=text(payload.title,TASK_LIMITS.title,'عنوان وظیفه',true);
 const description=text(payload.description,TASK_LIMITS.description,'شرح وظیفه');
 const status=pick(payload.status,TASK_STATUSES,'todo','وضعیت');
 const priority=pick(payload.priority,TASK_PRIORITIES,'normal','اولویت');
 const dueDate=normalizeTaskDate(payload.dueDate);
 const waitingOn=text(payload.waitingOn,TASK_LIMITS.waitingOn,'منتظر');
 const assignee=await validateAssignee(db,payload);
 const followers=uniqueIds(payload.followerUserIds,TASK_LIMITS.followers,'پیگیری‌کننده');
 for(const id of followers)if(!await activeUser(db,id))fail(400,'پیگیری‌کنندهٔ انتخاب‌شده فعال نیست.','TASK_FOLLOWER_INVALID');
 const checklist=(Array.isArray(payload.checklist)?payload.checklist:[]).slice(0,TASK_LIMITS.checklistItems+1);
 if(checklist.length>TASK_LIMITS.checklistItems)fail(400,'چک‌لیست بیش از حد بلند است.','TASK_TOO_MANY');
 const supervisors=await supervisorUserIdsForAssignee(db,{userId:assignee.userId,positionId:assignee.positionId});
 const id=newId('TSK');
 const order=await first(db,'SELECT COALESCE(MAX(sort_order),0)+1 AS next FROM tasks WHERE project_id=? AND status=?',[projectId,status]);
 const statements=[
  db.prepare(`INSERT INTO tasks(id,project_id,title,description,status,priority,assignee_user_id,assignee_position_id,due_date,waiting_on,origin,origin_ref,sort_order,created_by_user_id,created_by_name,completed_at,completed_by_user_id)
   VALUES(?,?,?,?,?,?,?,?,?,?,'manual','',?,?,?,?,?)`).bind(id,projectId,title,description,status,priority,assignee.userId,assignee.positionId,dueDate,waitingOn,Number(order?.next||1),actor.id,actor.displayName,
   status==='done'?new Date().toISOString().replace('T',' ').slice(0,19):'',status==='done'?actor.id:''),
  followerStatement(db,id,actor.id,'creator',actor.id),
  ...supervisors.map(userId=>followerStatement(db,id,userId,'supervisor',actor.id)),
  ...followers.map(userId=>followerStatement(db,id,userId,'manual',actor.id)),
  ...checklist.map((item,index)=>{
   const title=text(typeof item==='string'?item:item?.title,TASK_LIMITS.checklist,'مورد چک‌لیست',true);
   return db.prepare(`INSERT INTO task_checklist_items(id,task_id,title,assignee_user_id,due_date,sort_order,created_by_user_id) VALUES(?,?,?,?,?,?,?)`)
    .bind(newId('TCL'),id,title,String(item?.assigneeUserId||''),item?.dueDate?normalizeTaskDate(item.dueDate):'',index+1,actor.id);
  }),
  eventStatement(db,{taskId:id,projectId,actor,action:'created',detail:title}),
 ];
 const recipients=new Set([assignee.userId,...await positionHolderUserIds(db,assignee.positionId)].filter(userId=>userId&&userId!==actor.id));
 for(const userId of recipients)statements.push(notifyStatement(db,{key:`task-assigned:${id}:${userId}`,userId,title:`وظیفهٔ تازه: ${title}`,detail:`ارجاع از ${actor.displayName}`}));
 const projectTitle=projectId?String((await first(db,'SELECT title FROM task_projects WHERE id=?',[projectId]))?.title||''):'';
 const joined=await joinProjectStatements(db,projectId,[...recipients],actor,projectTitle);
 statements.push(...joined.statements);
 await db.batch(statements);
 await syncTaskConversation(db,id,actor);
 if(joined.added.length)await syncProjectConversation(db,projectId,actor);
 return id;
}

const editableFields=['title','description','priority','dueDate','waitingOn','status','assignee','projectId'];
export async function updateTask(db,context,payload){
 const {task,access}=await requireTask(db,context,payload.taskId,'view');
 const actor=context.user;
 const fields=Object.keys(payload).filter(key=>editableFields.includes(key)||key==='assigneeUserId'||key==='assigneePositionId');
 const onlyStatus=fields.every(key=>key==='status'||key==='waitingOn');
 // Followers and project members may move a card (e.g. «انجام شد» on mobile)
 // only when they are the assignee; everyone else needs edit rights.
 if(!access.edit&&!(onlyStatus&&access.assignee))fail(403,'اجازهٔ این تغییر روی وظیفه را ندارید.','TASK_ACCESS_DENIED');
 if(payload.expectedRevision!==undefined&&Number(payload.expectedRevision)!==Number(task.revision))fail(409,'این وظیفه هم‌زمان تغییر کرده است؛ صفحه را تازه کنید.','TASK_REVISION_CONFLICT');
 const next={...task};
 const changes=[];
 if(payload.title!==undefined){next.title=text(payload.title,TASK_LIMITS.title,'عنوان وظیفه',true);if(next.title!==task.title)changes.push('عنوان');}
 if(payload.description!==undefined){next.description=text(payload.description,TASK_LIMITS.description,'شرح وظیفه');if(next.description!==task.description)changes.push('شرح');}
 if(payload.priority!==undefined){next.priority=pick(payload.priority,TASK_PRIORITIES,'normal','اولویت');if(next.priority!==task.priority)changes.push('اولویت');}
 if(payload.dueDate!==undefined){next.due_date=normalizeTaskDate(payload.dueDate);if(next.due_date!==task.due_date){changes.push('مهلت');next.escalation_level=0;next.escalated_at='';}}
 if(payload.waitingOn!==undefined){next.waiting_on=text(payload.waitingOn,TASK_LIMITS.waitingOn,'منتظر');if(next.waiting_on!==task.waiting_on)changes.push('منتظر');}
 if(payload.status!==undefined){next.status=pick(payload.status,TASK_STATUSES,'todo','وضعیت');if(next.status!==task.status)changes.push('وضعیت');}
 let newAssignees=[];
 if(payload.assigneeUserId!==undefined||payload.assigneePositionId!==undefined){
  const assignee=await validateAssignee(db,payload);
  if(assignee.userId!==task.assignee_user_id||assignee.positionId!==task.assignee_position_id){
   next.assignee_user_id=assignee.userId;next.assignee_position_id=assignee.positionId;changes.push('مسئول');
   newAssignees=[assignee.userId,...await positionHolderUserIds(db,assignee.positionId)].filter(id=>id&&id!==actor.id);
  }
 }
 if(payload.projectId!==undefined&&String(payload.projectId||'')!==task.project_id){
  const projectId=String(payload.projectId||'');
  if(projectId)await requireProject(db,context,projectId,'view');
  next.project_id=projectId;changes.push('پروژه');
 }
 if(!changes.length)return {taskId:task.id,changed:false,revision:task.revision};
 const completing=next.status==='done'&&task.status!=='done',reopening=next.status!=='done'&&task.status==='done';
 const statements=[db.prepare(`UPDATE tasks SET title=?,description=?,priority=?,due_date=?,waiting_on=?,status=?,assignee_user_id=?,assignee_position_id=?,project_id=?,
   escalation_level=?,escalated_at=?,completed_at=CASE WHEN ? THEN CURRENT_TIMESTAMP WHEN ? THEN '' ELSE completed_at END,
   completed_by_user_id=CASE WHEN ? THEN ? WHEN ? THEN '' ELSE completed_by_user_id END,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=?`)
  .bind(next.title,next.description,next.priority,next.due_date,next.waiting_on,next.status,next.assignee_user_id,next.assignee_position_id,next.project_id,
   next.escalation_level,next.escalated_at,completing?1:0,reopening?1:0,completing?1:0,actor.id,reopening?1:0,task.id,task.revision),
  eventStatement(db,{taskId:task.id,projectId:next.project_id,actor,action:completing?'completed':reopening?'reopened':'updated',detail:changes.join('، ')+(payload.status!==undefined?` → ${next.status}`:'')}),
 ];
 if(completing)statements.push(db.prepare(`UPDATE task_reminders SET status='done',acted_at=CURRENT_TIMESTAMP WHERE task_id=? AND status<>'done'`).bind(task.id));
 if(newAssignees.length){
  for(const userId of await supervisorUserIdsForAssignee(db,{userId:next.assignee_user_id,positionId:next.assignee_position_id}))statements.push(followerStatement(db,task.id,userId,'supervisor',actor.id));
  for(const userId of newAssignees)statements.push(notifyStatement(db,{key:`task-assigned:${task.id}:r${task.revision+1}:${userId}`,userId,title:`وظیفه به شما سپرده شد: ${next.title}`,detail:`از طرف ${actor.displayName}`}));
 }
 let joined={statements:[],added:[]};
 if(next.project_id&&(newAssignees.length||next.project_id!==task.project_id)){
  const holders=[next.assignee_user_id,...await positionHolderUserIds(db,next.assignee_position_id)].filter(id=>id&&id!==actor.id);
  const projectTitle=String((await first(db,'SELECT title FROM task_projects WHERE id=?',[next.project_id]))?.title||'');
  joined=await joinProjectStatements(db,next.project_id,holders,actor,projectTitle);
  statements.push(...joined.statements);
 }
 if(completing&&task.created_by_user_id!==actor.id)statements.push(notifyStatement(db,{key:`task-done:${task.id}:r${task.revision+1}:${task.created_by_user_id}`,userId:task.created_by_user_id,title:`انجام شد: ${next.title}`,detail:`توسط ${actor.displayName}`}));
 const results=await db.batch(statements);
 if(!results[0]?.meta?.changes)fail(409,'این وظیفه هم‌زمان تغییر کرده است؛ صفحه را تازه کنید.','TASK_REVISION_CONFLICT');
 if(newAssignees.length||changes.includes('عنوان'))await syncTaskConversation(db,task.id,actor);
 if(joined.added.length)await syncProjectConversation(db,next.project_id,actor);
 return {taskId:task.id,changed:true,revision:Number(task.revision)+1,previousStatus:task.status};
}
export async function moveTask(db,context,payload){
 const result=await updateTask(db,context,{taskId:payload.taskId,status:payload.status,expectedRevision:payload.expectedRevision});
 if(payload.sortOrder!==undefined){
  const sortOrder=Number(payload.sortOrder);
  if(!Number.isInteger(sortOrder)||sortOrder<0||sortOrder>1e6)fail(400,'ترتیب معتبر نیست.','TASK_FIELD_INVALID');
  await db.prepare('UPDATE tasks SET sort_order=? WHERE id=?').bind(sortOrder,payload.taskId).run();
 }
 return result;
}
export async function setFollowers(db,context,payload){
 const {task}=await requireTask(db,context,payload.taskId,'edit');
 const wanted=uniqueIds(payload.followerUserIds,TASK_LIMITS.followers,'پیگیری‌کننده');
 for(const id of wanted)if(!await activeUser(db,id))fail(400,'پیگیری‌کنندهٔ انتخاب‌شده فعال نیست.','TASK_FOLLOWER_INVALID');
 const current=await all(db,'SELECT user_id AS id,reason FROM task_followers WHERE task_id=?',[task.id]);
 const statements=[];
 // Automatic followers (creator, org-chart supervisor) stay; only manual/mention ones are removable.
 for(const row of current)if(!wanted.includes(String(row.id))&&['manual','mention'].includes(String(row.reason)))statements.push(db.prepare('DELETE FROM task_followers WHERE task_id=? AND user_id=?').bind(task.id,row.id));
 for(const id of wanted)if(!current.some(row=>String(row.id)===id))statements.push(followerStatement(db,task.id,id,'manual',context.user.id));
 if(!statements.length)return;
 statements.push(eventStatement(db,{taskId:task.id,projectId:task.project_id,actor:context.user,action:'followers',detail:String(wanted.length)}));
 await db.batch(statements);
 await syncTaskConversation(db,task.id,context.user);
}
export async function addChecklistItem(db,context,payload){
 const {task}=await requireTask(db,context,payload.taskId,'edit');
 const title=text(payload.title,TASK_LIMITS.checklist,'مورد چک‌لیست',true);
 const count=await first(db,'SELECT COUNT(*) AS n,COALESCE(MAX(sort_order),0) AS last FROM task_checklist_items WHERE task_id=?',[task.id]);
 if(Number(count?.n)>=TASK_LIMITS.checklistItems)fail(400,'چک‌لیست بیش از حد بلند است.','TASK_TOO_MANY');
 const assigneeUserId=String(payload.assigneeUserId||'');
 if(assigneeUserId&&!await activeUser(db,assigneeUserId))fail(400,'مسئول مورد چک‌لیست فعال نیست.','TASK_FIELD_INVALID');
 const id=newId('TCL');
 await db.batch([
  db.prepare(`INSERT INTO task_checklist_items(id,task_id,title,assignee_user_id,due_date,sort_order,created_by_user_id) VALUES(?,?,?,?,?,?,?)`)
   .bind(id,task.id,title,assigneeUserId,normalizeTaskDate(payload.dueDate),Number(count?.last||0)+1,context.user.id),
  eventStatement(db,{taskId:task.id,projectId:task.project_id,actor:context.user,action:'checklist-added',detail:title}),
 ]);
 return id;
}
export async function toggleChecklistItem(db,context,payload){
 const item=await first(db,'SELECT * FROM task_checklist_items WHERE id=?',[String(payload.itemId||'')]);
 if(!item)fail(404,'مورد چک‌لیست پیدا نشد.','TASK_NOT_FOUND');
 const {task,access}=await requireTask(db,context,item.task_id,'view');
 if(!access.edit&&item.assignee_user_id!==context.user.id)fail(403,'اجازهٔ تیک زدن این مورد را ندارید.','TASK_ACCESS_DENIED');
 const done=payload.done===undefined?!Number(item.is_done):Boolean(payload.done);
 await db.batch([
  db.prepare(`UPDATE task_checklist_items SET is_done=?,done_by_user_id=?,done_by_name=?,done_at=CASE WHEN ?=1 THEN CURRENT_TIMESTAMP ELSE '' END WHERE id=?`)
   .bind(done?1:0,done?context.user.id:'',done?context.user.displayName:'',done?1:0,item.id),
  eventStatement(db,{taskId:task.id,projectId:task.project_id,actor:context.user,action:done?'checklist-done':'checklist-undone',detail:item.title}),
 ]);
 return done;
}
export async function addTaskLink(db,context,payload){
 const {task}=await requireTask(db,context,payload.taskId,'edit');
 const kind=pick(payload.kind,TASK_LINK_KINDS,'','نوع سند');
 const refId=text(payload.refId,TASK_LIMITS.linkRef,'شمارهٔ سند',true);
 const label=text(payload.label,TASK_LIMITS.linkLabel,'عنوان سند');
 const id=newId('TLK');
 await db.batch([
  db.prepare(`INSERT OR IGNORE INTO task_links(id,task_id,kind,ref_id,label,created_by_user_id) VALUES(?,?,?,?,?,?)`).bind(id,task.id,kind,refId,label,context.user.id),
  eventStatement(db,{taskId:task.id,projectId:task.project_id,actor:context.user,action:'link-added',detail:`${kind}:${refId}`}),
 ]);
 return id;
}
export async function removeTaskLink(db,context,payload){
 const link=await first(db,'SELECT * FROM task_links WHERE id=?',[String(payload.linkId||'')]);
 if(!link)fail(404,'پیوند پیدا نشد.','TASK_NOT_FOUND');
 const {task}=await requireTask(db,context,link.task_id,'edit');
 await db.batch([
  db.prepare('DELETE FROM task_links WHERE id=?').bind(link.id),
  eventStatement(db,{taskId:task.id,projectId:task.project_id,actor:context.user,action:'link-removed',detail:`${link.kind}:${link.ref_id}`}),
 ]);
}

// ---------- mentions ----------
export async function resolveMentionRecipients(db,mentions,actorId){
 const list=(Array.isArray(mentions)?mentions:[]).slice(0,TASK_LIMITS.mentions+1);
 if(list.length>TASK_LIMITS.mentions)fail(400,'منشن‌ها بیش از حد است.','TASK_TOO_MANY');
 const result=new Map();
 for(const mention of list){
  const kind=String(mention?.kind||''),id=String(mention?.id||'');
  if(kind==='user'){if(await activeUser(db,id)&&id!==actorId)result.set(id,'');}
  else if(kind==='position'){if(!await activePosition(db,id))continue;for(const holder of await positionHolderUserIds(db,id))if(holder!==actorId&&!result.has(holder))result.set(holder,id);}
 }
 return result;
}
export function mentionStatements(db,{recipients,actor,source,conversationId='',messageId='',taskId='',reportId='',excerpt='',title}){
 const statements=[];
 for(const [userId,positionId] of recipients){
  statements.push(db.prepare(`INSERT OR IGNORE INTO task_mentions(id,user_id,actor_user_id,actor_name,source,conversation_id,message_id,task_id,report_id,via_position_id,excerpt)
   VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(newId('TMN'),userId,actor.id,actor.displayName,source,conversationId,messageId,taskId,reportId,positionId,String(excerpt).slice(0,300)));
  statements.push(notifyStatement(db,{key:`task-mention:${source}:${source==='chat'?conversationId:taskId}:${messageId||reportId}:${userId}`,userId,title:`${actor.displayName} شما را منشن کرد`,detail:title||String(excerpt).slice(0,120),view:source==='chat'?'chat':'tasks'}));
 }
 return statements;
}
const TASK_ATTACHMENT_PREFIX='r2:attachments/task/';
// Files are uploaded first through /api/files?kind=task (the shared R2 upload path); reports only keep references.
export function normalizeTaskAttachments(value){
 const list=Array.isArray(value)?value:[];
 if(list.length>TASK_LIMITS.attachments)fail(400,`حداکثر ${TASK_LIMITS.attachments.toLocaleString('fa-IR')} پیوست برای هر گزارش مجاز است.`,'TASK_TOO_MANY');
 return list.map(item=>{
  const name=String(item?.name||'').trim().slice(0,180),type=String(item?.type||'').trim().slice(0,120),data=String(item?.data||''),size=Number(item?.size||0);
  if(!name||!data.startsWith(TASK_ATTACHMENT_PREFIX)||data.length>400||!/^r2:attachments\/task\/[\w./-]+$/.test(data)||!Number.isFinite(size)||size<0)fail(400,'پیوست گزارش معتبر نیست.','TASK_ATTACHMENT_INVALID');
  return {name,type,data,size:Math.round(size)};
 });
}
function attachmentStatements(db,{reportId,taskId,attachments,actor}){
 return attachments.map(file=>db.prepare(`INSERT INTO task_report_attachments(id,report_id,task_id,name,type,data,size,created_by_user_id) VALUES(?,?,?,?,?,?,?,?)`)
  .bind(newId('TRA'),reportId,taskId,file.name,file.type,file.data,file.size,actor.id));
}
export async function addTaskReport(db,context,payload){
 const {task}=await requireTask(db,context,payload.taskId,'participate');
 const actor=context.user;
 const attachments=normalizeTaskAttachments(payload.attachments);
 const body=text(payload.body,TASK_LIMITS.report,'متن گزارش',!attachments.length);
 // Replies are one level deep (like Mizito): they hang under a top-level report of the same task.
 const parentId=String(payload.parentReportId||'');
 let parent=null;
 if(parentId){
  parent=await first(db,`SELECT r.id,r.author_user_id AS authorUserId,r.body FROM task_reports r WHERE r.id=? AND r.task_id=? AND NOT EXISTS(SELECT 1 FROM task_report_replies x WHERE x.report_id=r.id)`,[parentId,task.id]);
  if(!parent)fail(404,'گزارشی که به آن پاسخ می‌دهید پیدا نشد.','TASK_REPORT_NOT_FOUND');
 }
 let progress=-1;
 if(!parent&&payload.progressPercent!==undefined&&payload.progressPercent!==null&&payload.progressPercent!==''){
  progress=Number(latin(payload.progressPercent));
  if(!Number.isInteger(progress)||progress<0||progress>100)fail(400,'درصد پیشرفت باید عددی بین ۰ تا ۱۰۰ باشد.','TASK_FIELD_INVALID');
 }
 const addToDaily=parent?false:payload.addToDaily===undefined?true:Boolean(payload.addToDaily);
 const id=newId('TRP');
 const recipients=await resolveMentionRecipients(db,payload.mentions,actor.id);
 const statements=[
  db.prepare(`INSERT INTO task_reports(id,task_id,author_user_id,author_name,body,progress_percent,add_to_daily,report_date) VALUES(?,?,?,?,?,?,?,?)`)
   .bind(id,task.id,actor.id,actor.displayName,body,progress,addToDaily?1:0,tehranDay()),
  ...(parent?[db.prepare('INSERT INTO task_report_replies(report_id,parent_report_id,task_id) VALUES(?,?,?)').bind(id,parent.id,task.id)]:[]),
  ...attachmentStatements(db,{reportId:id,taskId:task.id,attachments,actor}),
  db.prepare('UPDATE tasks SET updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(task.id),
  eventStatement(db,{taskId:task.id,projectId:task.project_id,actor,action:parent?'reply':'report',detail:progress>=0?`${progress}%`:''}),
  ...[...recipients.keys()].map(userId=>followerStatement(db,task.id,userId,'mention',actor.id)),
  ...mentionStatements(db,{recipients,actor,source:'task-report',taskId:task.id,reportId:id,excerpt:body,title:task.title}),
 ];
 if(parent&&parent.authorUserId!==actor.id&&!recipients.has(parent.authorUserId))
  statements.push(notifyStatement(db,{key:`task-report-reply:${id}:${parent.authorUserId}`,userId:parent.authorUserId,title:`${actor.displayName} به گزارش شما پاسخ داد`,detail:task.title,view:'tasks'}));
 await db.batch(statements);
 if(recipients.size)await syncTaskConversation(db,task.id,actor);
 return id;
}
// Only the author edits a report; each earlier text is kept in task_report_edits.
export async function editTaskReport(db,context,payload){
 const report=await first(db,'SELECT id,task_id AS taskId,author_user_id AS authorUserId,body FROM task_reports WHERE id=?',[String(payload.reportId||'')]);
 if(!report)fail(404,'گزارش پیدا نشد.','TASK_REPORT_NOT_FOUND');
 const {task}=await requireTask(db,context,report.taskId,'participate');
 if(report.authorUserId!==context.user.id)fail(403,'فقط نویسندهٔ گزارش می‌تواند آن را ویرایش کند.','TASK_REPORT_NOT_AUTHOR');
 const hasFiles=await first(db,'SELECT 1 AS x FROM task_report_attachments WHERE report_id=? LIMIT 1',[report.id]);
 const body=text(payload.body,TASK_LIMITS.report,'متن گزارش',!hasFiles);
 if(body===report.body)return report.id;
 await db.batch([
  db.prepare('INSERT INTO task_report_edits(id,report_id,task_id,previous_body,editor_user_id,editor_name) VALUES(?,?,?,?,?,?)').bind(newId('TRE'),report.id,task.id,report.body,context.user.id,context.user.displayName),
  db.prepare('UPDATE task_reports SET body=? WHERE id=?').bind(body,report.id),
  eventStatement(db,{taskId:task.id,projectId:task.project_id,actor:context.user,action:'report-edit',detail:''}),
 ]);
 return report.id;
}
// /api/files asks here before serving a task-report file: the reader must see the task and the file must be on one of its reports.
export async function canReadTaskAttachment(db,context,{taskId,reference,ownerUserId}){
 try{await requireTask(db,context,taskId,'view');}catch(error){if(error instanceof TaskError)return false;throw error;}
 if(ownerUserId===context.user.id)return true;
 return Boolean(await first(db,'SELECT 1 AS x FROM task_report_attachments WHERE task_id=? AND data=? LIMIT 1',[String(taskId),String(reference)]));
}
export async function canUploadTaskAttachment(db,context,taskId){
 try{await requireTask(db,context,taskId,'participate');return true;}catch(error){if(error instanceof TaskError)return false;throw error;}
}
export async function recordChatMentions(db,context,{conversationId,messageId,body,mentions}){
 const actor=context.user;
 const conversation=await first(db,'SELECT id,type,title FROM conversations WHERE id=?',[conversationId]);
 if(!conversation)return 0;
 const recipients=await resolveMentionRecipients(db,mentions,actor.id);
 if(!recipients.size)return 0;
 const members=new Set((await all(db,'SELECT user_id AS id FROM conversation_members WHERE conversation_id=?',[conversationId])).map(row=>String(row.id)));
 const taskId=conversation.type==='task'?String(conversation.id).replace(/^CNV-TASK-/,''):'';
 const projectId=conversation.type==='project'?String(conversation.id).replace(/^CNV-PROJECT-/,''):'';
 const allowed=new Map();
 const statements=[],joined=[];
 for(const [userId,positionId] of recipients){
  if(members.has(userId)){allowed.set(userId,positionId);continue;}
  // A task conversation pulls a mentioned colleague in as a follower; a project room adds them to the
  // project (Mizito-like). Other rooms never widen membership.
  if(taskId){allowed.set(userId,positionId);statements.push(followerStatement(db,taskId,userId,'mention',actor.id));}
  else if(projectId){allowed.set(userId,positionId);joined.push(userId);}
 }
 if(!allowed.size)return 0;
 if(joined.length){
  const project=await first(db,'SELECT id,title FROM task_projects WHERE id=?',[projectId]);
  if(!project)return 0;
  const join=await joinProjectStatements(db,project.id,joined,actor,project.title,{via:'mention'});
  statements.push(...join.statements);
  if(join.added.length){
   const names=(await all(db,'SELECT display_name AS name FROM factory_users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY display_name',[JSON.stringify(join.added)])).map(row=>`«${row.name}»`);
   // A visible system line in the room, like Mizito's "X added Y" notice, sorted right after the mention.
   statements.push(db.prepare(`INSERT INTO conversation_messages(id,conversation_id,sender_user_id,sender_name,body,created_at)
    SELECT ?,?,?,?,?,COALESCE((SELECT created_at FROM conversation_messages WHERE id=?),strftime('%Y-%m-%d %H:%M:%f','now'))||'1'`)
    .bind(newId('MSG'),conversation.id,SYSTEM_SENDER,'سامانه',`${actor.displayName} ${names.join('، ')} را با منشن به پروژه و این گروه افزود.`,String(messageId||'')));
  }
 }
 statements.push(...mentionStatements(db,{recipients:allowed,actor,source:'chat',conversationId,messageId,taskId,excerpt:body,title:conversation.title}));
 await db.batch(statements);
 if(taskId&&statements.length)await syncTaskConversation(db,taskId,actor);
 if(joined.length)await syncProjectConversation(db,projectId,actor);
 return allowed.size;
}
export async function markMentionsSeen(db,userId,ids){
 const list=uniqueIds(ids,200,'منشن');
 if(!list.length)await db.prepare(`UPDATE task_mentions SET seen_at=CURRENT_TIMESTAMP WHERE user_id=? AND seen_at=''`).bind(userId).run();
 else await db.prepare(`UPDATE task_mentions SET seen_at=CURRENT_TIMESTAMP WHERE user_id=? AND seen_at='' AND id IN (SELECT value FROM json_each(?))`).bind(userId,JSON.stringify(list)).run();
}
export async function actOnReminder(db,context,payload){
 const reminder=await first(db,'SELECT * FROM task_reminders WHERE id=? AND user_id=?',[String(payload.reminderId||''),context.user.id]);
 if(!reminder)fail(404,'یادآوری پیدا نشد.','TASK_NOT_FOUND');
 const choice=pick(payload.choice,['done','today','later'],'','انتخاب');
 const today=tehranDay();
 if(choice==='done'){
  const {task,access}=await requireTask(db,context,reminder.task_id,'view');
  // «انجام شد» closes the task itself (escalation cards too) when the user may change it.
  if(task.status!=='done'&&!(access.edit||access.assignee))fail(403,'بستن این وظیفه فقط برای مسئول، سازنده یا مدیران بالادست ممکن است.','TASK_ACCESS_DENIED');
  if(task.status!=='done')await updateTask(db,context,{taskId:task.id,status:'done'});
  await db.prepare(`UPDATE task_reminders SET status='done',acted_at=CURRENT_TIMESTAMP WHERE id=?`).bind(reminder.id).run();
 }else{
  const until=choice==='today'?today:addDays(today,1);
  await db.prepare(`UPDATE task_reminders SET status='snoozed',snooze_until=?,acted_at=CURRENT_TIMESTAMP WHERE id=?`).bind(until,reminder.id).run();
 }
 return choice;
}

// ---------- reads ----------
export async function listTasks(db,context,{projectId='',scope='mine',status='',taskId='',limit=300}={}){
 const visibility=visibilitySql(context);
 const where=[visibility.sql],args=[...visibility.args];
 if(taskId){where.push('t.id=?');args.push(String(taskId));}
 else if(projectId){await requireProject(db,context,projectId,'view');where.push('t.project_id=?');args.push(projectId);}
 else if(scope==='mine'){
  const me=context.user.id;
  where.push(`(t.assignee_user_id=? OR t.assignee_position_id IN (SELECT value FROM json_each(?)) OR t.created_by_user_id=? OR EXISTS(SELECT 1 FROM task_followers f WHERE f.task_id=t.id AND f.user_id=?))`);
  args.push(me,json(context.positionIds),me,me);
 }
 if(status){where.push('t.status=?');args.push(pick(status,TASK_STATUSES,'','وضعیت'));}
 const positionTitle=await hasPositionTables(db)?'(SELECT title FROM hr_positions WHERE id=t.assignee_position_id)':"''";
 const rows=await all(db,`SELECT ${TASK_COLUMNS},
  (SELECT display_name FROM factory_users WHERE id=t.assignee_user_id) AS assignee_name,
  ${positionTitle} AS assignee_position_title,
  (SELECT title FROM task_projects WHERE id=t.project_id) AS project_title,
  (SELECT COUNT(*) FROM task_checklist_items c WHERE c.task_id=t.id) AS checklist_total,
  (SELECT COUNT(*) FROM task_checklist_items c WHERE c.task_id=t.id AND c.is_done=1) AS checklist_done,
  COALESCE((SELECT r.progress_percent FROM task_reports r WHERE r.task_id=t.id AND r.progress_percent>=0 ORDER BY r.created_at DESC,r.id DESC LIMIT 1),-1) AS progress,
  (SELECT COUNT(*) FROM conversation_messages m JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=?
    WHERE m.conversation_id=t.conversation_id AND m.deleted_at='' AND m.sender_user_id<>? AND ${unreadMessageSql('m')}) AS unread_messages,
  (SELECT COUNT(*) FROM conversation_messages m WHERE m.conversation_id=t.conversation_id AND m.deleted_at='') AS message_count
  FROM tasks t WHERE ${where.join(' AND ')} ORDER BY CASE t.status WHEN 'done' THEN 1 ELSE 0 END, t.sort_order, t.created_at DESC LIMIT ?`,
  [context.user.id,context.user.id,...args,Math.min(Math.max(Number(limit)||300,1),500)]);
 const ids=rows.map(row=>row.id);
 const links=ids.length?await all(db,'SELECT id,task_id AS taskId,kind,ref_id AS refId,label FROM task_links WHERE task_id IN (SELECT value FROM json_each(?)) ORDER BY created_at',[JSON.stringify(ids)]):[];
 const today=tehranDay();
 return rows.map(row=>shapeTask(row,links.filter(link=>link.taskId===row.id),today,context));
}
function shapeTask(row,links,today,context){
 const overdueDays=row.due_date&&row.status!=='done'?Math.max(0,daysBetween(row.due_date,today)):0;
 return {id:row.id,projectId:row.project_id,projectTitle:row.project_title||'',title:row.title,description:row.description,status:row.status,priority:row.priority,
  assigneeUserId:row.assignee_user_id,assigneeName:row.assignee_name||'',assigneePositionId:row.assignee_position_id,assigneePositionTitle:row.assignee_position_title||'',
  dueDate:row.due_date,overdueDays,isOverdue:overdueDays>0,dueToday:row.due_date===today&&row.status!=='done',waitingOn:row.waiting_on,origin:row.origin,originRef:row.origin_ref,
  sortOrder:Number(row.sort_order),escalationLevel:Number(row.escalation_level),conversationId:row.conversation_id,revision:Number(row.revision),
  createdByUserId:row.created_by_user_id,createdByName:row.created_by_name,createdAt:row.created_at,updatedAt:row.updated_at,completedAt:row.completed_at,
  checklistTotal:Number(row.checklist_total||0),checklistDone:Number(row.checklist_done||0),progress:Number(row.progress??-1),
  unreadMessages:Number(row.unread_messages||0),messageCount:Number(row.message_count||0),links,
  mine:row.assignee_user_id===context.user.id||Boolean(row.assignee_position_id&&context.positionIds.has(row.assignee_position_id))};
}
const assignmentNoticeFilter = "user_id=? AND target_view='tasks' AND is_read=0 AND instr(dedupe_key,'task-assigned:'||?||':')=1";
export async function readTaskAssignments(db,context,taskId,ids){
 const {task}=await requireTask(db,context,taskId,'view');
 if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string'))return {read:false};
 await db.prepare(`UPDATE user_notifications SET is_read=1, read_at=CURRENT_TIMESTAMP WHERE ${assignmentNoticeFilter}
   AND id IN (SELECT value FROM json_each(?))`).bind(context.user.id,task.id,JSON.stringify(ids)).run();
 return {read:true};
}
const reportFields=`SELECT r.id,r.author_user_id AS authorUserId,r.author_name AS authorName,r.body,
 r.progress_percent AS progressPercent,r.add_to_daily AS addToDaily,r.report_date AS reportDate,r.created_at AS createdAt,
 COALESCE(x.parent_report_id,'') AS parentReportId FROM task_reports r
 LEFT JOIN task_report_replies x ON x.report_id=r.id AND x.task_id=r.task_id`;

function decodeReportCursor(cursor){
 if(!cursor)return null;
 try{const fields=JSON.parse(cursor);if(Array.isArray(fields)&&fields.length===2&&fields.every(value=>typeof value==='string'&&value.length>0&&value.length<=120))return fields;}catch{/* Reject malformed cursors. */}
 fail(400,'نشانی ادامهٔ گزارش معتبر نیست.');
}

// Page the immutable creation order of all entries. A reply always brings its task-scoped parent,
// including when the parent is older than this page. Only hydrate files and edits for returned rows.
async function readReportWindow(db,taskId,userId,participate,cursor,focusReportId=''){
 const key=decodeReportCursor(cursor),size=50;
 const rows=await all(db,`${reportFields} WHERE r.task_id=? ${key?'AND (r.created_at,r.id)<(?,?)':''}
   ORDER BY r.created_at DESC,r.id DESC LIMIT ?`,[taskId,...(key||[]),size+1]);
 const page=rows.slice(0,size),last=page.at(-1);
 const byId=new Map(page.map(row=>[row.id,row]));
 if(focusReportId&&!byId.has(focusReportId)){
  const focused=await first(db,`${reportFields} WHERE r.task_id=? AND r.id=?`,[taskId,focusReportId]);
  if(focused)byId.set(focused.id,focused);
 }
 const missing=[...new Set([...byId.values()].map(row=>row.parentReportId).filter(id=>id&&!byId.has(id)))];
 if(missing.length){
  const parents=await all(db,`${reportFields} WHERE r.task_id=? AND r.id IN (SELECT value FROM json_each(?))`,[taskId,json(missing)]);
  for(const row of parents)byId.set(row.id,row);
 }
 const selected=[taskId,json([...byId.keys()])];
 const related='WHERE task_id=? AND report_id IN (SELECT value FROM json_each(?))';
 const [files,edits]=await Promise.all([
  all(db,`SELECT report_id AS reportId,id,name,type,data,size FROM task_report_attachments ${related} ORDER BY created_at,id`,selected),
  all(db,`SELECT report_id AS reportId,previous_body AS previousBody,editor_name AS editorName,edited_at AS editedAt FROM task_report_edits ${related} ORDER BY edited_at,id`,selected),
 ]);
 for(const row of byId.values())Object.assign(row,{attachments:[],history:[],editedAt:'',canEdit:row.authorUserId===userId&&participate,addToDaily:Boolean(Number(row.addToDaily))});
 for(const {reportId,...file} of files)byId.get(reportId).attachments.push({...file,size:Number(file.size||0)});
 for(const {reportId,...edit} of edits){const row=byId.get(reportId);row.history.push(edit);row.editedAt=edit.editedAt;}
 const ordered=[...byId.values()].sort(compareTaskReportCreation);
 const reports=ordered.filter(row=>!row.parentReportId).reverse();
 for(const root of reports)root.replies=[];
 for(const row of ordered)if(row.parentReportId)byId.get(row.parentReportId)?.replies?.push(row);
 return {reports,nextReportCursor:rows.length>size?JSON.stringify([last.createdAt,last.id]):null};
}

export async function taskReportPage(db,context,taskId,cursor){
 const {task,access}=await requireTask(db,context,taskId,'view');
 return readReportWindow(db,task.id,context.user.id,access.participate,cursor);
}
export async function taskDetail(db,context,taskId,focusReportId=''){
 const {task,access}=await requireTask(db,context,taskId,'view');
 const list=await listTasks(db,{...context,oversight:true},{taskId:task.id,limit:1});
 const followers=await all(db,`SELECT f.user_id AS userId,f.reason,u.display_name AS name,u.role_title AS roleTitle,u.avatar_key AS avatarKey FROM task_followers f JOIN factory_users u ON u.id=f.user_id WHERE f.task_id=? ORDER BY u.display_name`,[task.id]);
 const checklist=await all(db,`SELECT c.id,c.title,c.assignee_user_id AS assigneeUserId,(SELECT display_name FROM factory_users WHERE id=c.assignee_user_id) AS assigneeName,c.due_date AS dueDate,c.is_done AS isDone,c.done_by_name AS doneByName,c.done_at AS doneAt FROM task_checklist_items c WHERE c.task_id=? ORDER BY c.sort_order,c.created_at`,[task.id]);
 const {reports,nextReportCursor}=await readReportWindow(db,task.id,context.user.id,access.participate,'',focusReportId);
 const events=await all(db,`SELECT actor_name AS actorName,action,detail,created_at AS createdAt FROM task_events WHERE task_id=? ORDER BY created_at DESC,id DESC LIMIT 50`,[task.id]);
 const project=task.project_id?await first(db,'SELECT id,title,escalation_json AS escalationJson FROM task_projects WHERE id=?',[task.project_id]):null;
 const escalation=project?safeEscalation(project.escalationJson):DEFAULT_ESCALATION.map(step=>({...step}));
 const assignmentNotices=await all(db,`SELECT id FROM user_notifications WHERE ${assignmentNoticeFilter} LIMIT 100`,[context.user.id,task.id]);
 return {assignmentNoticeIds:assignmentNotices.map(row=>row.id),task:list[0],access:{edit:access.edit,participate:access.participate,assignee:access.assignee},
  followers,checklist:checklist.map(row=>({...row,isDone:Boolean(Number(row.isDone))})),reports,nextReportCursor,events,escalation};
}
export async function inbox(db,context,{unseenOnly=false}={}){
 const me=context.user.id,today=tehranDay();
 const mentions=await all(db,`SELECT m.id,m.source,m.actor_user_id AS actorUserId,m.actor_name AS actorName,m.conversation_id AS conversationId,m.message_id AS messageId,
  m.task_id AS taskId,m.report_id AS reportId,m.via_position_id AS viaPositionId,m.excerpt,m.seen_at AS seenAt,m.created_at AS createdAt,
  (SELECT title FROM conversations c WHERE c.id=m.conversation_id) AS conversationTitle,(SELECT type FROM conversations c WHERE c.id=m.conversation_id) AS conversationType,
  (SELECT title FROM tasks t WHERE t.id=m.task_id) AS taskTitle,(SELECT title FROM hr_positions p WHERE p.id=m.via_position_id) AS viaPositionTitle
  FROM task_mentions m WHERE m.user_id=? ${unseenOnly?"AND m.seen_at=''":''} ORDER BY m.created_at DESC,m.id DESC LIMIT 100`,[me]);
 const reminders=await all(db,`SELECT r.id,r.task_id AS taskId,r.kind,r.level,r.detail,r.status,r.snooze_until AS snoozeUntil,r.created_at AS createdAt,t.title AS taskTitle,t.due_date AS dueDate,t.status AS taskStatus
  FROM task_reminders r JOIN tasks t ON t.id=r.task_id WHERE r.user_id=? AND t.status<>'done' AND (r.status='open' OR (r.status='snoozed' AND r.snooze_until<?)) ORDER BY r.created_at DESC LIMIT 100`,[me,today]);
 const unseen=await first(db,`SELECT COUNT(*) AS n FROM task_mentions WHERE user_id=? AND seen_at=''`,[me]);
 return {mentions:mentions.map(row=>({...row,seen:Boolean(row.seenAt)})),reminders,unseenMentions:Number(unseen?.n||0),openReminders:reminders.length};
}
export async function taskCounters(db,context){
 const me=context.user.id,today=tehranDay(),positions=json(context.positionIds);
 const mine=`(t.assignee_user_id=? OR t.assignee_position_id IN (SELECT value FROM json_each(?)))`;
 const row=await first(db,`SELECT
  (SELECT COUNT(*) FROM tasks t WHERE t.status<>'done' AND ${mine}) AS open,
  (SELECT COUNT(*) FROM tasks t WHERE t.status<>'done' AND t.due_date<>'' AND t.due_date<? AND ${mine}) AS overdue,
  (SELECT COUNT(*) FROM tasks t WHERE t.status<>'done' AND t.due_date=? AND ${mine}) AS dueToday,
  (SELECT COUNT(*) FROM tasks t WHERE t.status='waiting' AND ${mine}) AS waiting,
  (SELECT COUNT(*) FROM tasks t JOIN task_followers f ON f.task_id=t.id AND f.user_id=? WHERE t.status<>'done' AND NOT ${mine}) AS following,
  (SELECT COUNT(*) FROM tasks t JOIN task_followers f ON f.task_id=t.id AND f.user_id=? WHERE t.status<>'done' AND t.escalation_level>0 AND NOT ${mine}) AS escalatedToMe,
  (SELECT COUNT(*) FROM task_mentions WHERE user_id=? AND seen_at='') AS unseenMentions,
  (SELECT COUNT(*) FROM user_notifications WHERE user_id=? AND target_view='tasks' AND is_read=0 AND dedupe_key GLOB 'task-assigned:*') AS unreadAssignments,
  (SELECT COUNT(*) FROM task_reminders r JOIN tasks t ON t.id=r.task_id WHERE r.user_id=? AND t.status<>'done' AND (r.status='open' OR (r.status='snoozed' AND r.snooze_until<?))) AS openReminders,
  (SELECT COUNT(*) FROM conversation_messages m JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=? JOIN conversations c ON c.id=m.conversation_id AND c.is_active=1 AND c.type IN ('task','project')
    WHERE m.deleted_at='' AND m.sender_user_id<>? AND ${unreadMessageSql('m')}) AS unreadTaskMessages,
  (SELECT COUNT(*) FROM conversation_messages m JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=? JOIN conversations c ON c.id=m.conversation_id AND c.is_active=1 AND c.type='project'
    WHERE m.deleted_at='' AND m.sender_user_id<>? AND ${unreadMessageSql('m')}) AS unreadProjectMessages`,
  [me,positions,today,me,positions,today,me,positions,me,positions,me,me,positions,me,me,positions,me,me,me,today,me,me,me,me]);
 return Object.fromEntries(Object.entries(row||{}).map(([key,value])=>[key,Number(value||0)]));
}
export async function directory(db){
 const accounts=await all(db,`SELECT id,display_name AS name,role_title AS roleTitle,avatar_key AS avatarKey FROM factory_users WHERE is_active=1 ORDER BY display_name`);
 const hasChart=await first(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='org_chart_publications'");
 const titles=hasChart?await publishedAccountTitles(db):{};
 const users=accounts.map(row=>({...row,positionTitles:titles[row.id]??[]}));
 if(!await hasPositionTables(db))return {users,positions:[]};
 const positions=await all(db,`SELECT p.id,p.title,p.department,p.parent_id AS parentId FROM hr_positions p WHERE p.is_active=1 ORDER BY p.sort_order,p.title`);
 const holders=await all(db,`SELECT a.position_id AS positionId,l.user_id AS userId,u.display_name AS name FROM hr_position_assignments a
  JOIN personnel pe ON pe.id=a.personnel_id AND pe.is_active=1 JOIN daily_report_penalty_links l ON l.personnel_id=a.personnel_id
  JOIN factory_users u ON u.id=l.user_id AND u.is_active=1 WHERE a.ends_at=''`);
 return {users,positions:positions.map(row=>({...row,holders:holders.filter(holder=>holder.positionId===row.id).map(({positionId:_,...holder})=>holder)}))};
}
export async function dailyTaskProgress(db,userId,reportDate){
 return all(db,`SELECT r.id,r.task_id AS taskId,t.title AS taskTitle,r.body,r.progress_percent AS progressPercent,r.created_at AS createdAt
  FROM task_reports r JOIN tasks t ON t.id=r.task_id WHERE r.author_user_id=? AND r.report_date=? AND r.add_to_daily=1 ORDER BY r.created_at`,[userId,reportDate]);
}

// ---------- escalation job ----------
async function escalationRecipients(db,task,target){
 if(target==='factory-manager')return resolvableFinalApproverUserIds(db);
 const level1=await supervisorUserIdsForAssignee(db,{userId:task.assignee_user_id,positionId:task.assignee_position_id});
 if(target==='supervisor')return level1;
 const result=new Set();
 for(const id of level1)for(const manager of await supervisorUserIdsForUser(db,id))result.add(manager);
 return [...result];
}
// A page may contain many tasks with the same position. Resolve live position holders in SQL
// and insert only missing reminders, including when a previous run stopped after this page.
async function recordDueReminders(db,tasks,today,kind,withPositions){
 const inputs=tasks.map(task=>[task.id,task.due_date,kind==='due'?'مهلت امروز است':`${daysBetween(task.due_date,today).toLocaleString('fa-IR')} روز از مهلت گذشته است`]);
 const positionRecipients=withPositions?`UNION SELECT p.id,p.due_date,p.detail,u.id FROM page p
   JOIN hr_positions pos ON pos.id=p.assignee_position_id AND pos.is_active=1
   JOIN hr_position_assignments a ON a.position_id=pos.id AND a.ends_at=''
   JOIN personnel pe ON pe.id=a.personnel_id AND pe.is_active=1
   JOIN daily_report_penalty_links l ON l.personnel_id=pe.id
   JOIN factory_users u ON u.id=l.user_id AND u.is_active=1`:'';
 const result=await db.prepare(`WITH page AS (
   SELECT t.id,t.due_date,t.assignee_user_id,t.assignee_position_id,json_extract(j.value,'$[2]') AS detail
   FROM json_each(?) j JOIN tasks t ON t.id=json_extract(j.value,'$[0]')
   WHERE t.status<>'done' AND t.due_date=json_extract(j.value,'$[1]')
 ), recipients(id,due_date,detail,user_id) AS (
   SELECT id,due_date,detail,assignee_user_id FROM page WHERE assignee_user_id<>'' ${positionRecipients}
 ), deliveries AS (SELECT *,?||':'||id||':'||due_date||':'||user_id AS dedupe FROM recipients)
 INSERT OR IGNORE INTO task_reminders(id,dedupe_key,user_id,task_id,kind,level,detail)
 SELECT 'TRM-'||lower(hex(randomblob(16))),dedupe,user_id,id,?,0,detail FROM deliveries d
 WHERE NOT EXISTS(SELECT 1 FROM task_reminders r WHERE r.dedupe_key=d.dedupe)`).bind(json(inputs),kind,kind).run();
 return Number(result.meta.changes);
}

async function escalateTask(db,task,today,system){
 const overdue=daysBetween(task.due_date,today);
 const steps=task.project_id?safeEscalation(task.escalation_json):DEFAULT_ESCALATION;
 const previous=Number(task.escalation_level);
 const eligible=steps.slice(previous).filter(step=>overdue>=step.afterDays);
 if(!eligible.length)return {reminders:0,levels:0};
 const assignees=new Set([task.assignee_user_id,...await positionHolderUserIds(db,task.assignee_position_id)]);
 const deliveries=[];
 for(const [index,step] of eligible.entries()){
  const level=previous+index+1;
  for(const userId of new Set(await escalationRecipients(db,task,step.target))){
   if(assignees.has(userId))continue;
   deliveries.push({userId,level,detail:`ارجاع پلهٔ ${level.toLocaleString('fa-IR')} · ${overdue.toLocaleString('fa-IR')} روز تأخیر`,key:`escalation:${task.id}:${task.due_date}:${level}:${userId}`});
  }
 }
 const next=previous+eligible.length,eventId=newId('TEV'),targets=json(deliveries);
 // The event is the transaction's claim. A competing run, reassignment, closure or new due date
 // leaves it absent. Every following write in this atomic batch requires that exact claim.
 const claim='EXISTS(SELECT 1 FROM task_events WHERE id=?)';
 const targetsSql=`FROM json_each(?) j WHERE ${claim}`;
 const members=new Set([...await taskParticipants(db,task),...deliveries.map(row=>row.userId)]);
 const result=await db.batch([
  db.prepare(`INSERT INTO task_events(id,task_id,project_id,actor_user_id,actor_name,action,detail)
    SELECT ?,id,project_id,?,?,'escalated',? FROM tasks WHERE id=? AND revision=? AND due_date=? AND status<>'done' AND escalation_level=?
    AND COALESCE((SELECT escalation_json FROM task_projects p WHERE p.id=tasks.project_id),'')=?`)
   .bind(eventId,system.id,system.displayName,String(next),task.id,task.revision,task.due_date,previous,task.escalation_json||''),
  db.prepare(`INSERT OR IGNORE INTO task_followers(task_id,user_id,reason,added_by_user_id)
    SELECT ?,j.value->>'$.userId','supervisor',? ${targetsSql}`).bind(task.id,system.id,targets,eventId),
  db.prepare(`INSERT OR IGNORE INTO task_reminders(id,dedupe_key,user_id,task_id,kind,level,detail)
    SELECT 'TRM-'||lower(hex(randomblob(16))),j.value->>'$.key',j.value->>'$.userId',?,'escalation',j.value->>'$.level',j.value->>'$.detail' ${targetsSql}`)
   .bind(task.id,targets,eventId),
  db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
    SELECT 'NTF-'||lower(hex(randomblob(16))),'task-'||(j.value->>'$.key'),u.id,?,?,'tasks' FROM json_each(?) j
    JOIN factory_users u ON u.id=(j.value->>'$.userId') AND u.is_active=1 WHERE ${claim}`)
   .bind(`ارجاع وظیفهٔ عقب‌افتاده: ${task.title}`.slice(0,200),`${overdue.toLocaleString('fa-IR')} روز از مهلت گذشته است`,targets,eventId),
  ...taskConversationStatements(db,task,system,members,eventId),
  db.prepare(`UPDATE tasks SET escalation_level=?,escalated_at=CURRENT_TIMESTAMP WHERE id=? AND ${claim}`).bind(next,task.id,eventId),
 ]);
 return {reminders:Number(result[2].meta.changes),levels:result[0].meta.changes?eligible.length:0};
}

export async function runTaskEscalations(db,now=new Date()){
 await ensureTaskSchema(db);
 const today=tehranDay(now),system={id:'system-task-escalation',displayName:'دستیار BPA'};
 const summary={checked:0,reminders:0,escalations:0};
 const ceiling=await first(db,'SELECT MAX(rowid) AS lastRow FROM tasks');
 if(ceiling?.lastRow==null)return summary;
 const withPositions=await hasPositionTables(db);
 // The host runs this job hourly. Finite, indexed rowid windows survive equal dates and avoid
 // offset drift. Give today's due notices priority over historical escalations and yield between pages.
 for(const kind of ['due','overdue']){
  let after=0;
  const dateFilter=kind==='due'?'t.due_date=?':"t.due_date<>'' AND t.due_date<?";
  for(;;){
   const rows=await all(db,`SELECT t.rowid AS cursor,t.id,t.revision,t.due_date,t.escalation_level,t.assignee_user_id,t.assignee_position_id,
     t.title,t.project_id,t.created_by_user_id,t.conversation_id,p.escalation_json FROM tasks t LEFT JOIN task_projects p ON p.id=t.project_id
     WHERE t.rowid>? AND t.rowid<=? AND t.status<>'done' AND ${dateFilter} ORDER BY t.rowid LIMIT 100`,[after,ceiling.lastRow,today]);
   if(!rows.length)break;
   summary.checked+=rows.length;
   summary.reminders+=await recordDueReminders(db,rows,today,kind,withPositions);
   if(kind==='overdue')for(const task of rows){
    const advanced=await escalateTask(db,task,today,system);
    summary.reminders+=advanced.reminders;summary.escalations+=advanced.levels;
   }
   if(rows.length<100)break;
   after=rows.at(-1).cursor;
   await new Promise(resolve=>setTimeout(resolve,0));
  }
 }
 return summary;
}

const personalAssigneeSql = '(t.assignee_user_id=? OR t.assignee_position_id IN (SELECT value FROM json_each(?)))';

export async function readablePersonalTaskIds(db,userId,taskIds){
 const positions = await taskAssignmentPositionIds(db,userId);
 const matched = await all(db,`SELECT t.id FROM tasks t
  WHERE t.id IN (SELECT value FROM json_each(?)) AND ${personalAssigneeSql}`,[json(taskIds),userId,json(positions)]);
 return matched.map(row=>String(row.id));
}

export async function readableTaskIds(db,context,taskIds){
 const visible=visibilitySql(context);
 const rows=await all(db,`SELECT t.id FROM tasks t WHERE ${visible.sql}
  AND t.id IN (SELECT value FROM json_each(?))`,[...visible.args,json(taskIds)]);
 return rows.map(row=>String(row.id));
}

// Dashboard summaries share the task assignment, project and visibility rules.
export async function personalTaskSummary(db, context) {
 const me = context.user.id, today = tehranDay();
 const rows = await all(db, `SELECT t.id,t.title,t.due_date AS dueDate,
  COUNT(*) OVER() AS total, SUM(CASE WHEN t.due_date<>'' AND t.due_date<? THEN 1 ELSE 0 END) OVER() AS overdue
  FROM tasks t
  WHERE t.status<>'done' AND ${personalAssigneeSql}
  ORDER BY (t.due_date=''),t.due_date,t.created_at DESC,t.id LIMIT 6`, [today,me,json(context.positionIds)]);
 const projectScope = context.oversight ? '1=1' : 'id IN (SELECT project_id FROM task_project_members WHERE user_id=?)';
 const projects = await first(db, `SELECT COUNT(*) AS total FROM task_projects WHERE status='active' AND ${projectScope}`, context.oversight ? [] : [me]);
 return { rows, total: Number(rows[0]?.total || 0), overdue: Number(rows[0]?.overdue || 0), projects: Number(projects?.total || 0) };
}

export async function personalUnreadMentions(db, user, context, canViewChat) {
 const scopes = [], args = [user.id,user.id];
 if (canViewChat) {
  scopes.push(`(m.source='chat' AND EXISTS (
    SELECT 1 FROM conversation_messages msg
    JOIN conversations c ON c.id=msg.conversation_id AND c.is_active=1
    JOIN conversation_members cm ON cm.conversation_id=c.id AND cm.user_id=m.user_id
    WHERE msg.id=m.message_id AND c.id=m.conversation_id AND msg.deleted_at='' AND msg.sender_user_id=m.actor_user_id
  ))`);
 }
 if (context) {
  const visibility = visibilitySql(context);
  scopes.push(`(m.source='task-report' AND EXISTS (
    SELECT 1 FROM task_reports r JOIN tasks t ON t.id=r.task_id
    WHERE r.id=m.report_id AND t.id=m.task_id AND r.author_user_id=m.actor_user_id AND ${visibility.sql}
  ))`);
  args.push(...visibility.args);
 }
 if (!scopes.length) return { rows: [], total: 0 };
 const rows = await all(db,`SELECT m.id,m.source,m.actor_name AS actorName,m.conversation_id AS conversationId,
  m.message_id AS messageId,m.task_id AS taskId,m.report_id AS reportId,m.excerpt,COUNT(*) OVER() AS total
  FROM task_mentions m WHERE m.user_id=? AND m.actor_user_id<>? AND m.seen_at='' AND (${scopes.join(' OR ')})
  ORDER BY m.created_at DESC,m.id DESC LIMIT 6`,args);
 return { rows, total: Number(rows[0]?.total || 0) };
}
