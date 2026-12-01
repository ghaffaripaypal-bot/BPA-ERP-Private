import {requireSessionUser} from '../../../db/auth';
import {getRuntimeD1} from '../../../db/runtime-schema';
import {createGoods,goodsHistory,listGoods} from '../../lib/goods-requests.mjs';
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
  const operation=await beginOperation(db,request,actor.id,'goods:create',payload);
  const respond=async({id}:{id:string})=>Response.json({id},{status:201});
  return await operation.run(async()=>{
   const {id,statements}=await createGoods(db,actor,payload);
   await operation.commit(statements,{id});
   return respond({id});
  },respond);
 }catch(error){return errorResponse(error);}
}
