import {getSessionUser} from '../../../../db/auth';
import {factorSettings,verifyFactorPassword,beginMfa,confirmMfa,mfaFailure} from '../../../../db/mfa';
const noStore={'Cache-Control':'private, no-store'};
export async function GET(request:Request){try{const user=await getSessionUser(request);return user?Response.json(await factorSettings(user),{headers:noStore}):Response.json({error:'ابتدا وارد شوید.'},{status:401,headers:noStore});}catch(error){return mfaFailure(error);}}
export async function POST(request:Request){
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403});
 try{
  const user=await getSessionUser(request);if(!user)return Response.json({error:'ابتدا وارد شوید.'},{status:401});const p=await request.json() as Record<string,unknown>;
  const credentialHash=await verifyFactorPassword(user,String(p.currentPin||''));
  if(p.action==='begin-enroll'||p.action==='begin-disable'){const challenge=await beginMfa(user.id,p.action==='begin-enroll'?'enroll':'disable',String(p.method||''),credentialHash);return Response.json(challenge,{headers:noStore});}
  if(p.action!=='confirm-enroll'&&p.action!=='confirm-disable')return Response.json({error:'عملیات معتبر نیست.'},{status:400});
  const keepSessionId=request.headers.get('cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith('bpa_session='))?.slice('bpa_session='.length)||'';
  const result=await confirmMfa(String(p.token||''),String(p.code||''),p.action==='confirm-enroll'?'enroll':'disable',{userId:user.id,keepSessionId});
  return Response.json({...await factorSettings(user),recoveryCodes:result.recoveryCodes||[]},{headers:noStore});
 }catch(error){return mfaFailure(error);}
}
