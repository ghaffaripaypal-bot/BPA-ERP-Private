import {env} from 'cloudflare:workers';
import {getRuntimeD1} from './runtime-schema';
import {checkCurrentPassword,type AuthUser} from './auth';
import {MfaError,beginFactorChallenge,confirmFactorChallenge,publicMfaSettings} from '../app/lib/mfa-service.mjs';
import {sendLoginCodeSms} from './login-sms';
export const mfaKey=()=>String((env as unknown as {BPA_MFA_KEY?:string}).BPA_MFA_KEY||'');
export const factorSettings=(user:AuthUser)=>publicMfaSettings(getRuntimeD1(),user.id,mfaKey());
export const beginMfa=(userId:string,purpose:string,method='',expectedCredentialHash?:string)=>beginFactorChallenge(getRuntimeD1(),userId,purpose,method,mfaKey(),sendLoginCodeSms,expectedCredentialHash);
export const confirmMfa=(token:string,code:string,purpose:string,options?:{userId?:string;keepSessionId?:string;request?:Request})=>confirmFactorChallenge(getRuntimeD1(),mfaKey(),token,code,purpose,options);
export async function verifyFactorPassword(user:AuthUser,pin:string){
 const db=getRuntimeD1();const locked=await db.prepare('SELECT id FROM factory_users WHERE id=? AND locked_until>CURRENT_TIMESTAMP').bind(user.id).first();if(locked)throw new MfaError('حساب موقتاً قفل شده است؛ ۱۵ دقیقه بعد تلاش کنید.',429);
 try{return await checkCurrentPassword(user,pin);}catch(error){if(error instanceof Error&&error.message==='PIN_CURRENT_INVALID'){await db.prepare("UPDATE factory_users SET failed_login_count=failed_login_count+1,locked_until=CASE WHEN failed_login_count+1>=5 THEN datetime('now','+15 minutes') ELSE locked_until END WHERE id=?").bind(user.id).run();throw new MfaError('رمز عبور فعلی صحیح نیست.');}throw error;}
}
export function mfaFailure(error:unknown){const status=error instanceof MfaError?error.status:503;return Response.json({error:error instanceof MfaError?error.message:'تأیید دومرحله‌ای انجام نشد؛ دوباره تلاش کنید.'},{status,headers:{'Cache-Control':'private, no-store'}});}
export function mfaToken(request:Request){return request.headers.get('cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith('bpa_mfa='))?.slice('bpa_mfa='.length)||'';}
export function mfaCookie(request:Request,token:string){return `bpa_mfa=${token}; Path=/api/auth; HttpOnly; SameSite=Strict${new URL(request.url).protocol==='https:'?'; Secure':''}; Max-Age=${token?300:0}`;}
