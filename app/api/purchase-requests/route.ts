import {goodsPurchase,validateGoodsPurchaseEdit} from '../../lib/goods-requests.mjs';
import {MILAD_DASHBOARD_USER_ID,dashboardPurchaseStatuses,unreceivedPurchases} from '../../lib/milad-dashboard.mjs';
/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
import {hasInjectionReturnStockOrigins, ordinaryInventoryOriginSql} from '../../lib/injection-return-stock-origin-guards.mjs';
import {operationalPage,operationalLimit,pageRows} from "../../lib/operational-pagination.mjs";
import { getRuntimeD1, runtimeSchemaErrorMessage } from "../../../db/runtime-schema";
import {readPurchaseAlerts} from '../../lib/system-alerts-read.mjs';
import {reportWireRows} from '../../lib/report-time.mjs';
import {PURCHASE_TERMINAL_STATUSES} from '../../lib/purchase-list-filters.mjs';
import {purchaseCoverageReceiptLineStatements} from '../../lib/purchase-shortage-coverage.mjs';
import {purchaseReceiptCustodyReadback,purchaseReceiptPhysicalWarehouse,purchaseReceiptCustodyStatements} from '../../lib/purchase-cleanroom-custody.mjs';
import {refreshPurchaseSourceDraft,purchaseSourceWarehouses,redactPurchaseSourceHistory,purchaseSourceInstalled,purchaseSourceStatements,purchaseSourceReadback,readPurchaseSourceType} from '../../lib/purchase-shortage-source.mjs';
import {canonicalPurchaseItems,purchaseStockIdentity,purchaseReceiptCatalog} from "../../lib/purchase-catalog.mjs";
import {purchaseRequesterOptions,resolvePurchaseLineRequesters} from '../../lib/purchase-line-requesters.mjs';
import {isCodedPlateReceipt,planConsolidatedPlateReceipt} from '../../lib/purchase-plate-stock.mjs';
import {purchaseCreateQuantityIssues,purchaseCreateQuantity} from '../../lib/purchase-form.mjs';
import {minimumPurchaseStatements} from '../../lib/purchase-minimum.mjs';
import {purchaseDelayReadback} from '../../lib/purchase-delay.mjs';
import {purchaseReceiptReadback,purchaseReceiptInput,pendingPurchaseReceiptDiscrepancies,purchaseReceiptSnapshotGuard,exactQuantitySum,exactQuantityDifference,compareExactQuantity,PURCHASE_RECEIPT_OPTIONAL_LOT_WAREHOUSE_CODE,purchaseReceiptLotExemptionAuditId,purchaseReceiptLotExemptionEvidence} from '../../lib/purchase-receipts.mjs';
import {purchaseReceiptNotificationStatements} from '../../lib/purchase-receipt-notifications.mjs';
import {purchaseReceiptDiscrepancyNoteStatements,readPurchaseReceiptDiscrepancies,receiptDiscrepancyNoteAction,receiptDiscrepancyNoteLimit} from '../../lib/purchase-receipt-discrepancy-notes.mjs';
import {purchaseActualItems} from '../../lib/purchase-actual-quantities.mjs';
import {stockResultGuard} from '../../lib/stock-transaction-guard.mjs';
import {injectionOutputGenericStockGuard,InjectionOutputError} from '../../lib/injection-output-stock.mjs';
import {purchaseSmsBrowserPendingComment,purchaseSmsCode,purchaseSmsHandoffComments,workflowSmsOutcome} from "../../lib/purchase-sms-result.mjs";
import {purchaseApprovalAudienceAllows,purchaseApprovalManagerRole,purchaseApprovalOwnerId} from '../../lib/purchase-approval-audience.mjs';
import {purchaseBuyerNoteStatuses,purchaseBuyerNoteKey,purchaseCanAddBuyerNote,readPurchaseBuyerNotes} from '../../lib/purchase-buyer-notes.mjs';
import {reportPageCursor} from '../../lib/management-report-filters.mjs';
import {inspectSmsRelay} from "../../lib/sms-diagnostics.mjs";
import {env} from "cloudflare:workers";
import {beginOperation,operationErrorResponse} from "../../lib/operation-guard.mjs";
import {purchaseReadScope} from '../../../db/purchase-access';
import { canCreatePurchaseRequest, isProductionManager, hasRolePermission, permissionsForUser, requireRolePermission, requireSessionUser, type AuthUser } from "../../../db/auth";
import {purchaseActionStage,purchaseCanEditRequestAsync,purchaseCanSendBuyerNote,purchaseStageAssigned,purchaseStageAllowsAsync,purchaseStageScopes} from '../../lib/purchase-stage-access.mjs';
import { storePrivateAttachment } from "../../../db/files";
import { sendWorkflowSms, workflowSmsDateTime } from "../../../db/sms";

const selectFields = `SELECT id, request_no as requestNo, status, subject, warehouse_id as warehouseId,
  supplier_name as supplierName, priority, items, notes, approval_comment as approvalComment, attachment_url as attachmentUrl,
  attachment_name as attachmentName, attachment_type as attachmentType, attachment_data as attachmentData,
  requested_by_user_id as requestedByUserId, requested_by_name as requestedByName,
  approved_by_user_id as approvedByUserId, approved_by_name as approvedByName, approved_at as approvedAt,
  buyer_user_id as buyerUserId, buyer_name as buyerName, purchased_at as purchasedAt,
  received_at as receivedAt, receipt_tracking_version as receiptTrackingVersion, created_at as createdAt FROM purchase_requests`;

const listSelectFields = `SELECT id, request_no as requestNo, status, subject, warehouse_id as warehouseId,
  supplier_name as supplierName, priority, items, notes, approval_comment as approvalComment, attachment_url as attachmentUrl,
  attachment_name as attachmentName, attachment_type as attachmentType,
  requested_by_user_id as requestedByUserId, requested_by_name as requestedByName,
  approved_by_user_id as approvedByUserId, approved_by_name as approvedByName, approved_at as approvedAt,
  buyer_user_id as buyerUserId, buyer_name as buyerName, purchased_at as purchasedAt,
  received_at as receivedAt, receipt_tracking_version as receiptTrackingVersion, created_at as createdAt FROM purchase_requests`;

function redactPurchaseListAttachments(row: Record<string, any>) {
  const copy={...row};
  delete copy.attachmentData;
  if(typeof copy.attachmentUrl==='string' && copy.attachmentUrl.startsWith('data:')) copy.attachmentUrl='';
  try{
    const items=typeof copy.items==='string'?JSON.parse(copy.items):copy.items;
    if(Array.isArray(items)){
      copy.items=JSON.stringify(items.map(item=>{
        if(!item||typeof item!=='object')return item;
        const next={...item};
        if(typeof next.attachmentData==='string' && next.attachmentData.startsWith('data:')) next.attachmentData='';
        return next;
      }));
    }
  }catch{ /* keep original items if the stored JSON is not a list */ }
  return copy;
}

function purchaseSmsParameters(requestNo: string, actorName: string, subject = "") {
  const stamp = workflowSmsDateTime();
  const [date = stamp, time = ""] = stamp.split("،").map((part) => part.trim());
  // The approved purchase patterns in IPPanel were created with request,
  // requester, date and time. The aliases keep either manager/buyer wording
  // usable without changing the pattern again.
  return {
    request: requestNo,
    requester: actorName,
    user: actorName,
    manager: actorName,
    approver: actorName,
    date,
    time,
    datetime: stamp,
    subject: subject || "درخواست خرید BPA",
  };
}



