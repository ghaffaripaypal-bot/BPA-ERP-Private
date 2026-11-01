import {createSmsLoginChallenge,finishSmsLogin,smsLoginUser} from '../../../../db/auth';
import {sendLoginCodeSms} from '../../../../db/login-sms';
export async function POST(request:Request){
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403});
 try{
  const payload=await request.json() as Record<string,unknown>;
  if(payload.action==='request'){
   const user=await smsLoginUser(String(payload.identity||''));
   if(!user)return Response.json({error:'ورود پیامکی برای این حساب فعال نیست یا اطلاعات ورود معتبر نیست.'},{status:400});
   const challenge=await createSmsLoginChallenge(user,'login');
   await sendLoginCodeSms(challenge.mobile,challenge.code);
   return Response.json({challengeId:challenge.id,message:'رمز یک‌بارمصرف به شمارهٔ تأییدشدهٔ حساب ارسال شد؛ پنج دقیقه اعتبار دارد.'});
  }
  if(payload.action!=='verify')return Response.json({error:'عملیات معتبر نیست.'},{status:400});
  const session=await finishSmsLogin(String(payload.challengeId||''),String(payload.code||'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))),request);
  const secure=new URL(request.url).protocol==='https:'?'; Secure':'';
  return Response.json({user:session.user},{headers:{'Set-Cookie':`bpa_session=${session.id}; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=10800`}});
 }catch(error){
  const reason=error instanceof Error?error.message:'';
  const message=reason==='RESET_RATE_LIMITED'?'برای درخواست کد بعدی یک دقیقه صبر کنید.':reason==='RESET_CODE_INVALID'?'کد نادرست، مصرف‌شده یا منقضی است.':reason==='SMS_NOT_CONFIGURED'?'سرویس رمز پیامکی هنوز تنظیم نشده است.':'ورود پیامکی انجام نشد؛ فعال‌بودن آن در پروفایل و دریافت کد را بررسی کنید.';
  return Response.json({error:message},{status:reason==='RESET_RATE_LIMITED'?429:400});
 }
}
