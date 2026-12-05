import {canReviewLeave,hrSubmissionRouting,leavePending,leaveReviewAuthorityFence} from './leave-approval.mjs';
import {hrReviewerSql} from './factory-hr-approval.mjs';
import {supervisorNoticeSelectSql} from './hr-position-tree.mjs';

export class HrRequestEditError extends Error {
  constructor(message,status=400) { super(message); this.status=status; }
}
export const editConflict=()=>new HrRequestEditError('درخواست یا دسترسی هم‌زمان تغییر کرده است. فهرست را تازه کنید.',409);

export function requestEditAuthority(context,user,row,canRecord,approved) {
  const stage=approved?'pending_manager':row.status;
  if(!row.personnelActive||!leavePending.includes(stage))return null;
  if((!approved||row.finalUserId===user.id)&&canReviewLeave(context,user.id,{...row,status:stage}))return stage;
  if(approved&&row.supervisorApproved&&row.supervisorUserId===user.id&&
    canReviewLeave(context,user.id,{...row,status:'pending_supervisor'}))return 'pending_supervisor';
  return row.createdByUserId===user.id&&canRecord?'creator':null;
}

export function amendmentReviewer(context,user,row,amendment) {
  return Boolean(row.personnelActive&&amendment&&leavePending.includes(amendment.status)&&
    canReviewLeave(context,user.id,{...row,status:amendment.status}));
}

export function amendmentView(amendment,canReview) {
  return amendment?{id:amendment.id,revision:amendment.revision,status:amendment.status,
    reason:amendment.reason,fields:JSON.parse(amendment.fields_json),canReview,
    ...(amendment.rejection_reason?{rejectionReason:amendment.rejection_reason}:{}),
  }:undefined;
}

export async function latestHrAmendments(db,kind) {
  const rows=(await db.prepare(`SELECT a.* FROM hr_request_amendments a WHERE kind=? AND NOT EXISTS
    (SELECT 1 FROM hr_request_amendments later WHERE later.kind=a.kind AND later.entity_id=a.entity_id AND later.rowid>a.rowid)`)
    .bind(kind).all()).results;
  return new Map(rows.map(row=>[row.entity_id,row]));
}

export function requestEditReason(input,allowedFields,required) {
  if(Object.keys(input).some(key=>!['action','id','expectedRevision','reason',...allowedFields].includes(key)))
    throw new HrRequestEditError('فقط اطلاعات همین درخواست قابل اصلاح است.');
  const reason=typeof input.reason==='string'?input.reason.trim():'';
  if((required&&!reason)||reason.length>500)throw new HrRequestEditError('دلیل اصلاح را تا ۵۰۰ نویسه وارد کنید.');
  return reason;
}

