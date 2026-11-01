// Read-only preflight. No SMS payload, signature, phone, secret or provider call.
export async function inspectSmsRelay(settings, origin, fetcher=fetch) {
  const configured=Boolean(settings.SMS_RELAY_URL&&settings.SMS_RELAY_SECRET);
  if(!configured){
    const direct=Boolean(settings.IP_PANEL_API_TOKEN&&settings.IP_PANEL_SENDER);
    return direct?{configured:true,ready:false,mode:'direct',host:'edge.ippanel.com',message:'ارسال مستقیم از سرور به IPPanel تنظیم شده است؛ رلهٔ مرورگر لازم نیست. این بررسی پیامکی ارسال نکرده و تحویل را تأیید نمی‌کند.'}:{configured:false,ready:false,host:'',message:'سرویس پیامک کامل تنظیم نشده است.'};
  }
  let url;
  try{url=new URL(settings.SMS_RELAY_URL);}catch{return {configured:true,ready:false,host:'',message:'نشانی تنظیم‌شدهٔ رله معتبر نیست.'};}
  if(url.protocol!=='https:')return {configured:true,ready:false,host:url.hostname,message:'رله باید نشانی HTTPS معتبر داشته باشد.'};
  if(!['https://erp.evotecmed.com','https://kavkanabadi.site'].includes(origin))return {configured:true,ready:false,host:url.hostname,message:'این بررسی را از دامنهٔ اصلی ERP باز کنید.'};
  try{
    const response=await fetcher(url.toString(),{method:'OPTIONS',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,x-bpa-timestamp,x-bpa-signature'}});
    const allowed=response.headers.get('Access-Control-Allow-Origin');
    const methods=(response.headers.get('Access-Control-Allow-Methods')||'').split(',').map(s=>s.trim().toUpperCase());
    const headers=(response.headers.get('Access-Control-Allow-Headers')||'').split(',').map(s=>s.trim().toLowerCase());
    const ready=response.ok&&allowed===origin&&methods.includes('POST')&&['content-type','x-bpa-timestamp','x-bpa-signature'].every(h=>headers.includes(h));
    return {configured:true,ready,host:url.hostname,status:response.status,originAllowed:allowed===origin,
      message:ready?'اتصال مرورگر به رله مجاز است؛ این بررسی پیامکی ارسال نکرد و دریافت پیامک را تأیید نمی‌کند.':`پاسخ رله برای این دامنه آماده نیست (HTTP ${response.status})؛ تنظیم دامنه یا هدرهای مجاز رله باید اصلاح شود.`};
  }catch{return {configured:true,ready:false,host:url.hostname,message:'اتصال امن به رله در مهلت بررسی برقرار نشد؛ هیچ پیامکی ارسال نشد.'};}
}

export async function completeSmsTest(data, deliver) {
  if(data.sent)return true;
  if(data.relayRequest&&await deliver(data.relayRequest))return true;
  throw new Error(data.reason||'سرویس پیامک ارسال را تأیید نکرد.');
}
