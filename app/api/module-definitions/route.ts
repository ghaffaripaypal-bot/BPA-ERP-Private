import {getRuntimeD1} from '../../../db/runtime-schema';
import {hasRolePermission,requireSessionUser} from '../../../db/auth';
import {AssemblyModuleError,readModuleDefinitions,saveModuleDefinitions,readModuleComponentCatalog} from '../../lib/assembly-module-store.mjs';
const failure=(error:unknown)=>{
 if(error instanceof AssemblyModuleError)return Response.json({error:error.message,code:error.code,...error.details},{status:error.status});
 const message=error instanceof Error?error.message:'';
 if(message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401});
 if(message==='ROLE_PERMISSION_DENIED'||(error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'مجوز این عملیات را ندارید.'},{status:403});
 return Response.json({error:'دریافت یا ذخیره تعریف ماژول انجام نشد.'},{status:500});
};
export async function GET(request:Request){try{
 const user=await requireSessionUser(request);
 const [canManage,canCreate]=await Promise.all([hasRolePermission(user,'master-definitions','edit'),hasRolePermission(user,'master-definitions','record')]);
 const db=getRuntimeD1();return Response.json({...await readModuleDefinitions(db),catalog:await readModuleComponentCatalog(db),permissions:{canManage,canCreate}});
}catch(error){return failure(error);}}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request),payload=await request.json();
 const [canManage,canCreate]=await Promise.all([hasRolePermission(user,'master-definitions','edit'),hasRolePermission(user,'master-definitions','record')]);
 const db=getRuntimeD1();return Response.json({...await saveModuleDefinitions(db,user,payload,{canManage,canCreate}),catalog:await readModuleComponentCatalog(db),permissions:{canManage,canCreate}});
}catch(error){return failure(error);}}
