export class CleanroomResolutionError extends Error{constructor(message,status=400){super(message);this.status=status;}}
export async function cancelCleanroomRemainder(d1,user,input,commit){
 const id=String(input.requestId||''),reason=String(input.reason||'').trim();
 if(reason.length<5||reason.length>1000)throw new CleanroomResolutionError('علت لغو مانده باید بین ۵ تا ۱۰۰۰ نویسه باشد.');
 const current=await d1.prepare('SELECT id,request_no as requestNo,status,requested_by_user_id as requestedByUserId FROM cleanroom_material_requests WHERE id=?').bind(id).first();
 if(!current)throw new CleanroomResolutionError('درخواست پیدا نشد.',404);
 if(!['requested','partially_delivered'].includes(current.status))throw new CleanroomResolutionError('فقط مانده درخواست باز قابل لغو است.',409);
 if(input.confirmation!==current.requestNo||input.expectedStatus!==current.status)throw new CleanroomResolutionError('شماره و وضعیت جاری درخواست را بررسی کنید.',409);
 const lines=(await d1.prepare('SELECT id,delivered_qty as deliveredQty FROM cleanroom_material_request_lines WHERE request_id=? ORDER BY id').bind(id).all()).results;
 const expected=input.expectedLines;
 if(!Array.isArray(expected)||expected.length!==lines.length||new Set(expected.map(r=>r.id)).size!==lines.length||lines.some(l=>!expected.some(e=>e.id===l.id&&e.deliveredQty===l.deliveredQty)))throw new CleanroomResolutionError('مقادیر تحویل تغییر کرده‌اند؛ فهرست را تازه کنید.',409);
 const historyId='CRH-'+crypto.randomUUID();
 const statements=[d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_requests WHERE id=? AND status=?)
 AND (SELECT COUNT(*) FROM cleanroom_material_request_lines WHERE request_id=?)=? THEN 1 ELSE json('CLEANROOM_CANCEL_CONFLICT') END`).bind(id,current.status,id,lines.length)];
 for(const line of lines)statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_request_lines WHERE request_id=? AND id=? AND delivered_qty=?) THEN 1 ELSE json('CLEANROOM_CANCEL_CONFLICT') END`).bind(id,line.id,line.deliveredQty));
 statements.push(
  d1.prepare("UPDATE cleanroom_material_requests SET status='cancelled',completed_by_user_id=?,completed_by_name=?,completed_at=CURRENT_TIMESTAMP WHERE id=?").bind(user.id,user.displayName,id),
  d1.prepare("UPDATE stock_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE source_type='cleanroom_request' AND source_id=? AND status='active'").bind(id),
  d1.prepare("INSERT INTO cleanroom_material_request_history(id,request_id,action,detail,created_by_user_id,created_by_name) VALUES(?,?,'cancel_remaining',?,?,?)").bind(historyId,id,reason,user.id,user.displayName),
  d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
   VALUES(?,'inventory','cancel_cleanroom_remaining','cleanroom_request',?,?,?,?,?,?)`).bind(crypto.randomUUID(),id,'لغو فقط مانده درخواست؛ بدون برگشت تحویل یا تغییر موجودی',JSON.stringify({status:current.status,lines}),JSON.stringify({status:'cancelled',reason}),user.id,user.displayName),
  d1.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES(?,?,?,'مانده درخواست کلین‌روم لغو شد',?,'cleanroom-requests')`).bind('NTF-'+crypto.randomUUID(),'cleanroom-cancel:'+historyId,current.requestedByUserId,current.requestNo+' · '+reason),
 );
 await commit(statements,{id});return id;
}
