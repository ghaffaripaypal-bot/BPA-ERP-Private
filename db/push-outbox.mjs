import {validPushEndpoint} from './push-store.mjs';
const lifetime=24*60*60*1000;
export async function collectPushWork(db,users,now=Date.now()){
 for(const {userId,notices} of users){
  const devices=(await db.prepare('SELECT id FROM push_subscriptions WHERE user_id=? AND enabled=1').bind(userId).all()).results;
  for(const n of notices){
   if(!['action','approval','purchase','ncr'].includes(n.category))continue;
   const eventId=crypto.randomUUID(),statements=[db.prepare('INSERT OR IGNORE INTO push_events(id,user_id,category,notice_key,target,created_at,expires_at) VALUES(?,?,?,?,?,?,?)').bind(eventId,userId,n.category,n.key,n.target,now,now+lifetime)];
   for(const d of devices){
    statements.push(db.prepare(`INSERT OR IGNORE INTO push_outbox(id,event_id,subscription_id)
     SELECT ?,e.id,s.id FROM push_events e JOIN push_subscriptions s ON s.id=? JOIN factory_users u ON u.id=s.user_id
     LEFT JOIN push_preferences p ON p.user_id=u.id WHERE e.user_id=? AND e.notice_key=? AND e.expires_at>?
     AND s.enabled=1 AND u.is_active=1 AND COALESCE(p.${n.category},1)=1
     AND NOT EXISTS(SELECT 1 FROM push_seen z WHERE z.subscription_id=s.id AND z.notice_key=e.notice_key)`)
     .bind(crypto.randomUUID(),d.id,userId,n.key,now));
    statements.push(db.prepare('INSERT OR IGNORE INTO push_seen(subscription_id,notice_key) VALUES(?,?)').bind(d.id,n.key));
   }
   await db.batch(statements);
  }
 }
}
const bodies={action:'یک کار نیازمند اقدام شماست.',approval:'یک مورد منتظر تأیید شماست.',purchase:'خرید منتظر تحویل به انبار است.',ncr:'یک عدم انطباق جدید به شما ارجاع شده است.'};
export async function deliverPushWork(db,{now=Date.now(),candidates,send,limit=20}){
 const pending=(await db.prepare(`SELECT id FROM push_outbox WHERE status='pending' AND retry_at<=? AND lease_until<=? AND attempts<5 ORDER BY rowid LIMIT ?`).bind(now,now,limit).all()).results;
 for(const row of pending){
  const owner=crypto.randomUUID();const claimed=await db.prepare(`UPDATE push_outbox SET lease_owner=?,lease_until=?,attempts=attempts+1 WHERE id=? AND status='pending' AND lease_until<=? AND retry_at<=? AND attempts<5 RETURNING *`).bind(owner,now+60000,row.id,now,now).all();if(!claimed.results.length)continue;
  const job=claimed.results[0];const finish=(status,code='')=>db.prepare('UPDATE push_outbox SET status=?,error_code=?,lease_until=0,lease_owner=?,sent_at=? WHERE id=? AND lease_owner=?').bind(status,code,'',status==='sent'?now:null,job.id,owner).run();
  try{
   const s=await db.prepare(`SELECT s.*,u.is_active,e.category,e.notice_key,e.target,e.expires_at,e.user_id AS event_user FROM push_subscriptions s JOIN factory_users u ON u.id=s.user_id JOIN push_events e ON e.id=? WHERE s.id=?`).bind(job.event_id,job.subscription_id).first();
   if(!s||!s.enabled||!s.is_active||s.user_id!==s.event_user||s.expires_at<=now){await finish('expired');continue;}
   const preference=await db.prepare(`SELECT ${s.category} AS enabled FROM push_preferences WHERE user_id=?`).bind(s.user_id).first();if(preference&& !preference.enabled){await finish('expired');continue;}
   // Re-evaluate actual record status, assignment and permission immediately before delivery.
   const visible=await candidates(s.user_id);const current=visible.find(n=>n.key===s.notice_key&&n.category===s.category);
   if(!current){await finish('expired');continue;}
   validPushEndpoint(s.endpoint);
   await send({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}},JSON.stringify({title:'سامانه کارخانه',body:bodies[s.category],url:current.target,tag:'bpa-'+job.event_id}),{TTL:Math.max(1,Math.min(3600,Math.floor((s.expires_at-now)/1000))),timeout:10000});
   await finish('sent');
  }catch(error){
   const status=Number(error?.statusCode||0),gone=status===404||status===410;
   if(gone)await db.prepare('UPDATE push_subscriptions SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(job.subscription_id).run();
   if(gone||job.attempts>=5||status>=400&&status<500&&status!==429)await finish('failed',gone?'ENDPOINT_GONE':'DELIVERY_REJECTED');
   else await db.prepare('UPDATE push_outbox SET retry_at=?,lease_until=0,lease_owner=?,error_code=? WHERE id=? AND lease_owner=?').bind(now+Math.min(3600000,30000*2**job.attempts),'',status===429?'RATE_LIMIT':'TRANSPORT_ERROR',job.id,owner).run();
  }
 }
}
