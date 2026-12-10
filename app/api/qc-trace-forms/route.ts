import {inputNumber} from '../../lib/locale-format.mjs';
import {getRuntimeD1} from "../../../db/runtime-schema";
import {requireRolePermission,requireSessionUser} from "../../../db/auth";
import {qcTraceTemplateForProduct,validateQcTraceForm} from "../../lib/qc-trace-forms.mjs";
import {isQcInspector} from "../../lib/qa-role.mjs";
import {inboundInvoiceText} from '../../lib/inbound-invoice.mjs';
import {operationErrorResponse} from '../../lib/operation-state.mjs';
import {currentHemoclipProduct} from '../../lib/hemoclip-identities.mjs';

type Product={id:string;code:string;name:string};
const errorResponse=(error:unknown)=>{
 const operationError=operationErrorResponse(error);if(operationError)return operationError;
 const message=error instanceof Error?error.message:'';
 const status=message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'?403:message==='QC_TRACE_CONFLICT'?409:/^(فرم|محصول|ستون|مقدار|«|شناسه)/.test(message)?400:500;
 return Response.json({error:status===401?'ابتدا وارد سامانه شوید.':status===403?'دسترسی QC برای این عملیات فعال نیست.':status===409?'این فرم قبلاً ثبت شده یا در نسخه دیگری اصلاح شده است؛ فهرست را تازه‌سازی کنید.':status===400?message:'فرم ردیابی دریافت یا ذخیره نشد.'},{status});
};
export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'qc-inspections','view');
  const query=new URL(request.url).searchParams;
  const cursorAt=query.get('cursorAt')||'',cursorId=query.get('cursorId')||'';
  if(Boolean(cursorAt)!==Boolean(cursorId)||cursorAt.length>50||cursorId.length>100)
   return Response.json({error:'درخواست تاریخچه معتبر نیست.'},{status:400});
  const db=getRuntimeD1();
  const products=await db.prepare('SELECT id,code,name FROM products WHERE is_active=1 ORDER BY name').all<Product>();
  const statement=db.prepare(`SELECT f.* FROM qc_manual_trace_forms f
    WHERE f.revision=(SELECT MAX(revision) FROM qc_manual_trace_forms r WHERE r.root_id=f.root_id)
    ${cursorAt?'AND (f.created_at < ? OR (f.created_at = ? AND f.id < ?))':''}
    ORDER BY f.created_at DESC,f.id DESC LIMIT 51`);
  const forms=await (cursorAt?statement.bind(cursorAt,cursorAt,cursorId):statement).all<Record<string,unknown>>();
  const page=forms.results.slice(0,50),last=page.at(-1);
  return Response.json({products:products.results,forms:page,
   nextCursor:forms.results.length>50&&last?{createdAt:String(last.created_at),id:String(last.id)}:null,
   canRecord:isQcInspector(user)&&await (async()=>{try{await requireRolePermission(user,'qc-inspections','record');return true;}catch{return false;}})()});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return errorResponse(error);}
}
export async function POST(request:Request){
 try{
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'qc-inspections','record');
  if(!isQcInspector(user))throw Error('ROLE_PERMISSION_DENIED');
  const body=await request.json() as Record<string,unknown>;
  const requestId=String(body.requestId||'');
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))throw Error('شناسه درخواست معتبر نیست.');
  const db=getRuntimeD1();
  const product=await db.prepare('SELECT id,code,name FROM products WHERE id=? AND is_active=1').bind(String(body.productId||'')).first<Product>();
  const template=qcTraceTemplateForProduct(product);
  if(!product||!template||template.sheet!==body.sourceSheet)throw Error('محصول و فرم مرجع ردیابی مطابقت ندارند.');
  const values=validateQcTraceForm(template,body.values);
  const submittedInvoice=body.invoiceNo===undefined?undefined:inboundInvoiceText(body.invoiceNo);
  const lotNumber=values.A.value,productionDate=values.B.value,planNo=values.C.value,counter=values.D.value;
  const rootId=String(body.rootId||'');
  const expectedRevision=inputNumber(body.expectedRevision||0);
  const canonical=JSON.stringify({productId:product.id,sourceSheet:template.sheet,rootId,expectedRevision,values,invoiceNo:submittedInvoice});
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical))),byte=>byte.toString(16).padStart(2,'0')).join('');
  const replay=await db.prepare('SELECT id,root_id as rootId,revision,payload_hash as payloadHash,created_by_user_id as userId FROM qc_manual_trace_forms WHERE request_id=?').bind(requestId).first<{id:string;rootId:string;revision:number;payloadHash:string;userId:string}>();
  if(replay){if(replay.payloadHash!==hash||replay.userId!==user.id)throw Error('QC_TRACE_CONFLICT');return Response.json({id:replay.id,rootId:replay.rootId,revision:replay.revision,replayed:true});}
  let revision=1;
  let priorInvoice='';
  if(rootId){
   const previous=await db.prepare(`SELECT revision,product_id as productId,source_sheet as sourceSheet,invoice_no as invoiceNo FROM qc_manual_trace_forms
      WHERE root_id=? ORDER BY revision DESC LIMIT 1`).bind(rootId).first<{revision:number;productId:string;sourceSheet:string;invoiceNo:string}>();
   if(!previous||previous.revision!==expectedRevision||previous.productId!==product.id||previous.sourceSheet!==template.sheet)throw Error('QC_TRACE_CONFLICT');
   revision=previous.revision+1;
   priorInvoice=previous.invoiceNo;
  }else if(expectedRevision)throw Error('QC_TRACE_CONFLICT');
  const invoiceNo=submittedInvoice??priorInvoice;
  const id=`QTR-${crypto.randomUUID()}`;
  const stableRoot=!rootId&&currentHemoclipProduct(product);
  const stableRootQuery='SELECT 1 FROM qc_manual_trace_forms WHERE revision=1 AND product_id=? AND lot_number=? AND counter=?';
  try{
   await db.batch([
    ...(stableRoot?[db.prepare(`SELECT CASE WHEN NOT EXISTS(${stableRootQuery}) THEN 1 ELSE json('QC_TRACE_CONFLICT') END`)
     .bind(product.id,lotNumber,counter)]:[]),
    db.prepare(`INSERT INTO qc_manual_trace_forms(id,root_id,revision,request_id,payload_hash,source_sheet,source_sha256,
      product_id,product_code,product_name,lot_number,production_date,plan_no,counter,values_json,created_by_user_id,created_by_name,invoice_no)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,rootId||id,revision,requestId,hash,template.sheet,template.sha256,
      product.id,product.code,product.name,lotNumber,productionDate,planNo,counter,JSON.stringify(values),user.id,user.displayName,invoiceNo),
    db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
      VALUES(?,'qc',?,'qc_manual_trace',?,?,?,?,?,?)`).bind(crypto.randomUUID(),rootId?'revise':'create',id,
      `${template.formCode} · ${product.name} · ${lotNumber}`,rootId?JSON.stringify({rootId,expectedRevision,invoiceNo:priorInvoice}):'',
      JSON.stringify({sourceSheet:template.sheet,sourceSha256:template.sha256,revision,invoiceNo}),user.id,user.displayName),
   ]);
  }catch(error){
   const winner=await db.prepare('SELECT id,root_id as rootId,revision,payload_hash as payloadHash,created_by_user_id as userId FROM qc_manual_trace_forms WHERE request_id=?').bind(requestId).first<{id:string;rootId:string;revision:number;payloadHash:string;userId:string}>();
   if(winner&&winner.payloadHash===hash&&winner.userId===user.id)return Response.json({id:winner.id,rootId:winner.rootId,revision:winner.revision,replayed:true});
   if(error instanceof Error&&/UNIQUE constraint/.test(error.message)||stableRoot&&await db.prepare(stableRootQuery).bind(product.id,lotNumber,counter).first())
    throw Error('QC_TRACE_CONFLICT');
   throw error;
  }
  return Response.json({id,rootId:rootId||id,revision,replayed:false},{status:201});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return errorResponse(error);}
}
