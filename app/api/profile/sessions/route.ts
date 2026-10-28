import {getSessionUser,requireRolePermission,type AuthUser} from '../../../../db/auth';
import {getRuntimeD1} from '../../../../db/runtime-schema';
import {listManagedSessions,revokeManagedSessions} from '../../../../db/session-management.mjs';
const noStore={'Cache-Control':'private, no-store'};
async function targetAccount(user:AuthUser,value:unknown){
 if(value===undefined||value==='')return user.id;
 if(typeof value!=='string'||value.length>128)throw Object.assign(Error('SESSION_TARGET_INVALID'),{status:400});
 if(value!==user.id){
  if(user.mustChangePin)throw Object.assign(Error('PIN_CHANGE_REQUIRED'),{status:403});
  await requireRolePermission(user,'admin:users','view');
  await requireRolePermission(user,'admin:users','edit');
 }
 return value;
}
function failed(error:unknown){
 const code=error instanceof Error?error.message:'';
 const declared=(error as {status?:number})?.status;
 const status=code==='ROLE_PERMISSION_DENIED'?403:declared||503;
 const messages:Record<string,string>={AUTH_REQUIRED:'ابتدا وارد سامانه شوید.',ROLE_PERMISSION_DENIED:'مجوز مدیریت نشست‌های این کاربر را ندارید.',PIN_CHANGE_REQUIRED:'ابتدا رمز شخصی امن را در پروفایل ثبت کنید.',SESSION_NOT_FOUND:'نشست فعال موردنظر پیدا نشد؛ فهرست را تازه کنید.',SESSION_CONFIRM_REQUIRED:'برای خروج این نشست‌ها، تأیید صریح لازم است.',SESSION_CONFLICT:'وضعیت نشست هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.'};
 return Response.json({error:messages[code]||'مدیریت نشست‌ها انجام نشد؛ دوباره تلاش کنید.'},{status,headers:noStore});
}
export async function GET(request:Request){
 try{
  const user=await getSessionUser(request);if(!user)return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401,headers:noStore});
  const target=await targetAccount(user,new URL(request.url).searchParams.get('targetUserId')||undefined);
  return Response.json(await listManagedSessions(getRuntimeD1(),user,request,target),{headers:noStore});
 }catch(error){return failed(error);}
}
export async function POST(request:Request){
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403,headers:noStore});
 try{
  const user=await getSessionUser(request);if(!user)return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401,headers:noStore});
  let payload:Record<string,unknown>;try{payload=await request.json();if(!payload||typeof payload!=='object'||Array.isArray(payload))throw Error();}catch{throw Object.assign(Error('SESSION_PAYLOAD_INVALID'),{status:400});}
  const target=await targetAccount(user,payload.targetUserId);
  const result=await revokeManagedSessions(getRuntimeD1(),user,request,payload,target);
  const headers=new Headers(noStore);if(result.loggedOut)headers.set('Set-Cookie',`bpa_session=; Path=/; HttpOnly; SameSite=Strict${new URL(request.url).protocol==='https:'?'; Secure':''}; Max-Age=0`);
  return Response.json(result,{headers});
 }catch(error){return failed(error);}
}
