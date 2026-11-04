import {getD1} from '../../../db';
import {requireSessionUser,requireRolePermission} from '../../../db/auth';
import {parseTehranMonth} from '../../lib/tehran-monthly-cardex.mjs';
import {readTehranMonthlyCardex} from '../../lib/tehran-monthly-cardex-data.server.mjs';
import {massReferences} from '../../lib/tehran-monthly-mass.server.mjs';

export async function GET(request:Request){
 const headers={'Cache-Control':'private, no-store'};
 try{
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'reports','view');
  let scope;
  try{scope=parseTehranMonth(new URL(request.url).searchParams);}
  catch(error){return Response.json({error:error instanceof Error?error.message:'ماه گزارش معتبر نیست.'},{status:400,headers});}
  return Response.json({report:await readTehranMonthlyCardex(getD1(),scope,massReferences)},{headers});
 }catch(error){
  const message=error instanceof Error?error.message:'';
  const status=message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'||(error as {code?:string})?.code==='ACCESS_OPERATION_DENIED'?403:500;
  return Response.json({error:status===401?'ابتدا وارد سامانه شوید.':status===403?'دسترسی این عملیات گزارش فعال نیست.':'خواندن کامل منابع کاردکس تهران انجام نشد؛ اعداد ناقص جایگزین نشدند.'},{status,headers});
 }
}
