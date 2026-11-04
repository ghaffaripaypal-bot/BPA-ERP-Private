import { getD1 } from "../../../db";
import { requireSessionUser, hasRolePermission } from "../../../db/auth";
import { canManageAllLeaves, resolveLeaveAccess } from "../../lib/leave-access.mjs";
import { ensureLeaveEntitlementSchema, leaveEntitlementData, saveLeaveEntitlement, LeaveEntitlementError } from "../../lib/leave-entitlement.mjs";
const headers = {"Cache-Control":"no-store"};
function failure(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const status = message === "AUTH_REQUIRED" ? 401 : error instanceof LeaveEntitlementError ? error.status : 500;
  return Response.json({error:status===401?"ابتدا وارد سامانه شوید.":status===500?"دریافت یا ذخیره مبنای مرخصی انجام نشد.":message},{status,headers});
}
export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const view = await hasRolePermission(user,"leave","view") || await hasRolePermission(user,"leave","record") || await hasRolePermission(user,"payroll","view") || await hasRolePermission(user,"payroll","record");
    if(!view)return Response.json({error:"دسترسی مشاهده مرخصی فعال نیست."},{status:403,headers});
    const db=getD1(),access=await resolveLeaveAccess(db,user,false);
    await ensureLeaveEntitlementSchema(db);
    return Response.json(await leaveEntitlementData(db,user,access),{headers});
  }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(error);}
}
export async function POST(request: Request) {
  try {
    const user=await requireSessionUser(request);
    if(!canManageAllLeaves(user))return Response.json({error:"فقط مدیر و رستمی مجاز به تعیین مانده مرخصی هستند."},{status:403,headers});
    let payload: Record<string,unknown>;try{payload=await request.json();}catch{throw new LeaveEntitlementError("بدنه درخواست معتبر نیست.");}
    if(!payload || Array.isArray(payload) || typeof payload!=="object")throw new LeaveEntitlementError("بدنه درخواست معتبر نیست.");
    const db=getD1();await ensureLeaveEntitlementSchema(db);
    const balance=await saveLeaveEntitlement(db,user,payload);
    return Response.json({balance},{headers});
  }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(error);}
}
