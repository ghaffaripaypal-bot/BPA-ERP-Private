// This module deliberately has no auth/runtime imports: callers authenticate and
// authorize the selected account before entering this storage boundary.
const BROWSER_SESSION_DAYS=400;
export const browserSessionDuration='+'+BROWSER_SESSION_DAYS+' days';
export const browserSessionMaxAge=BROWSER_SESSION_DAYS*24*60*60;

export function browserSessionCookie(request,id){
 const parts=['bpa_session='+id,'Path=/','HttpOnly','SameSite=Strict'];
 if(new URL(request.url).protocol==='https:')parts.push('Secure');
 parts.push('Max-Age='+(id?browserSessionMaxAge:0));
 return parts.join('; ');
}

// Issued session IDs are credentials. Return prepared revocations so callers
// can commit password/credential changes and disarm old sessions together.
export async function credentialSessionRevocations(db,userId,keepSessionId=''){
 const statements=[db.prepare("UPDATE app_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND id<>? AND revoked_at=''").bind(userId,keepSessionId)];
 const {results}=await db.prepare(
  "SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('push_subscriptions','push_outbox','sms_login_challenges')"
 ).all();
 const tables=new Set(results.map(row=>row.name));
 if(tables.has('sms_login_challenges'))statements.push(db.prepare(
  "UPDATE sms_login_challenges SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND used_at=''"
 ).bind(userId));
 if(tables.has('push_subscriptions')){
  const keepHash=keepSessionId?await digest(keepSessionId):null;
  const predicate="user_id=? AND (? IS NULL OR session_hash<>?)";
  if(tables.has('push_outbox'))statements.push(db.prepare(
   "UPDATE push_outbox SET status='expired',lease_until=0,lease_owner='' WHERE status='pending' AND subscription_id IN(SELECT id FROM push_subscriptions WHERE "+predicate+")"
  ).bind(userId,keepHash,keepHash));
  statements.push(db.prepare(
   'UPDATE push_subscriptions SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE '+predicate
  ).bind(userId,keepHash,keepHash));
 }
 return statements;
}

const failure=(code,status=400)=>Object.assign(new Error(code),{status});
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
export const sessionCookieId=request=>(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('bpa_session='))?.slice('bpa_session='.length)||'';
const managementId=(id,userId)=>digest('bpa:session-management:v1:'+userId+':'+id);

export function sessionRequestMetadata(request){
 // eslint-disable-next-line no-control-regex -- the pattern deliberately matches control characters
 const ua=String(request?.headers.get('user-agent')||'').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,512);
 const platform=String(request?.headers.get('sec-ch-ua-platform')||'').replaceAll('"','');
 const device=/iPad|Macintosh.*Mobile/i.test(ua)?'تبلت iPad':/iPhone/i.test(ua)?'گوشی iPhone':/Android/i.test(ua)||platform==='Android'?'دستگاه Android':/Windows/i.test(ua)||platform==='Windows'?'رایانه ویندوز':/Macintosh|Mac OS X/i.test(ua)||platform==='macOS'?'رایانه Mac':/Linux/i.test(ua)||platform==='Linux'?'رایانه Linux':'';
 const browser=/Edg(?:e|A|iOS)?\//i.test(ua)?'Edge':/OPR\/|Opera\//i.test(ua)?'Opera':/Firefox\/|FxiOS\//i.test(ua)?'Firefox':/Chrome\/|CriOS\//i.test(ua)?'Chrome':/Version\/[\d.]+.*Safari\//i.test(ua)?'Safari':'';
 return {device,browser};
}