async function addHistory(d1: D1Database, requestId: string, requestNo: string, action: string, comment: string, before: unknown, after: unknown, user: { id: string; displayName: string }) {
  await d1.prepare(`INSERT INTO purchase_request_history (id, purchase_request_id, request_no, action, comment, before_data, after_data, created_by_user_id, created_by_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(`PRH-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`, requestId, requestNo, action, comment, JSON.stringify(before ?? {}), JSON.stringify(after ?? {}), user.id, user.displayName).run();
}

const text = (payload: Record<string, unknown>, key: string) => String(payload[key] ?? "").trim();
const canRunPurchaseStage=(user:AuthUser,stage:keyof typeof purchaseStageScopes)=>purchaseStageAllowsAsync(user,stage,(scope:string,action:'view'|'record'|'approve')=>hasRolePermission(user,scope,action));
const canEditPurchaseRequest=(user:AuthUser)=>purchaseCanEditRequestAsync(user,(scope:string,action:'view'|'record'|'approve'|'edit')=>hasRolePermission(user,scope,action));
const hasBuyerOrReceiver=(user:AuthUser)=>purchaseStageAssigned(user,'buy')||purchaseStageAssigned(user,'receive');

async function purchaseApprovalRecipients(d1: D1Database) {
  const {results}=await d1.prepare(`SELECT id, username, display_name AS displayName, role_title AS roleTitle,
    email, mobile, avatar_key AS avatarKey, 0 AS mustChangePin FROM factory_users
    WHERE is_active=1 AND (id=? OR role_title=?)`).bind(purchaseApprovalOwnerId,purchaseApprovalManagerRole).all<AuthUser>();
  const resolved=await Promise.all(results.map(async candidate=>{
    const user={...candidate,permissions:await permissionsForUser(candidate),accessResolved:true};
    return await purchaseApprovalAudienceAllows(user,(scope:string,action:'view'|'record'|'approve')=>hasRolePermission(user,scope,action))
      ? {id:user.id,mobile:user.mobile} : null;
  }));
  return resolved.filter(recipient=>recipient!==null);
}

async function purchaseBuyers(d1:D1Database,assignedBuyer:string) {
  const {results}=await d1.prepare(`SELECT id,username,display_name AS displayName,role_title AS roleTitle,
    email,mobile,avatar_key AS avatarKey,0 AS mustChangePin FROM factory_users
    WHERE is_active=1 AND (?='' OR id=?) ORDER BY id`).bind(assignedBuyer,assignedBuyer).all<AuthUser>();
  const resolved=await Promise.all(results.map(async candidate=>{
    const user={...candidate,permissions:await permissionsForUser(candidate),accessResolved:true};
    return await canRunPurchaseStage(user,'buy')?{id:user.id,mobile:user.mobile,displayName:user.displayName}:null;
  }));
  return resolved.filter(recipient=>recipient!==null);
}

type PurchaseItem = { freeTextVersion?:number; minimumSource?:{warehouseId:string;basis:string}; sourceType?:string; orderQuantities?:{orderId:string;quantity:number}[]; workOrderIds?:string[]; expectedShortage?:number; readRevision?:number; orderReferences?:{id:string;orderCode:string}[]; requesterUserId?: string; requesterName?: string; catalogItemId?: string; itemCode?: string; lineId?: string; snapshotVersion?: number; itemName: string; quantity: number; unit: string; description: string; warehouseId: string; supplierName: string; attachmentUrl: string; attachmentName: string; attachmentType: string; attachmentData: string };

function readItems(value: string,forCreate=false): PurchaseItem[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((row) => {
      const item = row as Record<string, unknown>;
      return {
        ...(String(item.catalogItemId??'').trim()?{catalogItemId:String(item.catalogItemId).trim(),itemCode:String(item.itemCode??''),lineId:String(item.lineId??''),snapshotVersion:Number(item.snapshotVersion)||0}:String(item.lineId??'').trim()?{lineId:String(item.lineId).trim()}:{}),
        ...(item.freeTextVersion===1?{freeTextVersion:1}:{}),
        ...(item.sourceType||item.workOrderIds?{sourceType:String(item.sourceType||''),orderQuantities:item.orderQuantities as {orderId:string;quantity:number}[],workOrderIds:item.workOrderIds as string[],expectedShortage:Number(item.expectedShortage),readRevision:Number(item.readRevision)}:{}),
        ...(item.minimumSource?{minimumSource:{warehouseId:String((item.minimumSource as any).warehouseId||''),basis:String((item.minimumSource as any).basis||'')}}:{}),
        ...(String(item.requesterUserId??'').trim()?{requesterUserId:String(item.requesterUserId).trim().slice(0,120)}:{}),
        itemName: String(item.itemName ?? "").trim(), quantity: forCreate?purchaseCreateQuantity(item.quantity):Number(item.quantity)||0,
        unit: forCreate&&!item.catalogItemId?String(item.unit??'').trim():String(item.unit ?? "عدد").trim() || "عدد", description: String(item.description ?? "").trim(),
        warehouseId: String(item.warehouseId ?? "").trim(), supplierName: String(item.supplierName ?? "").trim(),
        attachmentUrl: String(item.attachmentUrl ?? "").trim(),
        attachmentName: String(item.attachmentName ?? "").trim().slice(0, 180),
        attachmentType: String(item.attachmentType ?? "").trim().slice(0, 120),
        attachmentData: String(item.attachmentData ?? "").trim(),
      };
    }).filter((item) => item.itemName && item.quantity > 0);
  } catch { return []; }
}

function restoreOmittedItemAttachments(items: PurchaseItem[], previousItems: PurchaseItem[]): PurchaseItem[] {
  return items.map((item, index) => {
    const prior = (item.lineId && previousItems.find((row) => row.lineId === item.lineId)) || previousItems[index];
    if (!prior) return item;
    const next = { ...item };
    if (!next.attachmentData && prior.attachmentData) {
      next.attachmentData = prior.attachmentData;
      if (!next.attachmentName) next.attachmentName = prior.attachmentName;
      if (!next.attachmentType) next.attachmentType = prior.attachmentType;
    }
    if (!next.attachmentUrl && prior.attachmentUrl) next.attachmentUrl = prior.attachmentUrl;
    return next;
  });
}

type PurchaseHistoryEvent={id:string;purchaseRequestId:string;requestNo:string;action:string;comment:string;beforeData:string;afterData:string;createdByName:string;createdAt:string};
type PurchaseHistoryPage={nextCursor:string|null;storedMilestones:string[]};

// Look up a bounded number of event IDs per visible request before reading the potentially large snapshots.
// created_at and id together give a stable position even when several events share a second.
async function readPurchaseHistory(db:D1Database,ids:string[],size:number,canReadSupply:boolean,scope:{sql:string;args:string[]},cursor:string[]|null=null){
  const pages=new Map<string,PurchaseHistoryPage>(),events:PurchaseHistoryEvent[]=[];
  if(!ids.length)return {events,pages};
  const visibleRequests=`SELECT id FROM purchase_requests WHERE id IN (SELECT value FROM json_each(?)) AND (${scope.sql})`;
  const visibleArgs=[JSON.stringify(ids),...scope.args];
  const rows=await db.prepare(`SELECT h.id,h.purchase_request_id AS purchaseRequestId,h.request_no AS requestNo,h.action,
    h.comment,h.before_data AS beforeData,h.after_data AS afterData,h.created_by_name AS createdByName,h.created_at AS createdAt
    FROM (${visibleRequests}) p CROSS JOIN json_each((SELECT json_group_array(id) FROM
      (SELECT id FROM purchase_request_history WHERE purchase_request_id=p.id AND action NOT IN ('buyer-note','receipt-discrepancy-note')
       ${cursor?'AND (created_at,id)<(?,?)':''} ORDER BY created_at DESC,id DESC LIMIT ?))) batch
    JOIN purchase_request_history h ON h.id=batch.value ORDER BY h.created_at DESC,h.id DESC`)
    .bind(...visibleArgs,...(cursor||[]),size+1).all<PurchaseHistoryEvent>();
  const counts=new Map<string,number>(),last=new Map<string,PurchaseHistoryEvent>();
  for(const event of rows.results){
    const id=event.purchaseRequestId,count=(counts.get(id)||0)+1;
    counts.set(id,count);
    if(count<=size){events.push(event);last.set(id,event);}
    else{
      const boundary=last.get(id)!;
      pages.set(id,{nextCursor:JSON.stringify([boundary.createdAt,boundary.id]),storedMilestones:[]});
    }
  }
  // Existing lifecycle fields supplement historical documents that predate the journal.
  // Never synthesize a milestone whose original event is simply on an older page.
  if(pages.size&&!cursor){
    const milestones=await db.prepare(`SELECT DISTINCT purchase_request_id AS requestId,action FROM purchase_request_history
      WHERE purchase_request_id IN (${visibleRequests})
      AND action IN ('create','approve','reject','mark-purchased','mark-received')`)
      .bind(JSON.stringify([...pages.keys()]),...scope.args).all<{requestId:string;action:string}>();
    for(const row of milestones.results)pages.get(row.requestId)?.storedMilestones.push(row.action);
  }
  return {events:canReadSupply?events:redactPurchaseSourceHistory(events),pages};
}

function todayJalali() {
  const parts = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))) || "";
  return `${value("year")}/${value("month")}/${value("day")}`;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "purchase", "view");
    const alertParams=new URL(request.url).searchParams;
    if(alertParams.get('alerts')==='1'){
      if([...alertParams.keys()].some(key=>!['alerts','requestId','receiptId','movementId','pageSize','cursor'].includes(key)))return Response.json({error:'پارامتر هشدار خرید معتبر نیست.'},{status:400});
      const ids=['requestId','receiptId','movementId'].map(key=>alertParams.get(key)?.trim()||'');if(ids.some(id=>id.length>120)||ids[1]&&ids[2])return Response.json({error:'شناسه درخواست یا رسید معتبر نیست.'},{status:400});
      if(alertParams.has('pageSize')){if(ids[1]||ids[2])return Response.json({error:'ردیابی رسید باید با نمایش کامل درخواست باز شود.'},{status:400});try{reportPageCursor(alertParams.get('cursor'));}catch{return Response.json({error:'نشانی صفحهٔ گزارش معتبر نیست.'},{status:400});}}
      return Response.json(await readPurchaseAlerts(getRuntimeD1(),{scope:await purchaseReadScope(user),params:alertParams}),{headers:{'Cache-Control':'private, no-store'}});
    }

    // The purchase form names the person each line is bought for; the list is the existing active-account set.
    if(new URL(request.url).searchParams.get('requesters')==='1') {
      return Response.json({requesters:await purchaseRequesterOptions(getRuntimeD1())},{headers:{'Cache-Control':'private, no-store'}});
    }

    if(new URL(request.url).searchParams.get('smsDiagnostics')==='1') {
      if(user.id!=='usr-milad-zamani'||!await hasRolePermission(user,'purchase','approve'))return Response.json({error:'اجازه بررسی پیامک برای این حساب فعال نیست.'},{status:403});
      const diagnostic=await inspectSmsRelay(env,new URL(request.url).origin);
      return Response.json(diagnostic,{headers:{'Cache-Control':'private, no-store'}});
    }
    const requestId = new URL(request.url).searchParams.get("requestId")?.trim() || "";
    const traceReceiptId=new URL(request.url).searchParams.get('receiptId')?.trim()||'',traceMovementId=new URL(request.url).searchParams.get('movementId')?.trim()||'';
    if ([requestId,traceReceiptId,traceMovementId].some(id=>id.length>120)||traceReceiptId&&traceMovementId) return Response.json({ error: "شناسه درخواست یا رسید معتبر نیست." }, { status: 400 });
    const d1 = getRuntimeD1();
    const refreshSource=new URL(request.url).searchParams.get('refreshSource')==='1';
    if(refreshSource){
      if(!requestId)return Response.json({error:'برای تازه‌سازی مبنای کسری، درخواست مشخص را باز کنید.'},{status:400});
      if(!await canEditPurchaseRequest(user))return Response.json({error:'ویرایش این درخواست برای حساب شما مجاز نیست.'},{status:403});
      await requireRolePermission(user,'material-needs','view');
      const editScope=await purchaseReadScope(user),current=await d1.prepare(`${selectFields} WHERE id=? AND (${editScope.sql})`).bind(requestId,...editScope.args).first<Record<string,any>>();
      if(!current)return Response.json({error:'درخواست خرید در دامنهٔ مجاز شما پیدا نشد.'},{status:404});
      if(current.status==='under_review'&&!await canRunPurchaseStage(user,'decision'))return Response.json({error:'ویرایش درخواست در حال بررسی به مجوز تصمیم خرید نیاز دارد.'},{status:403});
      if(!['pending','under_review'].includes(current.status))return Response.json({error:'این درخواست در مرحلهٔ قابل ویرایش نیست.'},{status:409});
      let sourceLineIds:string[]|null=null;
      if(new URL(request.url).searchParams.has('lineIds')){try{sourceLineIds=JSON.parse(new URL(request.url).searchParams.get('lineIds')||'');if(!Array.isArray(sourceLineIds))throw Error('INVALID_LINES');}catch{return Response.json({error:'شناسهٔ ردیف‌های باقی‌مانده معتبر نیست.'},{status:400});}}
      return Response.json({sourceDraft:await refreshPurchaseSourceDraft(d1,current,user,isProductionManager(user),sourceLineIds)},{headers:{'Cache-Control':'private, no-store'}});
    }
    const scope=await purchaseReadScope(user);
    // Resolve only exact ledger identities, inside the same private purchase scope.
    const traceSql=traceReceiptId?' AND id IN (SELECT request_id FROM purchase_receipts WHERE id=?)':traceMovementId?' AND id IN (SELECT request_id FROM purchase_receipt_lines WHERE movement_id=?)':'';
    const traceArgs=traceReceiptId?[traceReceiptId]:traceMovementId?[traceMovementId]:[];
    const reportParams=new URL(request.url).searchParams;

    if(reportParams.has('historyCursor')){
      if(!requestId||[...reportParams.keys()].some(key=>key!=='requestId'&&key!=='historyCursor'))
        return Response.json({error:'ادامهٔ تاریخچه به یک درخواست مشخص نیاز دارد.'},{status:400});
      let cursor;try{cursor=reportPageCursor(reportParams.get('historyCursor'));if(!cursor)throw Error();}
      catch{return Response.json({error:'نشانی صفحهٔ تاریخچه معتبر نیست.'},{status:400});}
      const visible=await d1.prepare(`SELECT id FROM purchase_requests WHERE id=? AND (${scope.sql})`).bind(requestId,...scope.args).first();
      if(!visible)return Response.json({error:'درخواست خرید در دامنهٔ مجاز شما پیدا نشد.'},{status:404});
      const {events,pages}=await readPurchaseHistory(d1,[requestId],80,await hasRolePermission(user,'material-needs','view'),scope,cursor);
      return Response.json({requestId,history:events,nextHistoryCursor:pages.get(requestId)?.nextCursor??null},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(reportParams.get('dashboard')==='1'){
      const headers={'Cache-Control':'private, no-store'};
      if(user.id!==MILAD_DASHBOARD_USER_ID)return Response.json({error:'دسترسی داشبورد شخصی فعال نیست.'},{status:403,headers});
      const openScope=`(${scope.sql}) AND status IN (${dashboardPurchaseStatuses.map(()=>'?').join(',')})`;
      const args=[...scope.args,...dashboardPurchaseStatuses];
      const [count,rows]=await Promise.all([
        d1.prepare(`SELECT COUNT(*) AS total FROM purchase_requests WHERE ${openScope}`).bind(...args).first<{total:number}>(),
        d1.prepare(`SELECT id,request_no AS requestNo,status,subject,items,warehouse_id AS warehouseId,receipt_tracking_version AS receiptTrackingVersion FROM purchase_requests WHERE ${openScope} ORDER BY created_at DESC,id DESC LIMIT 5`).bind(...args).all()
      ]);
      await purchaseReceiptReadback(d1,rows.results);
      return Response.json({count:count?.total??0,requests:unreceivedPurchases(rows.results)},{headers});
    }
    const section=reportParams.get('section');
    const sectionSql=section==='history'||section==='requests'?` AND status ${section==='history'?'IN':'NOT IN'} (${PURCHASE_TERMINAL_STATUSES.map(()=>'?').join(',')})`:'';
    const sectionArgs=sectionSql?[...PURCHASE_TERMINAL_STATUSES]:[];
    if(reportParams.has('pageSize')&&reportParams.get('detailPage')!=='1'){
      if(traceArgs.length)return Response.json({error:'ردیابی رسید باید با نمایش کامل درخواست باز شود.'},{status:400});
      let cursor;try{cursor=reportPageCursor(reportParams.get('cursor'));}catch{return Response.json({error:'نشانی صفحهٔ گزارش معتبر نیست.'},{status:400});}
      const size=Math.min(200,Math.max(1,Number.parseInt(reportParams.get('pageSize')||'100',10)||100));
      const rows=await d1.prepare(`SELECT id,request_no AS requestNo,status,subject,created_at AS createdAt FROM purchase_requests WHERE ${scope.sql}${sectionSql}
        ${cursor?'AND (created_at < ? OR (created_at = ? AND id < ?))':''}
        ORDER BY created_at DESC,id DESC LIMIT ?`).bind(...scope.args,...sectionArgs,...(cursor?[cursor[0],cursor[0],cursor[1]]:[]),size+1).all<{id:string;createdAt:string}>();
      const requests=rows.results.slice(0,size),last=requests.at(-1);
      return Response.json({requests:reportParams.get('report')==='1'?reportWireRows(requests,['createdAt']):requests,nextCursor:rows.results.length>size&&last?JSON.stringify([last.createdAt,last.id]):null});
    }
    let page;try{page=reportParams.get('detailPage')==='1'&&!requestId&&!traceArgs.length?operationalPage(reportParams):null;}catch(error){return Response.json({error:(error as Error).message},{status:400});}
    const detail=Boolean(requestId||traceArgs.length);
    const requests=await d1.prepare(`${detail?selectFields:listSelectFields} WHERE ${scope.sql}${sectionSql}${requestId ? " AND id = ?" : ""}${traceSql} ORDER BY created_at DESC,id DESC${page?operationalLimit(page):` LIMIT ${requestId||traceArgs.length ? 1 : 200}`}`).bind(...scope.args,...sectionArgs,...(requestId ? [requestId] : []),...traceArgs).all();
    const pageResult=pageRows(requests.results,page);requests.results=pageResult.rows;
    if(!detail)requests.results=requests.results.map((row:Record<string, any>)=>redactPurchaseListAttachments(row));
    const visibleIds = (requests.results as Array<{ id: string }>).map((row) => row.id);
    const canReadSupply=await hasRolePermission(user,'material-needs','view');
    const {events,pages}=await readPurchaseHistory(d1,visibleIds,detail?80:8,canReadSupply,scope);
    for(const row of requests.results){if(pages.has(String(row.id)))row.historyPage=pages.get(String(row.id));}
    // Purchase destination metadata only; does not grant inventory access.
    const destinations = await d1.prepare("SELECT id, code, name, is_active as isActive FROM warehouses WHERE is_active = 1 ORDER BY name").all();
    await purchaseReceiptReadback(d1,requests.results);
    await purchaseDelayReadback(d1,requests.results);
    await purchaseReceiptCustodyReadback(d1,requests.results);
    await purchaseSourceReadback(d1,requests.results,canReadSupply,hasBuyerOrReceiver(user)&&await hasRolePermission(user,'purchase','record'));
    const canBuy=await canRunPurchaseStage(user,'buy');
    await readPurchaseBuyerNotes(d1,requests.results,user.id,purchaseCanSendBuyerNote(user),canBuy);
    await readPurchaseReceiptDiscrepancies(d1,requests.results,user.id,canBuy);
    const sourceWarehouses=canReadSupply?await purchaseSourceWarehouses(d1,user,isProductionManager(user)):[];
    return Response.json({ ...(page?{pagination:{...page,hasMore:pageResult.hasMore}}:{}),requests: requests.results, history:events.reverse(), destinations:destinations.results.map((warehouse:any)=>({...warehouse,shortageAuthorized:canReadSupply&&(!sourceWarehouses||sourceWarehouses.includes(warehouse.id))})) });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const known=operationErrorResponse(error);if(known)return known;
    if(error instanceof Error&&error.message==='ROLE_PERMISSION_DENIED')return Response.json({error:'مجوز این عملیات خرید فعال نیست.'},{status:403});
    if(error instanceof Error&&/^FILE_REFERENCE_/.test(error.message))return Response.json({error:'پیوست متعلق به این درخواست یا کاربر نیست.'},{status:403});
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    const message=runtimeSchemaErrorMessage(error, "دریافت درخواست‌های خرید انجام نشد.");
    return Response.json({ error: message }, { status: message.startsWith("RUNTIME_SCHEMA_MISSING:") ? 503 : 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    if (action === "record-sms-handoff") {
      const handoffId = text(payload, "id");
      const outcome = text(payload, "outcome");
      const comment = outcome === "accepted" ? purchaseSmsHandoffComments.accepted : outcome === "failed" ? purchaseSmsHandoffComments.failed : outcome === "unknown" ? purchaseSmsHandoffComments.unknown : "";
      if (!handoffId || !comment) return Response.json({ error: "نتیجه ارسال قابل ثبت نیست." }, { status: 400 });
      if (!await canRunPurchaseStage(user, "decision")) return Response.json({ error: "مجوز این عملیات خرید فعال نیست." }, { status: 403 });
      const d1 = getRuntimeD1();
      const scope = await purchaseReadScope(user);
      const current = await d1.prepare(`SELECT id, request_no AS requestNo FROM purchase_requests WHERE id=? AND (${scope.sql})`).bind(handoffId, ...scope.args).first<{ id: string; requestNo: string }>();
      if (!current || current.id !== handoffId) return Response.json({ error: "به این درخواست خرید دسترسی ندارید." }, { status: 404 });
      const pending = await d1.prepare(`SELECT action FROM purchase_request_history WHERE purchase_request_id=? AND created_by_user_id=? AND action IN ('sms_buyer','sms_manager') AND comment=? ORDER BY created_at DESC LIMIT 1`).bind(handoffId, user.id, purchaseSmsBrowserPendingComment).first<{ action: string }>();
      if (!pending || (pending.action !== "sms_buyer" && pending.action !== "sms_manager")) return Response.json({ error: "نتیجه این ارسال قابل ثبت نیست." }, { status: 409 });
      await addHistory(d1, current.id, current.requestNo, pending.action, comment, {}, { handoff: outcome }, user);
      return Response.json({ documentId: current.id, recorded: outcome });
    }
    if (action === "test-manager-sms" || action === "test-buyer-sms") {
      if (user.id !== "usr-milad-zamani" || !await hasRolePermission(user, "purchase", "approve")) return Response.json({ error: "اجازه آزمون پیامک خرید برای نقش شما فعال نیست." }, { status: 403 });
      const d1 = getRuntimeD1();
      const isBuyerTest = action === "test-buyer-sms";
      // The buyer test goes to the first active account that currently holds the buy-stage grant and has a mobile number.
      const buyerRecipient = isBuyerTest ? (await purchaseBuyers(d1, "")).find(buyer => buyer.mobile) ?? null : null;
      const recipient = isBuyerTest
        ? buyerRecipient
        : await d1.prepare("SELECT mobile FROM factory_users WHERE id = 'usr-milad-zamani' AND is_active = 1 ORDER BY CASE WHEN id = 'usr-milad-zamani' THEN 0 ELSE 1 END LIMIT 1").first<{ mobile: string }>();
      const requestNo = `TEST-${String(Date.now()).slice(-6)}`;
      const message = isBuyerTest
        ? `درخواست خرید ${requestNo} در ${workflowSmsDateTime()} توسط مدیر تأیید شد و برای اقدام خرید به شما ارجاع شد.`
        : `درخواست خرید ${requestNo} توسط خانم قوام‌زاده در ${workflowSmsDateTime()} ثبت شد و منتظر تأیید شماست. موضوع: تست پیامک درخواست خرید BPA`;
      const sms = await sendWorkflowSms(recipient?.mobile || "", message, isBuyerTest ? "purchase_approved_test" : "purchase_created_test", requestNo.slice(-6), purchaseSmsParameters(requestNo, "مدیر", "تست پیامک درخواست خرید BPA"));
      const relayRequest = "relayRequest" in sms ? sms.relayRequest : null;
      return Response.json({ sent: sms.sent, reason: sms.reason || "", provider: "provider" in sms ? sms.provider : "", patternCode: "patternCode" in sms ? sms.patternCode : "", messageId: "messageId" in sms ? sms.messageId : "", relayRequest, message, recipient: isBuyerTest ? (buyerRecipient?.displayName || "خریدار") : "مدیر", mobile: recipient?.mobile ? `${recipient.mobile.slice(0, 4)}***${recipient.mobile.slice(-3)}` : "" }, { status: sms.sent || relayRequest ? 200 : 502 });
    }
    const reportDiscrepancy=action==='report-receipt-discrepancy';
    const receiptAction=action==='mark-received'||reportDiscrepancy;
    const buyerNote=action==='buyer-note';
    const discrepancyNote=action===receiptDiscrepancyNoteAction;
    if(!receiptAction&&!discrepancyNote&&!['create','edit-request','under-review','approve','reject','start-purchase','await-confirmation','mark-purchased','buyer-note'].includes(action))return Response.json({error:'عملیات خرید شناخته نشد.'},{status:400});
    const stage=purchaseActionStage(action);
    if(stage&&!await canRunPurchaseStage(user,stage)||action==='edit-request'&&!await canEditPurchaseRequest(user)||buyerNote&&!purchaseCanSendBuyerNote(user))return Response.json({error:'مجوز این مرحلهٔ خرید فعال نیست.'},{status:403});
    if(action==='create')await requireRolePermission(user,'purchase','record');
    const d1=getRuntimeD1();
    if(action==='create'&&!canCreatePurchaseRequest(user))return Response.json({error:'مجوز ثبت درخواست خرید فعال نیست.'},{status:403});
    const id=action==='create'?`PR-${crypto.randomUUID().slice(0,8).toUpperCase()}`:text(payload,'id');
    const current=action==='create'?null:await d1.prepare(`${selectFields} WHERE id=?`).bind(id).first<Record<string,any>>();
    if(action!=='create'&&!current)return Response.json({error:'درخواست خرید پیدا نشد.'},{status:404});
    if(discrepancyNote&&current!.buyerUserId!==user.id)return Response.json({error:'ثبت توضیح در اختیار مسئول خرید همین درخواست است.'},{status:403});
    if(action==='edit-request'&&current?.status==='under_review'&&!await canRunPurchaseStage(user,'decision'))return Response.json({error:'ویرایش درخواست در حال بررسی به مجوز تصمیم خرید نیاز دارد.'},{status:403});
    const buyerNoteText=buyerNote?text(payload,'comment'):'';
    if(buyerNote&&!purchaseCanAddBuyerNote(current?.status))return Response.json({error:'این درخواست در مرحلهٔ ثبت توضیح خرید نیست.'},{status:409});
    if(buyerNote&&(!buyerNoteText||buyerNoteText.length>2000))return Response.json({error:'توضیح مسئول خرید را تا ۲۰۰۰ نویسه وارد کنید.'},{status:400});
    const scope=await purchaseReadScope(user);
    if(action!=='create'&&!await d1.prepare(`SELECT id FROM purchase_requests WHERE id=? AND (${scope.sql})`).bind(id,...scope.args).first())return Response.json({error:'به این درخواست خرید دسترسی ندارید.'},{status:403});
    const operation=await beginOperation(d1,request,user.id,`purchase:${action}`,payload);
    const respond=async(documentId:string,relayRequest:unknown=null,smsStatus=receiptAction||action==='under-review'||buyerNote||discrepancyNote?"not_requested":"unknown")=>{
      const row=await d1.prepare(`${selectFields} WHERE id=?`).bind(documentId).first();
      await purchaseReceiptReadback(d1,[row]);
      await purchaseDelayReadback(d1,[row]);
      await purchaseReceiptCustodyReadback(d1,[row]);
      const [purchaseRequest]=await purchaseSourceReadback(d1,[row],await hasRolePermission(user,'material-needs','view'),hasBuyerOrReceiver(user)&&await hasRolePermission(user,'purchase','record'));
      const canBuy=await canRunPurchaseStage(user,'buy');
      await readPurchaseBuyerNotes(d1,[purchaseRequest],user.id,purchaseCanSendBuyerNote(user),canBuy);
      await readPurchaseReceiptDiscrepancies(d1,[purchaseRequest],user.id,canBuy);
      const receipt=action==='mark-received'?purchaseRequest.receiptState.receipts.find((receipt:any)=>receipt.receivedByUserId===user.id&&receipt.operationKey===request.headers.get('Idempotency-Key')):undefined;
      return Response.json({documentId,smsStatus,purchaseRequest,relayRequest,...(receipt?{receipt,receiptId:receipt.id}:{})},{status:action==='create'?201:200});
    };
    const attachmentWrites=new Map<string,Promise<string>>();
    const cachedAttachment=(name:string,type:string,data:string)=>{const key=JSON.stringify([name,type,data]);let stored=attachmentWrites.get(key);if(!stored){stored=storePrivateAttachment({kind:'purchase',ownerUserId:user.id,requestId:id},name,type,data);attachmentWrites.set(key,stored);}return stored;};
    let coverageConflictProbe:(()=>Promise<boolean>)|null=null;
    const perform=async()=>{
      coverageConflictProbe=null;
      if(discrepancyNote){
        const {receiptId,lineId,revision}=payload;
        const comment=typeof payload.comment==='string'?payload.comment.trim():'';
        if(typeof receiptId!=='string'||!receiptId||receiptId.length>120||typeof lineId!=='string'||!lineId||lineId.length>120||
          typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<0||revision>=Number.MAX_SAFE_INTEGER)
          return Response.json({error:'شناسهٔ رسید، ردیف یا نسخهٔ توضیح معتبر نیست.'},{status:400});
        if(!comment||comment.length>receiptDiscrepancyNoteLimit)
          return Response.json({error:'توضیحات مغایرت را تا ۲۰۰۰ نویسه وارد کنید.'},{status:400});
        await purchaseReceiptReadback(d1,[current]);
        await readPurchaseReceiptDiscrepancies(d1,[current],user.id,true);
        const {receipts}=current!.receiptState;
        const receipt=receipts.find((row:{id:string})=>row.id===receiptId);
        if(!receipt)return Response.json({error:'این رسید در درخواست خرید پیدا نشد.'},{status:404});
        const discrepancy=receipt.discrepancies.find((row:{lineId:string})=>row.lineId===lineId);
        if(!discrepancy)return Response.json({error:'برای این ردیف در رسید انتخابی مغایرت مقداری وجود ندارد.'},{status:409});
        if((discrepancy.note?.revision??0)!==revision)
          return Response.json({error:'توضیحات تغییر کرده است. جزئیات رسید را تازه کنید.'},{status:409});
        await operation.commit([
          purchaseReceiptSnapshotGuard(d1,id,receipts),
          ...purchaseReceiptDiscrepancyNoteStatements(d1,{request:current,receipt,discrepancy,comment,user}),
        ],{id});
        return respond(id);
      }
      const statements:D1PreparedStatement[]=[];
      let requestNo=String(current?.requestNo||''),subject=String(current?.subject||'');
      let smsRecipients:{id:string;mobile:string}[]=[];
      const notification=(recipient:string,key:string,title:string,detail:string)=>{if(recipient)statements.push(d1.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES(?,?,?,?,?,'purchase')`).bind(`NTF-${crypto.randomUUID()}`,key,recipient,title,detail));};
      const history=(name:string,comment:string)=>{
        const historyId=`PRH-${crypto.randomUUID()}`;
        statements.push(d1.prepare(`INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,comment,before_data,after_data,created_by_user_id,created_by_name)
          SELECT ?,id,request_no,?,?,?,json_patch(json_object('status',status,'subject',subject,'items',items,'notes',notes,'approvalComment',approval_comment,'warehouseId',warehouse_id),?),?,? FROM purchase_requests WHERE id=?`).bind(historyId,name,comment,JSON.stringify(current||{}),name==='approve'?'{"decisionAuthorized":true}':'{}',user.id,user.displayName,id));
        return historyId;
      };
      const buyerAction=['start-purchase','await-confirmation','mark-purchased'].includes(action);
      const requiredStatus=buyerNote?current!.status:action==='create'?'':receiptAction?(current?.status==='partially_received'?'partially_received':'purchased'):action==='await-confirmation'&&['approved','purchasing'].includes(current?.status)?current!.status:buyerAction&&current?.status==='awaiting_confirmation'&&action!=='await-confirmation'?'awaiting_confirmation':action==='mark-purchased'?'purchasing':action==='start-purchase'?'approved':['edit-request','approve','reject'].includes(action)&&current?.status==='under_review'?'under_review':'pending';
      if(current&&current.status!==requiredStatus)return Response.json({error:'وضعیت درخواست تغییر کرده یا این عملیات قبلاً انجام شده است؛ فهرست را تازه کنید.'},{status:409});
      if(buyerAction&&(!['approved','purchasing','awaiting_confirmation'].includes(current!.status)||current!.status!=='approved'&&current!.buyerUserId!==user.id||current!.buyerUserId&&current!.buyerUserId!==user.id))return Response.json({error:'این خرید در مرحله یا مالکیت مجاز شما نیست.'},{status:409});
      if(current)statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM purchase_requests WHERE id=? AND status=? AND items=? AND notes=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(id,requiredStatus,current.items,current.notes));
      if(buyerAction||buyerNote||action==='approve')statements.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM purchase_requests WHERE id=? AND buyer_user_id=? AND approved_by_user_id=? AND approved_at=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(id,current!.buyerUserId,current!.approvedByUserId,current!.approvedAt));
      if(action==='create'||action==='edit-request'){
        const existingSource=action==='edit-request'&&await purchaseSourceInstalled(d1)?await d1.prepare('SELECT source_type FROM purchase_request_sources WHERE request_id=?').bind(id).first<{source_type:string}>():null;
        const sourceType=readPurchaseSourceType(payload,existingSource?.source_type||'');
        const raw=Array.isArray(payload.items)?payload.items:[];
        if(raw.some(item=>item&&typeof item==='object'&&['actualPurchaseVersion','purchasedQuantity','purchasedOrderQuantities','purchasedUnallocatedQuantity'].some(key=>Object.hasOwn(item,key))))return Response.json({error:'مقدار واقعی خرید فقط در مرحلهٔ اتمام خرید توسط مسئول خرید ثبت می‌شود.'},{status:400});
        const previousItems=current?readItems(current.items):[];
        if(raw.some((item,index)=>{const prior=item?.lineId?previousItems.find(row=>row.lineId===item.lineId):previousItems[index];return !item?.catalogItemId&&(action==='create'||!prior||prior.freeTextVersion===1)&&(!String(item?.itemName??'').trim()||!String(item?.unit??'').trim());}))return Response.json({error:'نام و واحد کالا را صریح وارد کنید.'},{status:400});
        const items=restoreOmittedItemAttachments(readItems(JSON.stringify(raw),action==='create'),previousItems);
        // A line from a goods request keeps that request's requester unless the form names someone else.
        let requesterDefaults:Record<string,string>=action==='create'?{defaultUserId:user.id,defaultUserName:user.displayName}:{};
        const goodsRequestId=action==='create'?text(payload,'goodsRequestId'):'';
        if(goodsRequestId){
          const goodsRequester=await d1.prepare('SELECT requester_id AS requesterUserId,requester_name AS requesterName FROM goods_requests WHERE id=?').bind(goodsRequestId).first<{requesterUserId:string;requesterName:string}>();
          if(goodsRequester?.requesterUserId)requesterDefaults={defaultUserId:goodsRequester.requesterUserId,defaultUserName:goodsRequester.requesterName||''};
        }
        await resolvePurchaseLineRequesters(d1,items,{...requesterDefaults,previousItems});
        if(!items.length||items.length!==raw.length||items.some(item=>!item.warehouseId||!Number.isFinite(item.quantity)))return Response.json({error:'برای همه اقلام، کالا و مقدار معتبر و انبار مقصد را ثبت کنید.'},{status:400});
        statements.push(...await canonicalPurchaseItems(d1,items,previousItems));
        if(action==='edit-request')await validateGoodsPurchaseEdit(d1,id,items,previousItems);
        if(action==='create'){
          const quantityIssues=purchaseCreateQuantityIssues(items);
          if(quantityIssues.length)return Response.json({error:quantityIssues[0].message,fieldErrors:Object.fromEntries(quantityIssues.map(issue=>[issue.path,issue.message]))},{status:422});
        }
        statements.push(...await minimumPurchaseStatements(d1,{items,previous:current?readItems(current.items):[],warehouseIds:await purchaseSourceWarehouses(d1,user,isProductionManager(user)),requestId:id,canReadSupply:await hasRolePermission(user,'material-needs','view')}));
        const stableLineIds=new Set<string>();
        for(const item of items){item.lineId ||= crypto.randomUUID();if(stableLineIds.has(item.lineId))return Response.json({error:'شناسهٔ ردیف خرید تکراری است.'},{status:400});stableLineIds.add(item.lineId);}
        const source=await purchaseSourceStatements(d1,{id,items,sourceType,user,manager:isProductionManager(user),canReadSupply:await hasRolePermission(user,'material-needs','view')});
        coverageConflictProbe=Array.isArray(source)?null:source.coverageConflictChanged;
        const sourceStatements=Array.isArray(source)?[]:source.persist;
        if(!Array.isArray(source))statements.push(...source.guards);
        const oldReferences=new Set(current?readItems(current.items).map(item=>item.attachmentData).filter(Boolean):[]);
        for(const item of items){
          if(!await d1.prepare('SELECT id FROM warehouses WHERE id=? AND is_active=1').bind(item.warehouseId).first())return Response.json({error:'انبار مقصد فعال نیست.'},{status:400});
          if(item.attachmentData&&!oldReferences.has(item.attachmentData)){
            if(!item.attachmentName||! /^(r2:|data:)/.test(item.attachmentData)||item.attachmentData.startsWith('data:')&&item.attachmentData.length>2800000)return Response.json({error:'پیوست معتبر نیست.'},{status:400});
            item.attachmentData=await cachedAttachment(item.attachmentName,item.attachmentType,item.attachmentData);
          }
          if(item.attachmentUrl&&!/^https?:\/\//i.test(item.attachmentUrl))return Response.json({error:'نشانی پیوست معتبر نیست.'},{status:400});
        }
        const warehouses=[...new Set(items.map(item=>item.warehouseId))],suppliers=[...new Set(items.map(item=>item.supplierName).filter(Boolean))];
        subject=items.length===1?items[0].itemName:`خرید ${items.length} قلم کالا`;
        if(action==='create'){
          requestNo=`DRK-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}-${id.slice(-6)}`;
          const attachment=payload.attachment as {name?:string;type?:string;data?:string}|undefined;
          const attachmentData=String(attachment?.data||'');
          if(attachmentData&&(!attachment?.name||! /^(r2:|data:)/.test(attachmentData)||attachmentData.startsWith('data:')&&attachmentData.length>2800000))return Response.json({error:'پیوست معتبر نیست.'},{status:400});
          const stored=attachmentData?await cachedAttachment(String(attachment?.name||''),String(attachment?.type||''),attachmentData):'';
          statements.push(d1.prepare(`INSERT INTO purchase_requests(id,request_no,status,subject,warehouse_id,supplier_name,priority,items,notes,attachment_url,attachment_name,attachment_type,attachment_data,requested_by_user_id,requested_by_name,receipt_tracking_version)
            VALUES(?,?,'pending',?,?,?,?,?,?,'',?,?,?,?,?,1)`).bind(id,requestNo,subject,warehouses.length===1?warehouses[0]:'',suppliers.length===1?suppliers[0]:'',text(payload,'priority')||'normal',JSON.stringify(items),text(payload,'notes'),String(attachment?.name||''),String(attachment?.type||''),stored,user.id,user.displayName));
          statements.push(...sourceStatements);
          if(payload.goodsRequestId)statements.push(...await goodsPurchase(d1,user,payload,items,id));
          history('create','ثبت درخواست خرید');
          smsRecipients=await purchaseApprovalRecipients(d1);
          for(const recipient of smsRecipients)notification(recipient.id,`purchase-approve-${id}-${recipient.id}`,'تأیید درخواست خرید',`${requestNo} · ${subject}`);
        }else{
          statements.push(d1.prepare('UPDATE purchase_requests SET subject=?,warehouse_id=?,supplier_name=?,priority=?,items=?,notes=? WHERE id=?').bind(subject,warehouses.length===1?warehouses[0]:'',suppliers.length===1?suppliers[0]:'',text(payload,'priority')||'normal',JSON.stringify(items),text(payload,'notes'),id));
          statements.push(...sourceStatements);
          history('edit',text(payload,'editComment')||'ویرایش درخواست پیش از تأیید');
        }
      }else if(action==='under-review'){
        statements.push(d1.prepare("UPDATE purchase_requests SET status='under_review' WHERE id=?").bind(id));
        const comment=text(payload,'approvalComment');
        const noteForBuyer=comment&&purchaseCanSendBuyerNote(user);
        history(action,noteForBuyer||!comment?'درخواست برای تصمیم بعدی مدیر در حال بررسی قرار گرفت':comment);
        if(noteForBuyer)history('buyer-note',comment);
      }else if(action==='approve'||action==='reject'){
        statements.push(d1.prepare('UPDATE purchase_requests SET status=?,approval_comment=?,approved_by_user_id=?,approved_by_name=?,approved_at=CURRENT_TIMESTAMP WHERE id=?').bind(action==='approve'?'approved':'rejected',text(payload,'approvalComment'),user.id,user.displayName,id));
        if(action==='reject'&&await purchaseSourceInstalled(d1))statements.push(d1.prepare('UPDATE purchase_shortage_claims SET active=0 WHERE request_id=?').bind(id));
        history(action,text(payload,'approvalComment'));
        if(action==='approve'){
          smsRecipients=await purchaseBuyers(d1,current!.buyerUserId||'');
          for(const buyer of smsRecipients)notification(buyer.id,`purchase-buy-${id}-${buyer.id}`,'درخواست آماده خرید',`${requestNo} · ${subject} · جزئیات و توضیحات درخواست را بررسی کنید.`);
        }else notification(current!.requestedByUserId,`purchase-rejected-${id}-${current!.requestedByUserId}`,'درخواست خرید رد شد',`${requestNo} · ${text(payload,'approvalComment')||subject}`);
      }else if(buyerNote){
        const noteId=history('buyer-note',buyerNoteText);
        if(purchaseBuyerNoteStatuses.includes(current!.status)){
          for(const buyer of await purchaseBuyers(d1,current!.buyerUserId||''))if(buyer.id!==user.id)
            notification(buyer.id,purchaseBuyerNoteKey(id,noteId,buyer.id),'توضیح جدید برای خرید',`${requestNo} · ${subject} · توضیح را در جزئیات درخواست ببینید.`);
        }
      }else if(action==='await-confirmation'){
        statements.push(d1.prepare("UPDATE purchase_requests SET status='awaiting_confirmation',buyer_user_id=?,buyer_name=? WHERE id=?").bind(user.id,user.displayName,id));
        history(action,'منتظر تأیید؛ ثبت دستی مسئول خرید');
      }else if(action==='start-purchase'){
        statements.push(d1.prepare("UPDATE purchase_requests SET status='purchasing',buyer_user_id=?,buyer_name=? WHERE id=?").bind(user.id,user.displayName,id));
        history(action,'شروع خرید');
      }else if(action==='mark-purchased'){
        const actualItems=purchaseActualItems(current,payload);
        if(payload.purchasedItems!==undefined)for(const item of actualItems){if(!item.catalogItemId)continue;const master=await d1.prepare('SELECT id,base_unit AS unit FROM inventory_catalog WHERE id=? AND is_active=1').bind(item.catalogItemId).first<{id:string;unit:string}>();if(!master||master.unit!==item.unit)return Response.json({error:'واحد یا شناسهٔ مرجع قلم خرید تغییر کرده است؛ ابتدا مرجع را بررسی کنید.'},{status:409});statements.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND base_unit=? AND is_active=1) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(item.catalogItemId,item.unit));}
        statements.push(d1.prepare("UPDATE purchase_requests SET status='purchased',items=?,buyer_user_id=?,buyer_name=?,purchased_at=CURRENT_TIMESTAMP WHERE id=?").bind(payload.purchasedItems===undefined?current!.items:JSON.stringify(actualItems),user.id,user.displayName,id));
        history(action,'ثبت انجام خرید');notification(current!.requestedByUserId,`purchase-receive-${id}-${current!.requestedByUserId}`,'خرید آماده تحویل به انبار',`${requestNo} · ${subject}`);
      }else if(reportDiscrepancy){
        if(!current!.buyerUserId||!(await purchaseBuyers(d1,current!.buyerUserId)).length)
          return Response.json({error:'خریدار فعال این درخواست برای دریافت اعلان مشخص نیست.'},{status:409});
        await purchaseReceiptReadback(d1,[current]);
        const state=current!.receiptState,{receipts}=state;
        const discrepancies=pendingPurchaseReceiptDiscrepancies(current,state);
        if(!discrepancies.length)return Response.json({error:'قلم تحویل‌نشده‌ای برای اعلام وجود ندارد.'},{status:409});
        statements.push(purchaseReceiptSnapshotGuard(d1,id,receipts));
        statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM purchase_requests p JOIN factory_users u ON u.id=p.buyer_user_id WHERE p.id=? AND u.is_active=1)
          THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(id));
        const episode=receipts.at(-1)?.id??'before-first-receipt';
        statements.push(...purchaseReceiptNotificationStatements(d1,{request:current,user,action,comment:'',episode,discrepancies,manual:true}));
      }else{
        await purchaseReceiptReadback(d1,[current]);
        const state=current!.receiptState;
        const consumables=await d1.prepare('SELECT id FROM warehouses WHERE code=? AND is_active=1')
          .bind(PURCHASE_RECEIPT_OPTIONAL_LOT_WAREHOUSE_CODE).first<{id:string}>();
        const {planned:receiptItems,completed,discrepancyDetails,invoiceNo}=purchaseReceiptInput(current,payload,state,{optionalLotWarehouseId:consumables?.id});
        const date=todayJalali(),receiptId=`PRR-${crypto.randomUUID()}`,receiptNo=`RCV-${crypto.randomUUID().toUpperCase()}`;
        statements.push(purchaseReceiptSnapshotGuard(d1,id,state.receipts));
        statements.push(d1.prepare(`INSERT INTO purchase_receipts(id,request_id,receipt_no,operation_key,received_by_user_id,received_by_name,movement_date,invoice_no) VALUES(?,?,?,?,?,?,?,?)`).bind(receiptId,id,receiptNo,request.headers.get('Idempotency-Key'),user.id,user.displayName,date,invoiceNo));
        const planned=new Map<string,{id:string;catalogId:string}>();
        const quantities=new Map<string,number>();
        const plannedHolds=new Map(),plannedCatalog=new Map();
        // Pre-receipt evidence guards run atomically before any stock write in this receipt.
        // This preserves the old unique-name target without letting our newly planned linked rows become legacy candidates.
        const receiptGuards:D1PreparedStatement[]=[];
        const receiptStart=statements.length;
        const ordinaryOrigin=ordinaryInventoryOriginSql(await hasInjectionReturnStockOrigins(d1));
        for(const receiptItem of receiptItems){
          const {item,quantity,quantityText,overageQuantityText,lot}=receiptItem;
          const destinationId=item.warehouseId||current!.warehouseId;
          const warehouse=await purchaseReceiptPhysicalWarehouse(d1,user,destinationId,payload.stagingWarehouseId,statements);
          if(!warehouse)return Response.json({error:'انبار مقصد فعال نیست.'},{status:400});
          if(!lot){
            if(warehouse.id!==destinationId||warehouse.code!==PURCHASE_RECEIPT_OPTIONAL_LOT_WAREHOUSE_CODE)
              return Response.json({error:'انبار مقصد دریافت بدون Lot تغییر کرده است؛ اطلاعات را دوباره بارگذاری کنید.'},{status:409});
            receiptGuards.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code=? AND is_active=1) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END")
              .bind(destinationId,PURCHASE_RECEIPT_OPTIONAL_LOT_WAREHOUSE_CODE));
          }
          const supplier=item.supplierName||current!.supplierName;
          if(item.catalogItemId){
            const master=await d1.prepare('SELECT id,base_unit AS baseUnit FROM inventory_catalog WHERE id=?').bind(item.catalogItemId).first<{id:string;baseUnit:string}>();
            if(!master||master.baseUnit!==item.unit)return Response.json({error:'واحد یا شناسه مرجع قلم خرید تغییر کرده است؛ پیش از رسید بررسی کنید.'},{status:409});
            statements.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND base_unit=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(item.catalogItemId,item.unit));
          }
          const resolved=await purchaseReceiptCatalog(d1,item,user,plannedCatalog,id),stockItem=resolved.item;
          statements.push(...resolved.statements);
          const identity=purchaseStockIdentity(stockItem,warehouse.id,lot,supplier);
          const codedPlate=isCodedPlateReceipt(item);
          let target=codedPlate?undefined:planned.get(identity);
          if(!target){
            const candidates=stockItem.catalogItemId
              ?await d1.prepare(`SELECT id,unit,catalog_item_id AS catalogId,item_name AS name,current_qty AS quantity FROM inventory_items WHERE warehouse_id=? AND catalog_item_id=? AND lot_number=? AND supplier=? AND ${ordinaryOrigin} LIMIT 2`).bind(warehouse.id,stockItem.catalogItemId,lot,supplier).all<{id:string;unit:string;catalogId:string;name:string;quantity:number}>()
              :await d1.prepare(`SELECT id,unit,catalog_item_id AS catalogId,item_name AS name,current_qty AS quantity FROM inventory_items WHERE warehouse_id=? AND item_name=? AND lot_number=? AND supplier=? AND ${ordinaryOrigin} LIMIT 2`).bind(warehouse.id,item.itemName,lot,supplier).all<{id:string;unit:string;catalogId:string;name:string;quantity:number}>();
            const ambiguous=candidates.results.length>1;
            const plate=ambiguous&&codedPlate?await planConsolidatedPlateReceipt(d1,{requestId:id,lineId:item.lineId,warehouseId:warehouse.id,lot,supplier,ordinaryOrigin}):null;
            if(ambiguous&&!plate)return Response.json({error:'چند موجودی با همین مشخصات وجود دارد؛ مقصد دقیق را بررسی کنید.'},{status:409});
            const existing=plate?.existing??candidates.results[0];
            if(existing&&existing.unit!==item.unit)return Response.json({error:'واحد قلم خرید با موجودی همان Lot یکسان نیست؛ واحد معتبر را بررسی کنید.'},{status:409});
            if(existing)receiptGuards.push(await injectionOutputGenericStockGuard(d1,existing.id));
            const itemId:string=existing?.id||`ITEM-${crypto.randomUUID()}`;
            if(!quantities.has(itemId))quantities.set(itemId,existing?.quantity||0);
            const catalogId=existing?.catalogId||stockItem.catalogItemId||'';
            const keyWhere=stockItem.catalogItemId?'warehouse_id=? AND catalog_item_id=? AND lot_number=? AND supplier=?':'warehouse_id=? AND item_name=? AND lot_number=? AND supplier=?';
            const keyArgs=[warehouse.id,stockItem.catalogItemId||item.itemName,lot,supplier];
            if(plate)receiptGuards.push(plate.guard);
            else receiptGuards.push(d1.prepare(`SELECT CASE WHEN (SELECT count(*) FROM inventory_items WHERE ${keyWhere} AND ${ordinaryOrigin})=? THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(...keyArgs,existing?1:0));
            if(existing){
              receiptGuards.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND catalog_item_id=? AND item_name=? AND unit=? AND supplier=? AND lot_number=? AND current_qty=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(existing.id,warehouse.id,existing.catalogId,existing.name,item.unit,supplier,lot,existing.quantity));
            }else{
              statements.push(d1.prepare(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,item_category,unit,supplier,lot_number,current_qty,min_qty,last_movement_at) VALUES(?,?,?,?,'purchase',?,?,?,0,0,?)`).bind(itemId,warehouse.id,catalogId,item.itemName,item.unit,supplier,lot,date));
            }
            target={id:itemId,catalogId};if(!codedPlate)planned.set(identity,target);
          }
          const itemId=target.id;
          // Legacy target identity is captured from exactly one PREEXISTING old-key row, never backfilled onto the line.
          statements.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND catalog_item_id=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(itemId,target.catalogId));
          statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND unit=? AND lot_number=? AND ${ordinaryOrigin}) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(itemId,warehouse.id,item.unit,lot));
          statements.push(stockResultGuard(d1,itemId,warehouse.id,quantity));
          const exactNext=exactQuantitySum([quantities.get(itemId)||0,quantityText]),nextQuantity=Number(exactNext);
          if(!Number.isFinite(nextQuantity)||compareExactQuantity(nextQuantity,exactNext)!==0)return Response.json({error:'مقدار این دریافت با دقت موجودی مقصد قابل ثبت نیست؛ مقدار و موجودی را بررسی کنید.'},{status:409});
          quantities.set(itemId,nextQuantity);
          statements.push(d1.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(nextQuantity,date,itemId));
          const movementId=`MOV-${crypto.randomUUID()}`,receiptLineId=`PRRL-${crypto.randomUUID()}`;
          statements.push(d1.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,supplier,lot_number,movement_date,requester_user_id,requester_name,deliverer_user_id,deliverer_name,keeper_user_id,keeper_name,reference_no,notes,created_by_user_id,created_by_name${invoiceNo?',invoice_no':''}) VALUES(?,'in',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?${invoiceNo?',?':''})`).bind(movementId,warehouse.id,itemId,item.itemName,item.unit,quantity,supplier,lot,date,item.requesterUserId||current!.requestedByUserId,item.requesterName||current!.requestedByName,current!.buyerUserId,current!.buyerName,warehouse.keeperUserId||user.id,warehouse.keeperName||user.displayName,requestNo,item.description||current!.notes||'رسید خرید',user.id,user.displayName,...(invoiceNo?[invoiceNo]:[])));
          statements.push(d1.prepare(`INSERT INTO purchase_receipt_lines(id,receipt_id,request_id,request_line_id,catalog_item_id,item_code,item_name,unit,warehouse_id,supplier_name,lot_number,quantity,quantity_text,overage_quantity_text,inventory_item_id,movement_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(receiptLineId,receiptId,id,item.lineId,item.catalogItemId||'',item.itemCode||'',item.itemName,item.unit,destinationId,supplier,lot,quantity,quantityText,overageQuantityText,itemId,movementId));
          if(!lot){
            const exemption=purchaseReceiptLotExemptionEvidence({lineId:receiptLineId,requestLineId:item.lineId,receiptId,requestId:id,warehouseId:destinationId,inventoryItemId:itemId,movementId,quantityText});
            statements.push(d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name)
              VALUES(?,'purchase','receipt_lot_exemption','purchase_receipt_line',?,?,?,?,?)`)
              .bind(purchaseReceiptLotExemptionAuditId(receiptLineId),receiptLineId,'دریافت خرید بدون Lot در انبار مصرفی',JSON.stringify(exemption),user.id,user.displayName));
          }
          const funded=exactQuantityDifference(quantityText,overageQuantityText);
          statements.push(...await purchaseCoverageReceiptLineStatements(d1,id,{item,quantity:Number(funded),quantityText:funded},(payload.receiptLines as any[]|undefined)?.find(row=>row.lineId===item.lineId),receiptLineId));
          statements.push(...await purchaseReceiptCustodyStatements(d1,receiptLineId,warehouse.id,destinationId,itemId,stockItem,quantityText,user,date,plannedHolds));
        }
        statements.splice(receiptStart,0,...receiptGuards);
        statements.push(d1.prepare("UPDATE purchase_requests SET status=?,received_at=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE '' END,receipt_tracking_version=1 WHERE id=?").bind(completed?'received':'partially_received',completed?1:0,id));
        if(completed&&await purchaseSourceInstalled(d1))statements.push(d1.prepare('UPDATE purchase_shortage_claims SET active=0 WHERE request_id=?').bind(id));
        const detail=discrepancyDetails.map(line=>line.detail).join(' · ');
        const comment=`رسید ${receiptNo} · ${completed?'تکمیل دریافت اقلام خرید':'دریافت بخشی از اقلام خرید'}${detail?' · '+detail:''}`;
        if(discrepancyDetails.length&&current!.buyerUserId&&(await purchaseBuyers(d1,current!.buyerUserId)).length){
          statements.push(...purchaseReceiptNotificationStatements(d1,{request:current,user,action,comment,episode:receiptId,discrepancies:discrepancyDetails}));
        }else history(action,comment);
      }
      await operation.commit(statements,{id});
      // External SMS is attempted only by the winning commit, never by a replay.
      const created=action==='create';
      const smsEvent=created?'purchase_created':'purchase_approved';
      const smsResults=await Promise.all(smsRecipients.map(async recipient=>{
        let outcome='unknown',relayRequest:unknown=null;
        try {
          const smsText=created
            ? `درخواست خرید ${requestNo} توسط ${user.displayName} در ${workflowSmsDateTime()} ثبت شد و منتظر تأیید شماست. اقلام: ${subject}`
            : `درخواست خرید ${requestNo} در ${workflowSmsDateTime()} توسط ${user.displayName} تأیید شد و برای اقدام خرید به شما ارجاع شد.`;
          const sms=await sendWorkflowSms(recipient.mobile,smsText,smsEvent,purchaseSmsCode(requestNo),purchaseSmsParameters(requestNo,user.displayName,subject),created||smsRecipients.length>1?'server':'browser');
          outcome=workflowSmsOutcome(sms);
          relayRequest=!created&&'relayRequest' in sms?sms.relayRequest:null;
        } catch { console.error('PURCHASE_SMS_POST_COMMIT_FAILED',{id,action}); }
        if(relayRequest)outcome='pending';
        const smsComment=outcome==='accepted'?purchaseSmsHandoffComments.accepted:outcome==='pending'?purchaseSmsBrowserPendingComment:outcome==='failed'?purchaseSmsHandoffComments.failed:purchaseSmsHandoffComments.unknown;
        try {
          await addHistory(d1,id,requestNo,created?'sms_manager':'sms_buyer',smsComment,{},{recipientUserId:recipient.id,outcome},user);
        } catch { console.error('PURCHASE_SMS_HISTORY_FAILED',{id,action}); }
        return {outcome,relayRequest};
      }));
      const relayRequest=smsResults[0]?.relayRequest??null;
      const sentCount=smsResults.filter(result=>result.outcome==='accepted').length;
      let smsStatus=created||action==='approve'?'failed':'not_requested';
      if(relayRequest)smsStatus='pending';
      else if(sentCount)smsStatus=sentCount===smsResults.length?'sent':'partial';
      else if(smsResults.some(result=>result.outcome==='unknown'))smsStatus='unknown';
      return respond(id,relayRequest,smsStatus);
    };
    const run=()=>operation.run(async()=>{try{return await perform();}catch(error){if(error instanceof InjectionOutputError)return Response.json({error:error.message},{status:error.status});const known=operationErrorResponse(error);if(known)return known;throw error;}},async(result)=>respond(result.id),
      discrepancyNote?'رسید یا توضیحات تغییر کرده است. جزئیات همان رسید را تازه کنید.':undefined);
    let outcome=await run();
    // Retry only a confirmed rolled-back coverage race, with the same operation identity.
    for(let attempt=0;attempt<2&&outcome.status===409&&outcome.headers.get('Idempotency-Status')==='rejected'&&outcome.headers.get('Idempotency-Key')===request.headers.get('Idempotency-Key');attempt++){
      const probe=coverageConflictProbe as (()=>Promise<boolean>)|null;
      if(!probe||!await probe())break;
      outcome=await run();
    }
    return outcome;

  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const known=operationErrorResponse(error);if(known)return known;
    if(error instanceof Error&&error.message==='ROLE_PERMISSION_DENIED')return Response.json({error:'مجوز این عملیات خرید فعال نیست.'},{status:403});
    if(error instanceof Error&&/^FILE_REFERENCE_/.test(error.message))return Response.json({error:'پیوست متعلق به این درخواست یا کاربر نیست.'},{status:403});
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "ثبت گردش خرید انجام نشد." }, { status: 500 });
  }
}
