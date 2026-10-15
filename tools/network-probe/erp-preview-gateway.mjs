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
 if(!['GET','HEAD'].includes(request.method))return Response.json({error:'مسیر آزمایشی فقط‌خواندنی است؛ هیچ تغییری ثبت نشد.'},{status:423,headers});
 if(url.pathname===PREVIEW_PATH)return new Response(request.method==='HEAD'?null:artifact.html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':artifact.csp}});
 const path=url.pathname.slice(apiPrefix.length);
 if(!READ_PATHS.includes(path))return Response.json({error:'این مسیر در آزمون فقط‌خواندنی فعال نیست.'},{status:403,headers});
 // Authentication stays within the existing ERP/Cloudflare account. Nothing private goes to Netafraz.
 const cookie=(request.headers.get('cookie')||'').split(';').map(p=>p.trim()).find(p=>p.startsWith('bpa_session='));
 const init={method:'GET',headers:{Accept:'application/json',...(cookie?{Cookie:cookie}:{})},redirect:'manual',signal:AbortSignal.timeout(18000)};
 try{
  const result=await fetchUpstream(upstream+'/api'+path+url.search,init);
  if(result.status>=300&&result.status<400)return Response.json({error:'تغییر مسیر بالادست در آزمون مجاز نیست.'},{status:502,headers});
  return new Response(request.method==='HEAD'?null:result.body,{status:result.status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
 }catch{return Response.json({error:'پاسخ اطلاعات ERP در مهلت آزمون نرسید؛ تغییری ثبت نشده است.'},{status:504,headers});}
}
