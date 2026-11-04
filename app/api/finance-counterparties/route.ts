import { getD1 } from "../../../db";
import { hasRolePermission, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { ensureAuditSchema } from "../../../db/audit";
import {CounterpartyError,listCounterparties,saveCounterparty,mergeCounterparties,counterpartyHistory,linkCounterparty} from "../../lib/finance-counterparties";
function failure(e:unknown){const m=e instanceof Error?e.message:'';return Response.json({error:m==='AUTH_REQUIRED'?'ابتدا وارد سامانه شوید.':m==='ROLE_PERMISSION_DENIED'?'مجوز این عملیات مالی را ندارید.':e instanceof CounterpartyError?m:'عملیات طرف حساب انجام نشد؛ دوباره تلاش کنید.',...(e instanceof CounterpartyError&&e.similar.length?{similar:e.similar}:{})},{status:m==='AUTH_REQUIRED'?401:m==='ROLE_PERMISSION_DENIED'?403:e instanceof CounterpartyError?e.status:500});}
export async function GET(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'finance','view');
 const d1=getD1(),q=new URL(request.url).searchParams;
 const permissions={canRecord:await hasRolePermission(user,'finance','record'),canManage:await hasRolePermission(user,'finance','edit'),canMerge:await hasRolePermission(user,'finance','edit')&&await hasRolePermission(user,'finance','approve')};
 if(q.get('mode')==='history'||q.get('mode')==='unmatched')return Response.json({...await counterpartyHistory(d1,q),permissions});
 return Response.json({counterparties:await listCounterparties(d1,q),permissions});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'finance','view');
 const p=await request.json() as Record<string,unknown>,action=String(p.action??'');
 if(!['create','update','merge','link'].includes(action))throw new CounterpartyError('عملیات طرف حساب معتبر نیست.');
 await requireRolePermission(user,'finance',action==='create'?'record':'edit');
 if(action==='merge')await requireRolePermission(user,'finance','approve');
 await ensureAuditSchema();const d1=getD1();
 if(action==='merge')return Response.json(await mergeCounterparties(d1,user,p));
 if(action==='link')return Response.json(await linkCounterparty(d1,user,p));
 return Response.json({counterparty:await saveCounterparty(d1,user,p)});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
