import {requireSessionUser,hasRolePermission} from '../../../db/auth';
import {getRuntimeD1} from '../../../db/runtime-schema';
import {pettyCashLedgerExportScope,supportedOperation} from '../../lib/access-operations.mjs';
const denied=()=>Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});

export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request),query=new URL(request.url).searchParams,scope=query.get('scope')||'',action=query.get('action')||'';
  if(!supportedOperation(scope,action))return denied();
  if(scope===pettyCashLedgerExportScope){
   const accountId=query.get('accountId');
   if(!accountId||accountId.length>120||query.getAll('accountId').length!==1)return denied();
   const general=await hasRolePermission(user,'finance','export');
   if(!general&&!await hasRolePermission(user,scope,'export'))return denied();
   const account=await getRuntimeD1().prepare(
    "SELECT created_by_user_id AS creator FROM finance_accounts WHERE id=? AND account_type='petty_cash'"
   ).bind(accountId).first<{creator:string}>();
   if(!account||(!general&&account.creator!==user.id))return denied();
  }else if(!await hasRolePermission(user,scope,action as 'delete'|'export'|'print'))return denied();
  return Response.json({allowed:true},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return Response.json({error:'ورود معتبر لازم است.'},{status:error instanceof Error&&error.message==='AUTH_REQUIRED'?401:403});}
}
