import {randomBase32,normalizeFactorCode,matchingTotpStep,factorHash,encryptFactorSecret,decryptFactorSecret} from './totp.mjs';
import {CURRENT_PASSWORD_POLICY_VERSION} from './password-policy.mjs';
import {browserSessionDuration,credentialSessionRevocations,sessionRequestMetadata} from '../../db/session-management.mjs';
export class MfaError extends Error{constructor(message,status=400){super(message);this.status=status;}}
export const readMfa=async(db,userId)=>await db.prepare('SELECT * FROM user_mfa WHERE user_id=?').bind(userId).first();
export async function publicMfaSettings(db,userId,key){const row=await readMfa(db,userId);return {enabled:!!row&&row.method!=='none',method:row?.method||'none',totpAvailable:!!key&&key.length>=32,recoveryRemaining:JSON.parse(row?.recovery_hashes||'[]').length};}
const mobile=value=>String(value||'').replace(/[\s-]/g,'').replace(/^0098|^\+98|^98(?=9)/,'0');
export async function beginFactorChallenge(db,userId,purpose,method,key,sendSms,expectedCredentialHash){
 const user=await db.prepare('SELECT id,username,pin_hash,mobile FROM factory_users WHERE id=? AND is_active=1').bind(userId).first();if(!user)throw new MfaError('حساب فعال پیدا نشد.',401);
 if(expectedCredentialHash&&user.pin_hash!==expectedCredentialHash)throw new MfaError('رمز حساب هم‌زمان تغییر کرده است؛ دوباره وارد شوید.',409);
 await db.prepare('INSERT OR IGNORE INTO user_mfa(user_id) VALUES(?)').bind(userId).run();const state=await readMfa(db,userId);
 const locked=await db.prepare("SELECT user_id FROM user_mfa WHERE user_id=? AND locked_until>CURRENT_TIMESTAMP").bind(userId).first();if(locked)throw new MfaError('تلاش‌های ناموفق زیاد است؛ ۱۵ دقیقه بعد دوباره تلاش کنید.',429);
 if(purpose==='enroll'){if(state.method!=='none')throw new MfaError('برای تغییر روش، ابتدا تأیید دومرحله‌ای فعلی را با کد همان روش غیرفعال کنید.',409);}else method=state.method;
 if(!['totp','sms'].includes(method))throw new MfaError('روش تأیید دومرحله‌ای معتبر نیست.');
 const token=randomBase32(32),id=await factorHash(token),secret=purpose==='enroll'&&method==='totp'?randomBase32():'';
 const secretCipher=secret?await encryptFactorSecret(key,userId,secret):'';
 const phone=purpose==='enroll'?mobile(user.mobile):state.mobile;if(method==='sms'&&!/^09\d{9}$/.test(phone))throw new MfaError('ابتدا شماره موبایل معتبر حساب را ذخیره کنید.');
 let random;do{random=crypto.getRandomValues(new Uint32Array(1))[0];}while(random>=4294000000);const code=String(random%1000000).padStart(6,'0');
 const result=await db.prepare(`INSERT INTO mfa_challenges(id,user_id,purpose,method,revision,credential_hash,secret_cipher,mobile,code_hash,expires_at)
 SELECT ?,?,?,?,?,?,?,?,?,datetime('now','+5 minutes') WHERE
 (SELECT COUNT(*) FROM mfa_challenges WHERE user_id=? AND created_at>datetime('now','-1 minute'))<5
 AND (?<>'sms' OR NOT EXISTS(SELECT 1 FROM mfa_challenges WHERE user_id=? AND method='sms' AND created_at>datetime('now','-1 minute')))
 AND EXISTS(SELECT 1 FROM factory_users WHERE id=? AND is_active=1 AND pin_hash=?)`)
 .bind(id,userId,purpose,method,state.revision,user.pin_hash,secretCipher,method==='sms'?phone:'',method==='sms'?await factorHash(token+':'+code):'',userId,method,userId,userId,user.pin_hash).run();
 if(!result.meta.changes)throw new MfaError('برای درخواست دوباره یک دقیقه صبر کنید.',429);
 let smsSent=true,timer;
 if(method==='sms')try{await Promise.race([sendSms(phone,code),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('SMS_RESPONSE_TIMEOUT')),10000);})]);}catch{smsSent=false;}finally{clearTimeout(timer);}
 return {token,method,smsSent,...(secret?{secret,uri:`otpauth://totp/${encodeURIComponent('BPA ERP:'+user.username)}?secret=${secret}&issuer=BPA%20ERP&algorithm=SHA1&digits=6&period=30`}:{}),message:method==='sms'?(smsSent?'کد تأیید به شمارهٔ ثبت‌شدهٔ این روش ارسال شد؛ پنج دقیقه اعتبار دارد.':purpose==='enroll'?'ارسال پیامک تأیید نشد. اگر کد رسید وارد کنید؛ فعال‌سازی بدون تأیید کد انجام نمی‌شود. برای درخواست دوباره یک دقیقه صبر کنید.':'ارسال پیامک تأیید نشد. اگر کد رسید وارد کنید یا از کد بازیابی استفاده کنید. برای درخواست دوباره یک دقیقه صبر کنید.'):'کد شش‌رقمی برنامهٔ Authenticator را وارد کنید.'};
}
export async function confirmFactorChallenge(db,key,token,input,purpose,{userId,keepSessionId='',request}={}){
 const id=await factorHash(String(token||'')),code=normalizeFactorCode(input);
 const challenge=await db.prepare("SELECT * FROM mfa_challenges WHERE id=? AND purpose=? AND used_at='' AND attempts<5 AND expires_at>CURRENT_TIMESTAMP").bind(id,purpose).first();
 if(!challenge||userId&&challenge.user_id!==userId)throw new MfaError('مرحلهٔ تأیید منقضی یا مصرف شده است؛ از ابتدا شروع کنید.',410);
 const state=await readMfa(db,challenge.user_id),user=await db.prepare('SELECT id,pin_hash FROM factory_users WHERE id=? AND is_active=1').bind(challenge.user_id).first();
 if(!state||state.revision!==challenge.revision||!user||user.pin_hash!==challenge.credential_hash||purpose!=='enroll'&&state.method!==challenge.method||purpose==='enroll'&&state.method!=='none')throw new MfaError('تنظیمات حساب تغییر کرده است؛ از ابتدا شروع کنید.',409);
 const locked=await db.prepare('SELECT user_id FROM user_mfa WHERE user_id=? AND locked_until>CURRENT_TIMESTAMP').bind(user.id).first();if(locked)throw new MfaError('تلاش‌های ناموفق زیاد است؛ ۱۵ دقیقه بعد دوباره تلاش کنید.',429);
 const recoveryHash=await factorHash(user.id+':'+code),hashes=JSON.parse(state.recovery_hashes),recovery=purpose!=='enroll'&&hashes.includes(recoveryHash);
 let step=-1,valid=recovery;
 if(!valid&&challenge.method==='totp'){const secret=await decryptFactorSecret(key,user.id,purpose==='enroll'?challenge.secret_cipher:state.secret_cipher);step=await matchingTotpStep(secret,code,purpose==='enroll'?-1:state.last_totp_step);valid=step>=0;}
 if(!valid&&challenge.method==='sms')valid=/^\d{6}$/.test(code)&&await factorHash(token+':'+code)===challenge.code_hash;
 if(!valid){await db.batch([db.prepare("UPDATE mfa_challenges SET attempts=attempts+1 WHERE id=? AND used_at=''").bind(id),db.prepare("UPDATE user_mfa SET failed_attempts=failed_attempts+1,locked_until=CASE WHEN failed_attempts+1>=5 THEN datetime('now','+15 minutes') ELSE locked_until END WHERE user_id=?").bind(user.id)]);throw new MfaError('کد نادرست یا قبلاً استفاده شده است. کد جدید را بررسی کنید.');}
 const recoveryCodes=purpose==='enroll'?Array.from({length:8},()=>randomBase32(12)):[];
 const newHashes=purpose==='enroll'?await Promise.all(recoveryCodes.map(value=>factorHash(user.id+':'+value))):hashes.filter(value=>value!==recoveryHash);
 const sessionId=purpose==='login'?crypto.randomUUID()+crypto.randomUUID().replaceAll('-',''):'';
 const metadata=sessionRequestMetadata(request);
 const statements=[db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM mfa_challenges WHERE id=? AND used_at='' AND attempts<5 AND expires_at>CURRENT_TIMESTAMP)
 AND EXISTS(SELECT 1 FROM factory_users WHERE id=? AND is_active=1 AND pin_hash=?)
 AND EXISTS(SELECT 1 FROM user_mfa WHERE user_id=? AND revision=? AND method=? AND locked_until<=CURRENT_TIMESTAMP AND recovery_hashes=? AND (?<0 OR last_totp_step<?)) THEN 1 ELSE json('MFA_CONFLICT') END`)
 .bind(id,user.id,challenge.credential_hash,user.id,state.revision,state.method,state.recovery_hashes,recovery||purpose==='enroll'?-1:step,step),db.prepare("UPDATE mfa_challenges SET used_at=CURRENT_TIMESTAMP,attempts=attempts+1 WHERE id=?").bind(id)];
 if(purpose==='enroll'){
  statements.push(db.prepare("UPDATE user_mfa SET method=?,secret_cipher=?,mobile=?,revision=revision+1,last_totp_step=?,recovery_hashes=?,failed_attempts=0,locked_until='',updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(challenge.method,challenge.secret_cipher,challenge.mobile,step,JSON.stringify(newHashes),user.id),db.prepare('UPDATE sms_login_settings SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=?').bind(user.id));
 }else if(purpose==='disable')statements.push(db.prepare("UPDATE user_mfa SET method='none',secret_cipher='',mobile='',revision=revision+1,last_totp_step=-1,recovery_hashes='[]',failed_attempts=0,locked_until='',updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(user.id));
 else statements.push(db.prepare("UPDATE user_mfa SET last_totp_step=CASE WHEN ?>=0 THEN ? ELSE last_totp_step END,recovery_hashes=?,failed_attempts=0,locked_until='' WHERE user_id=?").bind(step,step,JSON.stringify(newHashes),user.id),db.prepare("INSERT INTO app_sessions(id,user_id,expires_at,password_policy_version,device_label,browser_label,last_active_at) VALUES(?,?,datetime('now',?),?,?,?,CURRENT_TIMESTAMP)").bind(sessionId,user.id,browserSessionDuration,CURRENT_PASSWORD_POLICY_VERSION,metadata.device,metadata.browser));
 if(purpose!=='login')statements.push(...await credentialSessionRevocations(db,user.id,keepSessionId));
 statements.push(db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'access',?,'user',?,?,'{}',?,?,?)`).bind(crypto.randomUUID(),'mfa_'+purpose,user.id,purpose==='login'?'ورود با تأیید دومرحله‌ای':purpose==='enroll'?'تأیید دومرحله‌ای فعال شد':'تأیید دومرحله‌ای غیرفعال شد',JSON.stringify({method:challenge.method,recoveryUsed:recovery}),user.id,'صاحب حساب'));
 try{await db.batch(statements);}catch(error){if(/MFA_CONFLICT|malformed JSON|UNIQUE constraint/.test(String(error)))throw new MfaError('کد یا تنظیمات هم‌زمان استفاده یا تغییر کرده است؛ از ابتدا شروع کنید.',409);throw error;}
 return {sessionId,userId:user.id,...(recoveryCodes.length?{recoveryCodes}:{})};
}
