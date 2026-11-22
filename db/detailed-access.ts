import {operationRows,mergeOperationRows} from './access-operations.mjs';
import {operationFields,supportedOperation} from '../app/lib/access-operations.mjs';
import {AuthUser,hasRolePermission,permissionsForUser,isSystemOwner} from './auth';
import {getRuntimeD1} from './runtime-schema';
import {accessScopeIds,flowReportScope,isProtectedAccessScope,isRoleOnlyAccessScope,scopeFields,validateAccessRows,resolveAccess,permissionAllows} from '../app/lib/access-policy.mjs';
import {systemOwnerScope} from '../app/lib/jk4-access-names.mjs';
type AccessRow={viewId:string;canView:number;canRecord:number;canEdit:number;canApprove:number;canDelete?:number;canExport?:number;canPrint?:number};
type Subject={kind:'role'|'user';id:string};
async function target(manager:AuthUser,kind:string,id:string,action:'view'|'edit') {
 if(!['role','user'].includes(kind)||!id||id.length>120)throw new Error('موضوع دسترسی معتبر نیست.');
 if(!await hasRolePermission(manager,kind==='role'?'admin:roles':'admin:users',action))throw new Error('FORBIDDEN');
 const d1=getRuntimeD1();
 if(kind==='user') {
  const user=await d1.prepare('SELECT id,display_name as displayName,role_title as roleTitle FROM factory_users WHERE id=?').bind(id).first<AuthUser>();
  if(!user)throw new Error('کاربر پیدا نشد.');
  if(action==='edit'&&!isSystemOwner(manager)&&await hasRolePermission(user,systemOwnerScope))throw new Error('FORBIDDEN');
  return {subject:{kind,id} as Subject,user};
 }
 const role=await d1.prepare('SELECT role_title FROM role_permissions WHERE role_title=? UNION SELECT role_title FROM factory_users WHERE role_title=?').bind(id,id).first();
 if(!role)throw new Error('نقش پیدا نشد.');
 return {subject:{kind,id} as Subject,user:null};
}
const rowSql='view_id as viewId,can_view as canView,can_record as canRecord,can_edit as canEdit,can_approve as canApprove';
export async function readDetailedAccess(manager:AuthUser,kind:string,id:string) {
 const {subject,user}=await target(manager,kind,id,'view');
 const d1=getRuntimeD1();
 // Snapshot the editable rows and revision together, never on the login path.
 const batch=await d1.batch([
  d1.prepare(`SELECT ${rowSql} FROM ${kind==='role'?'role_permissions WHERE role_title':'user_permission_overrides WHERE user_id'}=? ORDER BY view_id`).bind(id),
  d1.prepare('SELECT revision FROM access_subject_versions WHERE subject_type=? AND subject_id=?').bind(kind,id)
 ]);
 const baseline=kind==='role'?[]:await permissionsForUser(user!,undefined,false);
 const storedRows=(batch[0].results as unknown as AccessRow[]).filter(row=>kind==='role'||!isRoleOnlyAccessScope(row.viewId)||!row.canView);
 const roleDefaults=kind==='role'?storedRows.map(row=>row.viewId===flowReportScope?{...row,canExport:row.canView}:row):storedRows;
 const rows=mergeOperationRows(roleDefaults,await operationRows(d1,kind,id),baseline) as AccessRow[];
 const revision=Number((batch[1].results[0] as {revision?:number}|undefined)?.revision||0);

 return {subject,roleTitle:kind==='role'?id:user!.roleTitle,displayName:kind==='role'?id:user!.displayName,rows,revision,
  baseline,effective:resolveAccess(kind==='role'?id:user!.roleTitle,kind==='role'?rows:baseline,kind==='role'?[]:rows,kind==='user'?id:''),scopeIds:accessScopeIds,
  canManageProtectedGrants:isSystemOwner(manager)};
}
export async function saveDetailedAccess(manager:AuthUser,payload:{kind?:unknown;id?:unknown;rows?:unknown;revision?:unknown;reason?:unknown}) {
 const kind=String(payload.kind||''),id=String(payload.id||'');
 await target(manager,kind,id,'edit');
 if(!Number.isSafeInteger(payload.revision)||Number(payload.revision)<0)throw new Error('نسخهٔ دسترسی ارسال نشده است؛ دوباره بارگذاری کنید.');
 const rows=validateAccessRows(payload.rows) as AccessRow[];
 if(kind==='user'&&rows.some(row=>isRoleOnlyAccessScope(row.viewId)&&row.canView))throw new Error('این مجوز فقط از طریق نقش قابل تنظیم است.');
 const before=await readDetailedAccess(manager,kind,id);
 if(before.revision!==payload.revision)throw new Error('ACCESS_CHANGED');
 const protectedGrants=(entries:AccessRow[])=>JSON.stringify(entries.filter(row=>isProtectedAccessScope(row.viewId)).map(row=>[row.viewId,...scopeFields(row.viewId).map(field=>Number(Boolean(row[field as keyof AccessRow])))]).sort());
 const nextEffective=resolveAccess(before.roleTitle,kind==='role'?rows:before.baseline,kind==='role'?[]:rows,kind==='user'?id:'') as AccessRow[];
 if(!before.canManageProtectedGrants&&(protectedGrants(rows)!==protectedGrants(before.rows)||protectedGrants(nextEffective)!==protectedGrants(before.effective)))throw new Error('FORBIDDEN');
 const d1=getRuntimeD1();
 const ownTarget=kind==='user'?id===manager.id:id===manager.roleTitle;
 if(ownTarget) {
  const next=kind==='role'?await permissionsForUser(manager,rows.map(r=>({...r,roleTitle:id}))):resolveAccess(manager.roleTitle,await permissionsForUser(manager,undefined,false),rows,manager.id);
  if(!['admin','admin:roles','admin:users'].every(scope=>permissionAllows({...manager,permissions:next},scope,'edit')))throw new Error('دسترسی مدیریت خودتان را نمی‌توانید ببندید.');
  if(isSystemOwner(manager)&&!isSystemOwner({...manager,permissions:next}))throw new Error('دسترسی مالک حساب خود را نمی‌توانید ببندید.');
 }
 const field=kind==='role'?'role_title':'user_id';
 const table=kind==='role'?'role_permissions':'user_permission_overrides';
 const normalized=kind==='role'&&!rows.some(r=>r.viewId==='dashboard')?[...rows,{viewId:'dashboard',canView:1,canRecord:0,canEdit:0,canApprove:0}]:rows;
 try {await d1.batch([
  d1.prepare("SELECT CASE WHEN COALESCE((SELECT revision FROM access_subject_versions WHERE subject_type=? AND subject_id=?),0)=? THEN 1 ELSE json('ACCESS_CHANGED') END").bind(kind,id,payload.revision),
  d1.prepare('INSERT INTO access_subject_versions(subject_type,subject_id,revision) VALUES (?,?,1) ON CONFLICT(subject_type,subject_id) DO UPDATE SET revision=revision+1').bind(kind,id),
  d1.prepare(`DELETE FROM ${table} WHERE ${field}=?`).bind(id),
  d1.prepare('DELETE FROM access_operation_grants WHERE subject_type=? AND subject_id=?').bind(kind,id),
  ...normalized.flatMap(row=>Object.entries(operationFields).filter(([action])=>supportedOperation(row.viewId,action)).map(([action,field])=>d1.prepare('INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES(?,?,?,?,?)').bind(kind,id,row.viewId,action,Number(Boolean(row[field as keyof AccessRow]))))),
  ...normalized.map(row=>d1.prepare(`INSERT INTO ${table}(${kind==='role'?'id,':''}${field},view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES (${kind==='role'?'?,':''}?,?,?,?,?,?,?)`).bind(...(kind==='role'?[`RPERM-${crypto.randomUUID()}`]:[]),id,row.viewId,row.canView,row.canRecord,row.canEdit,row.canApprove,manager.id)),
  d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES (?,'access','update_detailed_access',?,?,?,?,?,?,?)`).bind(`AUD-${crypto.randomUUID()}`,kind,id,`ویرایش دسترسی تفصیلی ${before.displayName}`,JSON.stringify({revision:before.revision,rows:before.rows}),JSON.stringify({revision:before.revision+1,rows:normalized,reason:String(payload.reason||'').trim().slice(0,500)}),manager.id,manager.displayName)
 ]);}catch(error){
  if(error instanceof Error && /ACCESS_CHANGED|malformed JSON/i.test(error.message))throw new Error('ACCESS_CHANGED');
  throw error;
 }
 return readDetailedAccess(manager,kind,id);
}
