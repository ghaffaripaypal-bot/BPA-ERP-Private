import {getRuntimeD1} from "../../../db/runtime-schema";
import {requireRolePermission,requireSessionUser} from "../../../db/auth";
import sources from "../../data/qc-source-templates.json";
import {qcReportOperations,qcReportRemaining} from "../../lib/qc-product-report.mjs";
import {isQcInspector} from "../../lib/qa-role.mjs";

type Product={id:string;code:string;name:string};
type Report={id:string;request_id:string;payload_hash:string;product_id:string;product_code:string;product_name:string;work_date:string;lot_number:string;required_operations_json:string;status:string;overall_result:string;created_by_user_id:string;created_by_name:string;created_at:string;finalized_by_name:string;finalized_at:string};
type Link={reportId:string;operationName:string;revision:number;inspectionId:string;inspectionNo:string;result:string};
const bodyText=(body:Record<string,unknown>,key:string)=>String(body[key]??'').trim();
const fail=(error:unknown)=>{
 const message=error instanceof Error?error.message:'';
 const status=message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'?403:
  /QC_REPORT_(FINALIZED|INCOMPLETE|CONFLICT)/.test(message)?409:
  /^(محصول|فرم|تاریخ|شناسه|عملیات|لات)/.test(message)?400:500;
 const text=status===401?'ابتدا وارد سامانه شوید.':status===403?'دسترسی ثبت QC فعال نیست.':
  status===409?'فرم تغییر کرده، نهایی شده یا عملیات باقی‌مانده دارد؛ فهرست را تازه‌سازی کنید.':
  status===400?message:'دریافت یا ثبت فرم محصول انجام نشد.';
 return Response.json({error:text},{status});
};
async function load(db:D1Database,filter?:{productId?:string;reportId?:string;cursorAt?:string;cursorId?:string}){
 const limit=filter?.reportId?1:filter?50:100;
 const where=filter?.reportId?'WHERE id = ?':filter?.productId?`WHERE product_id = ? ${filter.cursorAt?'AND (created_at < ? OR (created_at = ? AND id < ?))':''}`:'';
 const statement=db.prepare(`SELECT * FROM qc_product_reports ${where} ORDER BY created_at DESC,id DESC LIMIT ${limit+1}`);
 const reports=await (filter?.reportId
  ?statement.bind(filter.reportId)
  :filter?.productId
  ?statement.bind(...(filter.cursorAt?[filter.productId,filter.cursorAt,filter.cursorAt,filter.cursorId]:[filter.productId]))
  :statement).all<Report>();
 const page=reports.results.slice(0,limit),ids=page.map(row=>row.id);
 const marks=ids.map(()=>'?').join(',');
 const links=ids.length?await db.prepare(`SELECT link.report_id as reportId,link.operation_name as operationName,
   link.revision,link.inspection_id as inspectionId,q.inspection_no as inspectionNo,q.result
   FROM qc_product_report_inspections link JOIN qc_inspections q ON q.id=link.inspection_id
   WHERE link.report_id IN (${marks})
   AND link.revision=(SELECT MAX(other.revision) FROM qc_product_report_inspections other
     WHERE other.report_id=link.report_id AND other.operation_name=link.operation_name)`).bind(...ids).all<Link>():{results:[] as Link[]};
 const last=page.at(-1);
 return {reports:page.map(row=>({...row,requiredOperations:JSON.parse(row.required_operations_json)})),links:links.results,
  nextCursor:reports.results.length>limit&&last?{createdAt:last.created_at,id:last.id}:null};
}
export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'qc-inspections','view');
  const query=new URL(request.url).searchParams;
  const productId=query.get('productId')||'',reportId=query.get('reportId')||'',cursorAt=query.get('cursorAt')||'',cursorId=query.get('cursorId')||'';
  if((cursorAt||cursorId)&&(!productId||!cursorAt||!cursorId)||Boolean(reportId)&&Boolean(productId||cursorAt||cursorId)
   ||productId.length>100||reportId.length>100||cursorAt.length>50||cursorId.length>100)
   return Response.json({error:'درخواست تاریخچه معتبر نیست.'},{status:400});
  return Response.json(await load(getRuntimeD1(),reportId?{reportId}:productId?{productId,cursorAt,cursorId}:undefined));
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return fail(error);}
}
export async function POST(request:Request){
 try{
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'qc-inspections','record');
  if(!isQcInspector(user))throw Error('ROLE_PERMISSION_DENIED');
  const body=await request.json() as Record<string,unknown>;
  const action=bodyText(body,'action');const db=getRuntimeD1();
  if(action==='create'){
   const requestId=bodyText(body,'requestId');
   if(!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(requestId))throw Error('شناسه درخواست معتبر نیست.');
   const productId=bodyText(body,'productId'),workDate=bodyText(body,'workDate'),lotNumber=bodyText(body,'lotNumber');
   if(!/^\d{4}\/\d{2}\/\d{2}$/.test(workDate))throw Error('تاریخ فرم را به‌صورت سال/ماه/روز وارد کنید.');
   if(lotNumber.length>100)throw Error('لات بیش از حد طولانی است.');
   const canonical=JSON.stringify({productId,workDate,lotNumber});
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical))),b=>b.toString(16).padStart(2,'0')).join('');
   const replay=await db.prepare('SELECT * FROM qc_product_reports WHERE request_id=?').bind(requestId).first<Report>();
   if(replay){if(replay.payload_hash!==hash||replay.created_by_user_id!==user.id)throw Error('QC_REPORT_CONFLICT');return Response.json({reportId:replay.id,replayed:true,...await load(db)});}
   const product=await db.prepare('SELECT id,code,name FROM products WHERE id=? AND is_active=1').bind(productId).first<Product>();
   if(!product)throw Error('محصول فعال را انتخاب کنید.');
   const templateRows=await db.prepare(`SELECT stage,product_id as productId,module_pattern as modulePattern,
     governance_status as governanceStatus,erp_ready as ready FROM qc_templates
     WHERE stage='in_process' AND product_id=? AND is_active=1`).bind(productId).all();
   const required=qcReportOperations(product,sources,templateRows.results);
   if(!required.length)throw Error('فرم کنترل حین تولید این محصول مرجع مشخص ندارد.');
   const id=`QPR-${crypto.randomUUID()}`;
   try{
    await db.batch([
     db.prepare(`INSERT INTO qc_product_reports(id,request_id,payload_hash,product_id,product_code,product_name,
       work_date,lot_number,required_operations_json,created_by_user_id,created_by_name)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(id,requestId,hash,product.id,product.code,product.name,workDate,lotNumber,JSON.stringify(required),user.id,user.displayName),
     db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
       VALUES(?,'qc','create','qc_product_report',?,?, '',?,?,?)`).bind(crypto.randomUUID(),id,`فرم QC محصول ${product.name}`,JSON.stringify({productCode:product.code,workDate,lotNumber,required}),user.id,user.displayName),
    ]);
   }catch(error){
    const winner=await db.prepare('SELECT * FROM qc_product_reports WHERE request_id=?').bind(requestId).first<Report>();
    if(winner&&winner.payload_hash===hash&&winner.created_by_user_id===user.id)return Response.json({reportId:winner.id,replayed:true,...await load(db)});
    throw error;
   }
   return Response.json({reportId:id,replayed:false,...await load(db)},{status:201});
  }
  if(action==='finalize'){
   const reportId=bodyText(body,'reportId');
   const report=await db.prepare('SELECT * FROM qc_product_reports WHERE id=?').bind(reportId).first<Report>();
   if(!report)throw Error('فرم محصول پیدا نشد.');
   if(report.status==='final')return Response.json({reportId,replayed:true,...await load(db)});
   const rows=await db.prepare(`SELECT link.operation_name as operationName,q.result
     FROM qc_product_report_inspections link JOIN qc_inspections q ON q.id=link.inspection_id
     WHERE link.report_id=? AND link.revision=(SELECT MAX(other.revision) FROM qc_product_report_inspections other
       WHERE other.report_id=link.report_id AND other.operation_name=link.operation_name)`).bind(reportId).all<{operationName:string;result:string}>();
   const required=JSON.parse(report.required_operations_json) as string[];
   const missing=qcReportRemaining(required,rows.results);
   if(missing.length)return Response.json({error:`${missing.length} عملیات هنوز ثبت نشده است.`,missing},{status:409});
   const result=await db.prepare(`UPDATE qc_product_reports SET status='final',overall_result=CASE WHEN EXISTS (
       SELECT 1 FROM qc_product_report_inspections link JOIN qc_inspections q ON q.id=link.inspection_id
       WHERE link.report_id=qc_product_reports.id AND q.result='fail'
         AND link.revision=(SELECT MAX(other.revision) FROM qc_product_report_inspections other
           WHERE other.report_id=link.report_id AND other.operation_name=link.operation_name)
     ) THEN 'fail' ELSE 'pass' END,
     finalized_by_user_id=?,finalized_by_name=?,finalized_at=CURRENT_TIMESTAMP
     WHERE id=? AND status='draft'`).bind(user.id,user.displayName,reportId).run();
   if(!result.meta.changes)throw Error('QC_REPORT_CONFLICT');
   return Response.json({reportId,replayed:false,...await load(db)});
  }
  throw Error('عملیات فرم محصول شناخته نشد.');
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return fail(error);}
}