async function currentSession(db,actor,request){
 const id=sessionCookieId(request);
 const row=id?await db.prepare("SELECT id FROM app_sessions WHERE id=? AND user_id=? AND revoked_at='' AND expires_at>CURRENT_TIMESTAMP AND user_id IN(SELECT id FROM factory_users WHERE is_active=1)").bind(id,actor.id).first():null;
 if(!row)throw failure('AUTH_REQUIRED',401);
 return id;
}
async function activeRows(db,userId){
 return (await db.prepare("SELECT id,device_label,browser_label,created_at,last_active_at,expires_at FROM app_sessions WHERE user_id=? AND revoked_at='' AND expires_at>CURRENT_TIMESTAMP AND user_id IN(SELECT id FROM factory_users WHERE is_active=1) ORDER BY created_at DESC,id").bind(userId).all()).results;
}
export async function listManagedSessions(db,actor,request,targetUserId=actor.id){
 const current=await currentSession(db,actor,request),rows=await activeRows(db,targetUserId);
 const metadata=sessionRequestMetadata(request);
 return {sessions:await Promise.all(rows.map(async row=>({id:await managementId(row.id,targetUserId),device:row.device_label||(row.id===current?metadata.device:'')||'نامشخص',browser:row.browser_label||(row.id===current?metadata.browser:'')||'نامشخص',ip:'نامشخص',createdAt:row.created_at||null,lastActiveAt:row.last_active_at||null,expiresAt:row.expires_at,current:row.id===current})))};
}
export async function revokeManagedSessions(db,actor,request,payload,targetUserId=actor.id){
 const current=await currentSession(db,actor,request);
 if(payload.action!=='revoke'&&payload.action!=='revoke-others')throw failure('SESSION_ACTION_INVALID');
 const all=payload.action==='revoke-others';
 if(all&&payload.confirmed!==true)throw failure('SESSION_CONFIRM_REQUIRED');
 if(!all&&(typeof payload.id!=='string'||!/^[0-9a-f]{64}$/.test(payload.id)))throw failure('SESSION_NOT_FOUND',404);
 const rows=await activeRows(db,targetUserId),targets=[];
 for(const row of rows){const id=await managementId(row.id,targetUserId);if(all?row.id!==current:id===payload.id)targets.push({...row,managementId:id});}
 if(!all&&!targets.length)throw failure('SESSION_NOT_FOUND',404);
 const loggedOut=targets.some(row=>row.id===current);
 if(loggedOut&&payload.confirmed!==true)throw failure('SESSION_CONFIRM_REQUIRED');
 if(!targets.length)return {revoked:0,loggedOut:false};
 // Recheck the requesting and selected live sessions inside the same transaction
 // as revocation, notification shutdown and audit. A concurrent revoke fails
 // the complete batch instead of producing an unaudited/replayed mutation.
 const statements=[db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM app_sessions s JOIN factory_users u ON u.id=s.user_id WHERE s.id=? AND s.user_id=? AND s.revoked_at='' AND s.expires_at>CURRENT_TIMESTAMP AND u.is_active=1) THEN 1 ELSE json('SESSION_AUTH_CONFLICT') END").bind(current,actor.id)];
 if(all)statements.push(db.prepare("SELECT CASE WHEN (SELECT COUNT(*) FROM app_sessions WHERE user_id=? AND id<>? AND revoked_at='' AND expires_at>CURRENT_TIMESTAMP)=? THEN 1 ELSE json('SESSION_SET_CONFLICT') END").bind(targetUserId,current,targets.length));
 for(const row of targets)statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM app_sessions WHERE id=? AND user_id=? AND revoked_at='' AND expires_at>CURRENT_TIMESTAMP) THEN 1 ELSE json('SESSION_REVOKE_CONFLICT') END").bind(row.id,targetUserId));
 for(const row of targets){
  const pushHash=await digest(row.id);
  statements.push(db.prepare("UPDATE app_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?").bind(row.id,targetUserId),
   db.prepare("UPDATE push_subscriptions SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND session_hash=?").bind(targetUserId,pushHash),
   db.prepare("UPDATE push_outbox SET status='expired',lease_until=0,lease_owner='' WHERE status='pending' AND subscription_id IN(SELECT id FROM push_subscriptions WHERE user_id=? AND session_hash=?)").bind(targetUserId,pushHash),
   db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'access','revoke_session','session',?,?,'{}',?,?,?)").bind(crypto.randomUUID(),row.managementId,all?'خروج نشست از فهرست سایر نشست‌ها':'خروج نشست انتخاب‌شده',JSON.stringify({targetUserId,current:row.id===current,scope:all?'others':'selected'}),actor.id,actor.displayName));
 }
 try{await db.batch(statements);}catch(error){if(/SESSION_.*CONFLICT|malformed JSON/.test(String(error)))throw failure('SESSION_CONFLICT',409);throw error;}
 return {revoked:targets.length,loggedOut};
}
