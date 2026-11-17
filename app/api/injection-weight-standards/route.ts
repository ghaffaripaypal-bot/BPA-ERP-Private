import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireSessionUser,requireRolePermission} from '../../../db/auth';
import {previewWeightStandards,applyWeightStandards,readWeightEntryOptions} from '../../lib/injection-weight-standards.mjs';
import {weightManifestFromFile} from '../../lib/injection-weight-file.mjs';
import {manualWeightManifest} from '../../lib/injection-weight-manual.mjs';

function requestSessionId(request:Request){return (request.headers.get('cookie')||'').split(';').map(part=>part.trim()).find(part=>part.startsWith('bpa_session='))?.slice('bpa_session='.length)||'';}
export async function GET(request:Request){
 try{const user=await requireSessionUser(request);await requireRolePermission(user,'master-definitions','edit');const sessionId=requestSessionId(request);if(!sessionId)throw Error('AUTH_REQUIRED');return Response.json(await readWeightEntryOptions(getRuntimeD1(),{...user,sessionId}),{headers:{'Cache-Control':'private, no-store'}});}
 catch(error){const code=error instanceof Error?error.message:'';if(code==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد حساب شوید.'},{status:401});if(code==='ROLE_PERMISSION_DENIED'||code==='INJECTION_WEIGHT_FORBIDDEN'||(error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'دسترسی به این عملیات وجود ندارد.'},{status:403});return Response.json({error:'دریافت اطلاعات مرجع وزن انجام نشد.'},{status:500});}
}

async function readBoundedBody(request:Request){
 const limit=1_400_000,declared=request.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw Error('INJECTION_WEIGHT_INVALID');
 if(!request.body)throw Error('INJECTION_WEIGHT_INVALID');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,text='';
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('INJECTION_WEIGHT_INVALID');}text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}catch{throw Error('INJECTION_WEIGHT_INVALID');}
}

// This owner-only endpoint changes a planning reference, never production or stock.
export async function POST(request:Request){
 try{
  if(request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site')return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403});
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return Response.json({error:'نوع درخواست معتبر نیست.'},{status:415});
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'master-definitions','edit');
  const sessionId=requestSessionId(request);
  if(!sessionId)throw Error('AUTH_REQUIRED');
  const text=await readBoundedBody(request);
  let input;try{input=JSON.parse(text);}catch{throw Error('INJECTION_WEIGHT_INVALID');}
  const manifest=input?.mode==='manual'?await manualWeightManifest(input):await weightManifestFromFile(input);
  const db=getRuntimeD1();
  if(input?.action==='preview')return Response.json({...await previewWeightStandards(db,manifest,{...user,sessionId}),...(input?.mode==='manual'?{sourceKind:'manual'}:{sourceSha256:manifest.sourceSha256})},{headers:{'Cache-Control':'private, no-store'}});
  if(input?.action==='apply')return Response.json(await applyWeightStandards(db,manifest,{...user,sessionId}),{headers:{'Cache-Control':'private, no-store'}});
  throw Error('INJECTION_WEIGHT_INVALID');
 }catch(error){
  const code=error instanceof Error?error.message:'';
  if(code==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد حساب شوید.'},{status:401});
  if(code==='ROLE_PERMISSION_DENIED'||code==='INJECTION_WEIGHT_FORBIDDEN'||(error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'دسترسی به این عملیات وجود ندارد.'},{status:403});
  if(code==='INJECTION_WEIGHT_CONFLICT')return Response.json({error:'اطلاعات یا مجوز تغییر کرده است؛ پیش‌نمایش را دوباره بررسی کنید.'},{status:409});
  if(code==='INJECTION_WEIGHT_ACK_REQUIRED')return Response.json({error:'توضیحات ردیف‌ها را بررسی و تأیید کنید.'},{status:409});
  if(code==='INJECTION_WEIGHT_INVALID')return Response.json({error:'اطلاعات وزن، ماده یا قالب معتبر و یکتا نیست.'},{status:400});
  return Response.json({error:'بررسی یا ثبت مرجع وزن انجام نشد.'},{status:500});
 }
}
