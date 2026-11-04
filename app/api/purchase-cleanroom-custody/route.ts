import {getD1} from '../../../db';
import {requireSessionUser,requireRolePermission,hasRolePermission} from '../../../db/auth';
import {beginOperation,operationErrorResponse} from '../../lib/operation-guard.mjs';
import {purchaseCleanroomRows,purchaseCleanroomScope,purchaseCleanroomDispatch,purchaseCleanroomReceive} from '../../lib/purchase-cleanroom-flow.mjs';
const errorResponse=(error:unknown)=>operationErrorResponse(error)||(error instanceof Error&&error.message==='AUTH_REQUIRED'?Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401}):error instanceof Error&&error.message==='ROLE_PERMISSION_DENIED'?Response.json({error:'مجوز این عملیات فعال نیست.'},{status:403}):Response.json({error:'ثبت تحویل خرید کلین‌روم انجام نشد.'},{status:500}));
export async function GET(request:Request){try{const user=await requireSessionUser(request);await requireRolePermission(user,'transfer','view');const d1=getD1(),rows=await purchaseCleanroomRows(d1);const allowed=[];for(const row of rows)if(await purchaseCleanroomScope(d1,user,row,user.id==='usr-vahedi'))allowed.push(row);return Response.json({rows:allowed,canDispatch:user.id==='usr-ghavamzadeh'&&await hasRolePermission(user,'transfer','record'),canReceive:user.id==='usr-vahedi'&&await hasRolePermission(user,'transfer','approve')});}catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return errorResponse(error);}}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request),payload=await request.json() as Record<string,unknown>,action=payload.action;
 if(!['dispatch','receive'].includes(String(action)))return Response.json({error:'عملیات تحویل شناخته نشد.'},{status:400});
 await requireRolePermission(user,'transfer',action==='receive'?'approve':'record');
 const d1=getD1(),rows=await purchaseCleanroomRows(d1),row=rows.find(r=>action==='dispatch'?r.id===payload.receiptLineId:r.handoffs.some(h=>h.transfer_id===payload.transferId));
 if(!row)return Response.json({error:'رسید یا تحویل پیوندخورده پیدا نشد.'},{status:404});
 if(!await purchaseCleanroomScope(d1,user,row,action==='receive'))return Response.json({error:'این عملیات فقط برای مسئول فعلی دریافت یا شمارش مجاز است.'},{status:403});
 const operation=await beginOperation(d1,request,user.id,`purchase-cleanroom:${action}`,payload);
 const respond=async(documentId:string)=>{const current=(await purchaseCleanroomRows(d1)).find(r=>r.id===row.id);const handoff=action==='dispatch'?current?.handoffs.find(h=>h.transfer_id===documentId):undefined;const count=action==='receive'?current?.handoffs.flatMap(h=>h.counts).find(c=>c.id===documentId):undefined;return Response.json({documentId,row:current,...(handoff?{handoff:{...handoff,transferId:handoff.transfer_id}}:{}),...(count?{count}:{}),smsStatus:'not_requested'});};
 return await operation.run(async()=>{const documentId=action==='dispatch'?await purchaseCleanroomDispatch(d1,user,row,payload,operation):await purchaseCleanroomReceive(d1,user,row,row.handoffs.find(h=>h.transfer_id===payload.transferId),payload,operation);return respond(documentId);},async result=>respond(result.id));
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return errorResponse(error);}}
