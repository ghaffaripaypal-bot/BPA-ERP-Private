import {getD1} from '../../../db';
import {requireSessionUser} from '../../../db/auth';
import {canReadFlowReport,canExportFlowReport} from '../../lib/flow-report-policy.mjs';
import {isAssemblyMaintenanceOwner} from '../../lib/assembly-maintenance-policy.mjs';
import {flowFilter,buildFlowReport} from '../../lib/flow-report.mjs';
import {readFlowSnapshot} from '../../lib/flow-report-data.mjs';
import {inspectAssemblyReservations,ReservationInspectionError} from '../../lib/assembly-reservation-inspection.mjs';
export async function GET(request:Request){
 const headers={'Cache-Control':'private, no-store'};
 try{
  const user=await requireSessionUser(request);
  if(!canReadFlowReport(user))return Response.json({error:'مجوز مشاهدهٔ گزارش تطبیق کل جریان فعال نیست.'},{status:403,headers});
  const query=new URL(request.url).searchParams,details=query.get('reservationDetails');
  if((query.get('purpose')==='export'&&!canExportFlowReport(user))||(details!==null&&!isAssemblyMaintenanceOwner(user)))return Response.json({error:'مجوز این عملیات در گزارش فعال نیست.'},{status:403,headers});
  let scope;try{scope=flowFilter(query);}catch(error){return Response.json({error:error instanceof Error?error.message:'فیلتر معتبر نیست.'},{status:400,headers});}
  if(details!==null&&(details!=='assembly'||scope.from||scope.to||scope.product))return Response.json({error:'جزئیات رزرو مونتاژ فقط از تصویر کامل و بدون فیلتر خوانده می‌شود.'},{status:400,headers});
  const snapshot=await readFlowSnapshot(getD1(),scope,user);
  const reservationInspection=details==='assembly'?await inspectAssemblyReservations(snapshot,scope):undefined;
  return Response.json({report:buildFlowReport(snapshot,scope),...(reservationInspection?{reservationInspection}:{})},{headers});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});if(error instanceof ReservationInspectionError)return Response.json({error:error.message},{status:error.status,headers});const auth=error instanceof Error&&error.message==='AUTH_REQUIRED';return Response.json({error:auth?'ابتدا وارد سامانه شوید.':'خواندن کامل منابع گزارش انجام نشد؛ دوباره تلاش کنید. هیچ عدد ناقصی نمایش داده نشد.'},{status:auth?401:500,headers});}
}