export function activeHrEditActorFence(db,user,personnelId) {
  return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM factory_users u WHERE u.id=? AND u.role_title=? AND u.is_active=1)
    AND EXISTS(SELECT 1 FROM personnel p WHERE p.id=? AND p.is_active=1) THEN 1 ELSE json('HR_EDIT_CONFLICT') END`)
    .bind(user.id,user.roleTitle,personnelId);
}

export async function runHrEdit(db,statements) {
  try{await db.batch(statements);}
  catch(error){
    if(/malformed JSON|UNIQUE constraint failed: hr_request_amendments\.(?:kind|entity_id)/.test(String(error)))throw editConflict();
    throw error;
  }
}

export function requestEditAudit(db,user,kind,entityId,action,summary,before,after) {
  return db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).bind('AUD-'+crypto.randomUUID(),kind==='leave'?'payroll':'personnel',
    action,kind==='leave'?'personnel_leave':'personnel_work',entityId,summary,JSON.stringify(before),JSON.stringify(after),user.id,user.displayName);
}

function amendmentNotice(db,id,kind,row,stage) {
  const reviewers=stage==='pending_supervisor'?supervisorNoticeSelectSql('?'):`SELECT (${hrReviewerSql('?')}) AS user_id`;
  const label=kind==='leave'?'مرخصی':'اضافه‌کاری';
  const reviewerLabel=stage==='pending_supervisor'?'سرپرست':'نهایی';
  return db.prepare(`INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
    SELECT 'NTF-HRA-'||?||'-'||src.user_id,?||src.user_id,src.user_id,?,?,'leave'
    FROM (${reviewers}) src WHERE src.user_id IS NOT NULL
    ON CONFLICT(dedupe_key) DO UPDATE SET title=excluded.title,is_read=0,read_at='',created_at=CURRENT_TIMESTAMP`)
    .bind(id,amendmentNoticePrefix(kind,row.id,id),`اصلاحیهٔ ${label} در انتظار تأیید ${reviewerLabel}`,
      `برای بررسی، درخواست ${label} را در مرخصی پرسنل باز کنید.`,row.personnelId);
}

const amendmentNoticePrefix=(kind,entity,id)=>`hr-amendment:${kind}:${entity}:${id}:`;

export async function submitHrAmendment(db,user,{kind,row,revision,fields,reason,fences}) {
  const id='HRA-'+crypto.randomUUID();
  const routing=await hrSubmissionRouting(db,{id:''},row.personnelId);
  await runHrEdit(db,[...fences,routing.fence,
    db.prepare(`INSERT INTO hr_request_amendments
      (id,kind,entity_id,personnel_id,base_revision,fields_json,reason,status,submitted_by_user_id)
      VALUES(?,?,?,?,?,?,?,?,?)`)
      .bind(id,kind,row.id,row.personnelId,revision,JSON.stringify(fields),reason,routing.status,user.id),
    requestEditAudit(db,user,kind,row.id,`request_${kind}_amendment`,'درخواست اصلاح پس از تأیید',row,{amendmentId:id,fields,reason,status:routing.status}),
    amendmentNotice(db,id,kind,row,routing.status),
  ]);
}

export async function decideHrAmendment(db,user,context,{kind,row,revision,input,revisionFence,apply}) {
  if(Object.keys(input).some(key=>!['action','id','amendmentId','expectedRevision','reason'].includes(key)))
    throw new HrRequestEditError('فقط تأیید یا رد اصلاحیه در این مرحله مجاز است.');
  const reject=input.action.startsWith('reject-');
  const reason=typeof input.reason==='string'?input.reason.trim():'';
  if(reject&&(!reason||reason.length>500))throw new HrRequestEditError('دلیل رد را تا ۵۰۰ نویسه وارد کنید.');
  const amendment=await db.prepare('SELECT * FROM hr_request_amendments WHERE kind=? AND entity_id=? AND id=?')
    .bind(kind,row.id,String(input.amendmentId||'')).first();
  if(!amendment)throw new HrRequestEditError('اصلاحیه پیدا نشد.',404);
  if(!leavePending.includes(amendment.status))throw editConflict();
  if(!amendmentReviewer(context,user,row,amendment))throw new HrRequestEditError('دسترسی بررسی این مرحله فعال نیست.',403);
  if(String(input.expectedRevision)!==String(amendment.revision)||(!reject&&amendment.base_revision!==revision)||amendment.personnel_id!==row.personnelId)
    throw editConflict();
  const stage=amendment.status;
  if(!reject&&stage==='pending_manager'&&amendment.supervisor_user_id===user.id)
    throw new HrRequestEditError('تأیید نهایی را حساب دیگری انجام می‌دهد؛ می‌توانید اصلاحیه را رد کنید تا دوباره ثبت شود.',409);
  const status=reject?'rejected':stage==='pending_supervisor'?'pending_manager':'approved';
  const fields=JSON.parse(amendment.fields_json);
  const changes=status==='approved'?await apply(fields):{before:row,after:row,fences:[],statements:[],settlement:[]};
  const action=(reject?'reject':status==='approved'?'approve':'review')+`_${kind}_amendment`;
  const reviewFence=leaveReviewAuthorityFence(db,user,{...row,status:stage});
  const noticePrefix=amendmentNoticePrefix(kind,row.id,amendment.id);
  await runHrEdit(db,[reviewFence,revisionFence,...changes.fences,
    db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM hr_request_amendments WHERE id=? AND status=?
      AND revision=? AND base_revision=?) THEN 1 ELSE json('HR_AMENDMENT_CONFLICT') END`)
      .bind(amendment.id,stage,amendment.revision,amendment.base_revision),
    db.prepare(`UPDATE hr_request_amendments SET status=?,revision=revision+1,
      supervisor_user_id=CASE WHEN ?='pending_supervisor' THEN ? ELSE supervisor_user_id END,
      final_user_id=CASE WHEN ?='pending_manager' THEN ? ELSE final_user_id END,
      rejection_reason=? WHERE id=?`).bind(status,stage,user.id,stage,user.id,reject?reason:'',amendment.id),
    ...changes.statements,
    requestEditAudit(db,user,kind,row.id,action,reject?'رد اصلاحیه':status==='approved'?'تأیید نهایی اصلاحیه':'تأیید اصلاحیه توسط سرپرست',
      changes.before,{...changes.after,amendmentId:amendment.id,amendmentStatus:status,reason:amendment.reason,fields,
        ...(reject?{rejectionReason:reason}:{}),...(status==='approved'?{approvalPolicy:'factory-manager-v1'}:{})}),
    ...changes.settlement,
    db.prepare("UPDATE user_notifications SET is_read=1,read_at=CURRENT_TIMESTAMP WHERE substr(dedupe_key,1,length(?))=?")
      .bind(noticePrefix,noticePrefix),
    ...(status==='pending_manager'?[amendmentNotice(db,amendment.id,kind,row,status)]:[]),
  ]);
}
