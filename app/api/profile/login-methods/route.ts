import {getSessionUser,checkCurrentPassword,createSmsLoginChallenge,consumeSmsLoginChallenge,smsLoginSettings} from '../../../../db/auth';
import {getD1} from '../../../../db';
import {sendLoginCodeSms} from '../../../../db/login-sms';
export async function GET(request:Request){const user=await getSessionUser(request);return user?Response.json(await smsLoginSettings(user)):Response.json({error:'ابتدا وارد شوید.'},{status:401});}
export async function POST(request:Request){
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403});
 try{
  const user=await getSessionUser(request);if(!user)return Response.json({error:'ابتدا وارد شوید.'},{status:401});
  const p=await request.json() as Record<string,unknown>;
  if(p.action!=='disable'&&(await smsLoginSettings(user)).secondFactorEnabled)return Response.json({error:'تأیید دومرحله‌ای فعال است؛ ورود مستقیم پیامکی قابل فعال‌سازی نیست.'},{status:409});
  if(p.action==='request'){
   await checkCurrentPassword(user,String(p.currentPin||''));
   const challenge=await createSmsLoginChallenge(user,'enable');await sendLoginCodeSms(challenge.mobile,challenge.code);
   return Response.json({challengeId:challenge.id,message:'کد تأیید شماره ارسال شد؛ برای فعال‌سازی وارد کنید.'});
  }
  const db=getD1();const changes:D1PreparedStatement[]=[];
  if(p.action==='enable'){
   await consumeSmsLoginChallenge(String(p.challengeId||''),String(p.code||'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))),'enable',user.id);
   changes.push(db.prepare(`INSERT INTO sms_login_settings(user_id,mobile,enabled,verified_at) VALUES(?,?,1,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET mobile=excluded.mobile,enabled=1,verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP`).bind(user.id,user.mobile.replace(/[\s-]/g,'').replace(/^0098|^\+98|^98(?=9)/,'0')));
  }else if(p.action==='disable'){
   await checkCurrentPassword(user,String(p.currentPin||''));
   changes.push(db.prepare('UPDATE sms_login_settings SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=?').bind(user.id));
  }else return Response.json({error:'عملیات معتبر نیست.'},{status:400});
  await db.batch([...changes,db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'access',?,'user',?,?,'{}',?,?,?)`).bind(crypto.randomUUID(),'sms_login_'+String(p.action),user.id,p.action==='enable'?'ورود با رمز پیامکی فعال شد':'ورود با رمز پیامکی غیرفعال شد',JSON.stringify({smsEnabled:p.action==='enable'}),user.id,user.displayName)]);
  return Response.json(await smsLoginSettings(user));
 }catch(error){const reason=error instanceof Error?error.message:'';return Response.json({error:reason==='PIN_CURRENT_INVALID'?'رمز ورود فعلی صحیح نیست.':reason==='RESET_RATE_LIMITED'?'یک دقیقه دیگر دوباره تلاش کنید.':reason==='MOBILE_INVALID'?'ابتدا شمارهٔ موبایل معتبر را در پروفایل ذخیره کنید.':reason==='SMS_NOT_CONFIGURED'?'سرویس رمز پیامکی هنوز تنظیم نشده است.':'فعال‌سازی انجام نشد؛ کد را بررسی یا دوباره درخواست کنید.'},{status:400});}
}
