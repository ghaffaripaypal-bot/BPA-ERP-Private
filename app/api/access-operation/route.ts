import {requireSessionUser,hasRolePermission} from '../../../db/auth';
import {supportedOperation} from '../../lib/access-operations.mjs';
export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request),query=new URL(request.url).searchParams,scope=query.get('scope')||'',action=query.get('action')||'';
  if(!supportedOperation(scope,action)||!await hasRolePermission(user,scope,action as 'delete'|'export'|'print'))return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
  return Response.json({allowed:true},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return Response.json({error:'ورود معتبر لازم است.'},{status:error instanceof Error&&error.message==='AUTH_REQUIRED'?401:403});}
}
