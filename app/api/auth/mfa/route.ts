import {getSessionUser} from '../../../../db/auth';
import {confirmMfa,mfaCookie,mfaToken,mfaFailure} from '../../../../db/mfa';
export async function POST(request:Request){
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403});
 try{
  const payload=await request.json() as {code?:string};const result=await confirmMfa(mfaToken(request),String(payload.code||''),'login',{request});
  const user=await getSessionUser(new Request(request.url,{headers:{cookie:'bpa_session='+result.sessionId}}));if(!user)throw Error('MFA_SESSION_UNAVAILABLE');
  const headers=new Headers({'Cache-Control':'private, no-store'});headers.append('Set-Cookie',`bpa_session=${result.sessionId}; Path=/; HttpOnly; SameSite=Strict${new URL(request.url).protocol==='https:'?'; Secure':''}; Max-Age=10800`);headers.append('Set-Cookie',mfaCookie(request,''));return Response.json({user},{headers});
 }catch(error){return mfaFailure(error);}
}
