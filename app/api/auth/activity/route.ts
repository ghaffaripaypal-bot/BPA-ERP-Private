import {getSessionUser,recordSessionActivity} from '../../../../db/auth';
import {browserSessionCookie,sessionCookieId} from '../../../../db/session-management.mjs';

const noStore={'Cache-Control':'private, no-store'};

export async function POST(request:Request){
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403,headers:noStore});
 const user=await getSessionUser(request);
 const expected=(await request.json().catch(()=>null))?.userId;
 // Older open tabs send no identity hint. A new tab detects a shared cookie
 // that has changed accounts without ever clearing that other valid session.
 if(!user||(typeof expected==='string'&&expected!==user.id)||!await recordSessionActivity(request)){
  return Response.json({active:false},{status:401,headers:noStore});
 }
 return Response.json({active:true},{headers:{...noStore,'Set-Cookie':browserSessionCookie(request,sessionCookieId(request))}});
}
