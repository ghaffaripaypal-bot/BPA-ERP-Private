import {requireSessionUser} from '../../../db/auth';
import {getRuntimeD1} from '../../../db/runtime-schema';
import {sendGoodsApprovalSms} from '../../../db/sms';
import {dispatchGoodsApprovalSms} from '../../../db/goods-approval-sms.mjs';
import {createGoods,decideGoods,requireGoodsReviewer,goodsHistory,listGoods} from '../../lib/goods-requests.mjs';
import {beginOperation,operationErrorResponse} from '../../lib/operation-guard.mjs';

const privateHeaders={'Cache-Control':'private, no-store'};
function errorResponse(error:unknown){
 if(error instanceof Error&&error.message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401});
 return operationErrorResponse(error)??Response.json({error:'دریافت یا ثبت درخواست کالا انجام نشد.'},{status:500});
}
export async function GET(request:Request){
 try{
  const actor=await requireSessionUser(request),db=getRuntimeD1(),query=new URL(request.url).searchParams;
  if(query.has('id'))return Response.json(await goodsHistory(db,actor,query.get('id')),{headers:privateHeaders});
  const offset=Number(query.get('offset')||0);
  if(!Number.isSafeInteger(offset)||offset<0)return Response.json({error:'صفحه معتبر نیست.'},{status:400});
  return Response.json(await listGoods(db,actor,offset),{headers:privateHeaders});
 }catch(error){return errorResponse(error);}
}
export async function POST(request:Request){
 try{
  const actor=await requireSessionUser(request),db=getRuntimeD1(),payload=await request.json();
  if(!payload||typeof payload!=='object'||Array.isArray(payload))return Response.json({error:'درخواست معتبر نیست.'},{status:400});
  const action=payload.action===undefined?'create':payload.action;
  if(!['create','approve','reject'].includes(action))return Response.json({error:'عملیات درخواست کالا معتبر نیست.'},{status:400});
  if(action!=='create')requireGoodsReviewer(actor);
  const operation=await beginOperation(db,request,actor.id,'goods:'+action,payload);
  const respond=async({id}:{id:string})=>{
   if(action==='create'){
    try{await dispatchGoodsApprovalSms(db,id,sendGoodsApprovalSms);}catch{console.error('GOODS_APPROVAL_SMS_DISPATCH_PENDING');}
   }
   return Response.json({id},{status:action==='create'?201:200});
  };
  return await operation.run(async()=>{
   const {id,statements}=action==='create'?await createGoods(db,actor,payload):await decideGoods(db,actor,payload);
   await operation.commit(statements,{id});
   return respond({id});
  },respond);
 }catch(error){return errorResponse(error);}
}
