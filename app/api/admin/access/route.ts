import {requireSessionUser} from '../../../../db/auth';
import {readDetailedAccess,saveDetailedAccess} from '../../../../db/detailed-access';
function failure(error:unknown) {
 const message=error instanceof Error?error.message:'ذخیره یا دریافت دسترسی انجام نشد.';
 const conflict=message.includes('ACCESS_CHANGED');
 return Response.json({error:conflict?'دسترسی هم‌زمان تغییر کرده است. ابتدا تازه‌سازی کنید و تغییرات را دوباره اعمال کنید.':message},
  {status:message==='AUTH_REQUIRED'?401:message==='FORBIDDEN'?403:conflict?409:400});
}
export async function GET(request:Request) {
 try {const manager=await requireSessionUser(request),url=new URL(request.url);return Response.json(await readDetailedAccess(manager,url.searchParams.get('kind')||'',url.searchParams.get('id')||''));}catch(error){return failure(error);}
}
export async function POST(request:Request) {
 try {const manager=await requireSessionUser(request);return Response.json(await saveDetailedAccess(manager,await request.json()));}catch(error){return failure(error);}
}
