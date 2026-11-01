export const PREVIEW_PATH='/connection-probe/erp';
export const READ_PATHS=Object.freeze([
 '/auth/me','/notifications','/production-plans','/warehouses','/catalog','/purchase-requests',
 '/qc-inspections','/master-definitions','/production-orders','/workflow-records','/module-records',
 '/cleanroom-material-requests','/profile','/admin/roles','/admin/users','/workbench','/daily-reports',
]);
const upstream='https://bpa-erp.ghaffaripaypal.workers.dev';
const headers={'Cache-Control':'private, no-store, no-transform','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'};
export async function handlePreview(request, artifact, fetchUpstream=fetch, now=Date.now()){
 const url=new URL(request.url), apiPrefix=PREVIEW_PATH+'-api';
 if(url.pathname!==PREVIEW_PATH && !url.pathname.startsWith(apiPrefix+'/'))return null;
 if(now>=Date.parse('2026-10-18T00:00:00Z'))return new Response('آزمون منقضی شده است.',{status:410,headers});
 const path=url.pathname.slice(apiPrefix.length);
 const isLogin=url.pathname===apiPrefix+'/auth/login' && request.method==='POST';
 if(!['GET','HEAD'].includes(request.method) && !isLogin)return Response.json({error:'مسیر آزمایشی فقط‌خواندنی است؛ هیچ تغییری ثبت نشد.'},{status:423,headers});
 if(url.pathname===PREVIEW_PATH)return new Response(request.method==='HEAD'?null:artifact.html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':artifact.csp}});
 if(!READ_PATHS.includes(path) && !isLogin)return Response.json({error:'این مسیر در آزمون فقط‌خواندنی فعال نیست.'},{status:403,headers});
 let loginBody;
 if(isLogin){
  if(request.headers.get('origin')!=='https://erp.evotecmed.com' || url.origin!=='https://erp.evotecmed.com')return Response.json({error:'مبدأ درخواست ورود معتبر نیست.'},{status:403,headers});
  if(url.search)return Response.json({error:'نشانی ورود معتبر نیست.'},{status:400,headers});
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return Response.json({error:'قالب درخواست ورود معتبر نیست.'},{status:415,headers});
  if(Number(request.headers.get('content-length')||0)>4096)return new Response(null,{status:413,headers});
  const reader=request.body?.getReader();let bytes=0,parts=[];
  try{
   if(!reader)throw Error('empty');
   for(;;){const chunk=await reader.read();if(chunk.done)break;bytes+=chunk.value.length;if(bytes>4096){await reader.cancel();return new Response(null,{status:413,headers});}parts.push(chunk.value);}
   const raw=new Uint8Array(bytes);let offset=0;for(const part of parts){raw.set(part,offset);offset+=part.length;}
   const data=JSON.parse(new TextDecoder().decode(raw));
   if(typeof data?.identity!=='string'||!data.identity.trim()||data.identity.length>254||typeof data.pin!=='string'||!data.pin||data.pin.length>128)throw Error('invalid');
   loginBody=JSON.stringify({identity:data.identity,pin:data.pin});
  }catch{return Response.json({error:'نام کاربری و رمز ورود را بررسی کنید.'},{status:400,headers});}
 }
 // Authentication stays within the existing ERP/Cloudflare account. Nothing private goes to Netafraz.
 const cookie=(request.headers.get('cookie')||'').split(';').map(p=>p.trim()).find(p=>p.startsWith('bpa_session='));
 const init={method:isLogin?'POST':'GET',headers:{Accept:'application/json',...(isLogin?{'Content-Type':'application/json'}:cookie?{Cookie:cookie}:{})},...(isLogin?{body:loginBody}:{}),redirect:'manual',signal:AbortSignal.timeout(18000)};
 try{
  const result=await fetchUpstream(upstream+'/api'+path+url.search,init);
  if(result.status>=300&&result.status<400)return Response.json({error:'تغییر مسیر بالادست در آزمون مجاز نیست.'},{status:502,headers});
  const responseHeaders=new Headers({...headers,'Content-Type':'application/json; charset=utf-8'});
  if(isLogin && result.ok){
   const sessionCookie=result.headers.get('set-cookie');
   if(!sessionCookie || !/^bpa_session=[a-zA-Z0-9-]+;/.test(sessionCookie)||!/;\s*HttpOnly(?:;|$)/i.test(sessionCookie)||!/;\s*Secure(?:;|$)/i.test(sessionCookie)||/;\s*Domain=/i.test(sessionCookie))return Response.json({error:'نشست معتبر دریافت نشد؛ ورود انجام نشد.'},{status:502,headers});
   responseHeaders.set('Set-Cookie',sessionCookie);
  }
  return new Response(request.method==='HEAD'?null:result.body,{status:result.status,headers:responseHeaders});
 }catch{return Response.json({error:isLogin?'پاسخ ورود در مهلت آزمون نرسید؛ خودکار دوباره تلاش نمی‌شود.':'پاسخ اطلاعات ERP در مهلت آزمون نرسید؛ تغییری ثبت نشده است.'},{status:504,headers});}
}
