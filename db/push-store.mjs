export const PUSH_CATEGORIES=['action','approval','purchase','ncr'];
export const pushDefaults=()=>Object.fromEntries(PUSH_CATEGORIES.map(k=>[k,true]));
const bad=code=>Object.assign(Error(code),{code});
export function validPushEndpoint(endpoint){
 if(typeof endpoint!=='string'||endpoint.length>2048)throw bad('PUSH_ENDPOINT_INVALID');
 let u;try{u=new URL(endpoint);}catch{throw bad('PUSH_ENDPOINT_INVALID');}
 const host=u.hostname;
 const allowed=host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:notify\.windows\.com|wns\.windows\.com)$/.test(host);
 if(!allowed||u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!u.pathname||u.pathname==='/')throw bad('PUSH_ENDPOINT_INVALID');
 return u.href;
}
function key(value,bytes){if(typeof value!=='string'||!/^[\w-]+$/.test(value))throw bad('PUSH_KEYS_INVALID');let raw;try{raw=Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));}catch{throw bad('PUSH_KEYS_INVALID');}if(raw.length!==bytes||(bytes===65&&raw[0]!==4))throw bad('PUSH_KEYS_INVALID');return value;}
export function validateSubscription(value){return{endpoint:validPushEndpoint(value?.endpoint),keys:{p256dh:key(value?.keys?.p256dh,65),auth:key(value?.keys?.auth,16)}};}
export async function hashPushSession(request){const id=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('bpa_session='))?.slice(12)||'';if(!id)throw bad('AUTH_REQUIRED');return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id))),b=>b.toString(16).padStart(2,'0')).join('');}
export async function pushSettings(db,userId){const p=await db.prepare('SELECT action,approval,purchase,ncr FROM push_preferences WHERE user_id=?').bind(userId).first();const devices=await db.prepare('SELECT id,device_label AS label,enabled,updated_at AS updatedAt FROM push_subscriptions WHERE user_id=? AND enabled=1 ORDER BY created_at DESC').bind(userId).all();return{preferences:Object.fromEntries(PUSH_CATEGORIES.map(k=>[k,p?!!p[k]:true])),devices:devices.results};}
export async function savePushPreferences(db,userId,p){if(!p||PUSH_CATEGORIES.some(k=>typeof p[k]!=='boolean')||Object.keys(p).some(k=>!PUSH_CATEGORIES.includes(k)))throw bad('PUSH_PREFERENCES_INVALID');await db.prepare('INSERT INTO push_preferences(user_id,action,approval,purchase,ncr) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET action=excluded.action,approval=excluded.approval,purchase=excluded.purchase,ncr=excluded.ncr').bind(userId,...PUSH_CATEGORIES.map(k=>Number(p[k]))).run();}
export async function saveSubscription(db,userId,sessionHash,value,label='',baseline=[]){
 const s=validateSubscription(value);const user=await db.prepare('SELECT is_active FROM factory_users WHERE id=?').bind(userId).first();if(!user?.is_active)throw bad('AUTH_REQUIRED');
 const old=await db.prepare('SELECT id,enabled,user_id FROM push_subscriptions WHERE endpoint=?').bind(s.endpoint).first();
 const statements=[db.prepare(`INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,session_hash,device_label) VALUES(?,?,?,?,?,?,?)
 ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,session_hash=excluded.session_hash,device_label=excluded.device_label,
 enabled_at=CASE WHEN push_subscriptions.enabled=0 OR push_subscriptions.user_id<>excluded.user_id THEN CURRENT_TIMESTAMP ELSE push_subscriptions.enabled_at END,enabled=1,updated_at=CURRENT_TIMESTAMP`)
 // eslint-disable-next-line no-control-regex -- the pattern deliberately matches control characters
 .bind(crypto.randomUUID(),userId,s.endpoint,s.keys.p256dh,s.keys.auth,sessionHash,String(label).replace(/[\x00-\x1f]/g,'').slice(0,80))];
 if(!old?.enabled){
  // Establish the current backlog as already seen, atomically with device enrollment.
  if(old){statements.push(db.prepare('DELETE FROM push_seen WHERE subscription_id=?').bind(old.id));statements.push(db.prepare("UPDATE push_outbox SET status='expired',lease_until=0,lease_owner='' WHERE subscription_id=? AND status='pending'").bind(old.id));}
  for(const noticeKey of new Set(baseline))statements.push(db.prepare('INSERT OR IGNORE INTO push_seen(subscription_id,notice_key) SELECT id,? FROM push_subscriptions WHERE endpoint=? AND user_id=?').bind(noticeKey,s.endpoint,userId));
 }
 await db.batch(statements);
 return (await db.prepare('SELECT id FROM push_subscriptions WHERE endpoint=? AND user_id=?').bind(s.endpoint,userId).first()).id;
}
export async function revokeSubscriptions(db,userId,{sessionHash='',id='',all=false}={}){if(!all&&!id&&!sessionHash)return;const scope=`user_id=?${all?'':id?' AND id=?':' AND session_hash=?'}`,args=[userId,...(all?[]:[id||sessionHash])];await db.batch([db.prepare(`UPDATE push_subscriptions SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE ${scope}`).bind(...args),db.prepare(`UPDATE push_outbox SET status='expired',lease_until=0,lease_owner='' WHERE status='pending' AND subscription_id IN(SELECT id FROM push_subscriptions WHERE ${scope})`).bind(...args)]);}
