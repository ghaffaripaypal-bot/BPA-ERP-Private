const MANAGER='usr-milad-zamani';
const PREFIX='purchase-review:';

// Only an audited pending -> under_review transition starts the clock. History
// insertion order distinguishes episodes even when two entries share a second.
// No created_at fallback: legacy rows without a trustworthy review date wait.
const currentReview=`FROM purchase_requests p
 JOIN purchase_request_history h ON h.purchase_request_id=p.id
 WHERE p.status='under_review' AND h.action='under-review' AND h.created_by_user_id='${MANAGER}'
 AND json_extract(CASE WHEN json_valid(h.before_data) THEN h.before_data ELSE '{}' END,'$.status')='pending'
 AND json_extract(CASE WHEN json_valid(h.after_data) THEN h.after_data ELSE '{}' END,'$.status')='under_review'
 AND strftime('%Y-%m-%d %H:%M:%S',h.created_at)=h.created_at
 AND h.rowid=(SELECT MAX(next.rowid) FROM purchase_request_history next WHERE next.purchase_request_id=p.id AND next.action IN ('under-review','approve','reject'))
 AND EXISTS(SELECT 1 FROM factory_users u WHERE u.id='${MANAGER}' AND u.is_active=1)`;

async function allowed(user,can){return user?.id===MANAGER&&await can('purchase','view')&&await can('purchase','approve');}

export function purchaseReviewReminderTarget(key,userId){
 if(userId!==MANAGER)return null;
 const match=/^purchase-review:([^:]+):([^:]+):(3|7):usr-milad-zamani$/.exec(String(key||''));
 return match?{purchaseRequestId:match[1],episodeId:match[2],days:Number(match[3])}:null;
}

export async function createPurchaseReviewReminders(db,user,can,now=new Date()){
 if(!await allowed(user,can))return {created:0};
 const stamp=now.toISOString();
 // One atomic INSERT per threshold rechecks the committed review episode and
 // active recipient. The existing unique dedupe key is also the durable receipt.
 const result=await db.batch([3,7].map(days=>db.prepare(`INSERT OR IGNORE INTO user_notifications
 (id,dedupe_key,user_id,title,detail,target_view,is_read,created_at)
 SELECT '${PREFIX}'||p.id||':'||h.id||':${days}',
 '${PREFIX}'||p.id||':'||h.id||':${days}:${MANAGER}','${MANAGER}',
 'یادآوری نتیجهٔ بررسی خرید',p.request_no||' · '||p.subject||' · ${days===3?'۳':'۷'} روز از شروع بررسی گذشته است؛ نتیجهٔ بررسی را مشخص کنید.',
 'purchase',0,? ${currentReview} AND julianday(h.created_at)<=julianday(?)-?`)
 .bind(stamp,stamp,days)));
 return {created:result.reduce((count,row)=>count+Number(row.meta?.changes||0),0)};
}

export async function currentPurchaseReviewReminder(db,user,key,can,now=new Date()){
 const target=purchaseReviewReminderTarget(key,user?.id);
 if(!target||!await allowed(user,can))return false;
 return !!await db.prepare(`SELECT p.id ${currentReview}
 AND p.id=? AND h.id=? AND julianday(h.created_at)<=julianday(?)-?`)
 .bind(target.purchaseRequestId,target.episodeId,now.toISOString(),target.days).first();
}
