import {getSessionUser,recordSessionActivity} from '../../../../db/auth';
export async function POST(request:Request){
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403});
 const active=!!await getSessionUser(request)&&await recordSessionActivity(request);
 const secure=new URL(request.url).protocol==='https:'?'; Secure':'';
 // Reissue the same HttpOnly session cookie; polling GET requests never renew it.
 const value=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('bpa_session='))?.slice(12)||'';
 return Response.json({active},{status:active?200:401,headers:active?{'Set-Cookie':`bpa_session=${value}; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=10800`}:{}});
}
