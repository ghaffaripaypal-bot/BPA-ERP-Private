import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireSessionUser,requireRolePermission} from '../../../db/auth';
import {previewWeightStandards,applyWeightStandards} from '../../lib/injection-weight-standards.mjs';

// This owner-only endpoint changes a planning reference, never production or stock.
export async function POST(request:Request){
 try{
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'master-definitions','edit');
  const sessionId=(request.headers.get('cookie')||'').split(';').map(part=>part.trim()).find(part=>part.startsWith('bpa_session='))?.slice('bpa_session='.length)||'';
  if(!sessionId)throw Error('AUTH_REQUIRED');
  const text=await request.text();if(text.length>200_000)throw Error('INJECTION_WEIGHT_INVALID');
  let input;try{input=JSON.parse(text);}catch{throw Error('INJECTION_WEIGHT_INVALID');}
  const db=getRuntimeD1();
  if(input?.action==='preview')return Response.json(await previewWeightStandards(db,input,{...user,sessionId}),{headers:{'Cache-Control':'private, no-store'}});
  if(input?.action==='apply')return Response.json(await applyWeightStandards(db,input,{...user,sessionId}),{headers:{'Cache-Control':'private, no-store'}});
  throw Error('INJECTION_WEIGHT_INVALID');
 }catch(error){
  const code=error instanceof Error?error.message:'';
  if(code==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد حساب شوید.'},{status:401});
  if(code==='ROLE_PERMISSION_DENIED'||code==='INJECTION_WEIGHT_FORBIDDEN'||(error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'دسترسی به این عملیات وجود ندارد.'},{status:403});
  if(code==='INJECTION_WEIGHT_CONFLICT')return Response.json({error:'اطلاعات یا مجوز تغییر کرده است؛ پیش‌نمایش را دوباره بررسی کنید.'},{status:409});
  if(code==='INJECTION_WEIGHT_INVALID')return Response.json({error:'اطلاعات وزن، ماده یا قالب معتبر و یکتا نیست.'},{status:400});
  return Response.json({error:'بررسی یا ثبت مرجع وزن انجام نشد.'},{status:500});
 }
}
