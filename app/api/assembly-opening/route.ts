import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireSessionUser,hasRolePermission,isSystemOwner} from '../../../db/auth';
import {importAssemblyOpening,countAssemblyStock} from '../../lib/assembly-opening-ledger.mjs';

const failure=(error:unknown)=>{
 const code=error instanceof Error?error.message:'';
 if(code==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد حساب شوید.'},{status:401});
 if(code==='ASSEMBLY_FORBIDDEN')return Response.json({error:'دسترسی به این عملیات موجودی مونتاژ ندارید.'},{status:403});
 if(code==='ASSEMBLY_OPERATIONAL_COUNT_REQUIRED')return Response.json({error:'موجودی به انبار عملیاتی متصل شده است؛ شمارش اصلاحی را از سند انبارگردانی ثبت کنید، نه دفتر مرجع فایل.'},{status:409});
 if(code.includes('CONFLICT'))return Response.json({error:'اطلاعات تغییر کرده یا مبنای دیگری ثبت شده است؛ فهرست را تازه کنید.'},{status:409});
 if(code.includes('INVALID'))return Response.json({error:'اطلاعات موجودی یا مرجع فایل معتبر نیست.'},{status:400});
 console.error('ASSEMBLY_OPENING_FAILED',code);
 return Response.json({error:'دریافت یا ثبت دفتر مبنای مونتاژ انجام نشد؛ دوباره تلاش کنید.'},{status:500});
};
export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request);
  if(!isSystemOwner(user)&&!await hasRolePermission(user,'module','view')&&!await hasRolePermission(user,'material-needs','view'))throw Error('ASSEMBLY_FORBIDDEN');
  const db=getRuntimeD1();
  const rows=await db.prepare('SELECT * FROM assembly_stock_balances ORDER BY family,name').all();
  const itemKey=new URL(request.url).searchParams.get('itemKey');
  const history=itemKey?(await db.prepare('SELECT * FROM assembly_stock_events WHERE item_key=? ORDER BY expected_version DESC').bind(itemKey).all()).results:[];
  const operationallyLinked=Boolean(await db.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_flow_versions'").first()&&await db.prepare('SELECT 1 FROM assembly_flow_versions LIMIT 1').first());
  return Response.json({rows:rows.results,history,canCount:isSystemOwner(user)&&!operationallyLinked,operationallyLinked});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(error);}
}
export async function POST(request:Request){
 try{
  const user=await requireSessionUser(request);if(!isSystemOwner(user))throw Error('ASSEMBLY_FORBIDDEN');
  const text=await request.text();if(text.length>2_000_000)throw Error('ASSEMBLY_OPENING_INVALID');
  let input;try{input=JSON.parse(text);}catch{throw Error('ASSEMBLY_OPENING_INVALID');}
  const db=getRuntimeD1();
  if(input.action==='import')return Response.json(await importAssemblyOpening(db,input.manifest,user));
  if(input.action==='count')return Response.json(await countAssemblyStock(db,input,user));
  throw Error('ASSEMBLY_OPENING_INVALID');
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(error);}
}
