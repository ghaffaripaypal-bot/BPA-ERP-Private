import {canReadMonthlyPlan} from "../../lib/monthly-plan-policy.mjs";
import { getD1 } from "../../../db";
import { AuthUser, hasRolePermission, isProductionManager, requireSessionUser } from "../../../db/auth";
import { warehouseActionScope } from "../../../db/warehouse-access";
import { parseBomQuantity } from "../../lib/bom-quantity.mjs";
import { materialNeedQuantity } from "../../lib/material-need-quantity.mjs";
import { el009VarianceAmount } from "../../lib/el009-variance-policy.mjs";
import { isFactoryManager } from "../../lib/system-access.mjs";
import { permissionAllows } from "../../lib/access-policy.mjs";
import { existingWarehouseReadIds } from '../../lib/warehouse-settings.mjs';
import { activeCleanroomCustody, mayReadCleanroomRequests } from '../../lib/cleanroom-custody.mjs';
import { mergeAssemblyVarianceActuals, packagingStandardApplies, readAssemblyVarianceRequestActuals, readModuleReceiptVarianceActuals } from '../../lib/consumption-variance-actuals.mjs';

function canView(user: AuthUser) {
  return isProductionManager(user) || ((isFactoryManager(user)||existingWarehouseReadIds(user).length>0)&&permissionAllows(user,'consumption-variance','view')) || /سرپرست تولید|کمک.?سرپرست تولید|سرپرست انبارها/.test(user.roleTitle);
}

function stageFor(line: { section: string; itemName: string }) {
  const value = `${line.section} ${line.itemName}`;
  if (/بسته.?بندی|لیبل|جعبه|کارتن|تایوک|Tyvek|پاکت/i.test(value)) return "packaging";
  if (/مواد اولیه|تزریق|پلیمر|گرانول|مستربچ|پیگمنت|مصرفی/i.test(value)) return "excluded";
  return "assembly";
}

function rounded(value: number) { return Math.round(value * 1000) / 1000; }

async function sourceDocumentAccess(d1: D1Database, user: AuthUser) {
  const [cleanroomPermission, receipt] = await Promise.all([
    hasRolePermission(user, "cleanroom-requests", "view"), hasRolePermission(user, "module", "view"),
  ]);
  if (!cleanroomPermission) return { request:false, receipt };
  const viewWarehouse = (id: string) => warehouseActionScope(d1, user, id, "view");
  const manager = isProductionManager(user);
  const request = await mayReadCleanroomRequests(user, null, manager, viewWarehouse)
    || await mayReadCleanroomRequests(user, await activeCleanroomCustody(d1), manager, viewWarehouse);
  return { request, receipt };
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!canView(user)) return Response.json({ error: "مشاهده انحراف مصرف برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = getD1(); const url = new URL(request.url);
    const orderColumns = `SELECT o.id, o.order_code as orderCode, o.plan_id as planId,
      o.product_name as productName, o.bom_revision_id as bomRevisionId, o.bom_revision_no as bomRevisionNo,
      COALESCE(o.work_date,'') as workDate, COALESCE(o.created_at,'') as sortAt, o.target_count as targetCount, o.responsible_name as responsibleName, o.status,
      (SELECT COALESCE(SUM(w.accepted_count + w.repaired_count),0) FROM workflow_records w
        WHERE w.form_type = 'production' AND w.work_order_code = o.order_code AND COALESCE(w.result,'') <> 'cancelled') as acceptedQty,
      (SELECT COALESCE(SUM(b.packed_qty),0) FROM packaging_batches b JOIN workflow_records w ON w.id = b.source_workflow_record_id
        WHERE w.work_order_code = o.order_code AND COALESCE(w.result,'') <> 'cancelled') as packedQty,
      ${canReadMonthlyPlan(user) ? "p.plan_month" : "''"} as planMonth FROM production_orders o LEFT JOIN production_plans p ON p.id = o.plan_id`;
    const readOrders=async(outputOnly:boolean,search='',cursor:string[]|null=null,size=50)=>{
      const clauses:string[]=[],args:unknown[]=[];
      if(outputOnly)clauses.push('(acceptedQty > 0 OR packedQty > 0)');
      const normalized=search.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/ي/g,'ی').replace(/ك/g,'ک').toLocaleLowerCase('fa-IR').trim();
      for(const term of normalized.split(/\s+/).filter(Boolean)){
        clauses.push("(LOWER(orderCode) LIKE ? ESCAPE char(92) OR REPLACE(REPLACE(LOWER(productName),'ي','ی'),'ك','ک') LIKE ? ESCAPE char(92) OR workDate LIKE ? ESCAPE char(92))");
        const pattern='%'+term.replace(/[\\%_]/g,'\\$&')+'%';args.push(pattern,pattern,pattern);
      }
      if(cursor){clauses.push('(workDate < ? OR (workDate = ? AND sortAt < ?) OR (workDate = ? AND sortAt = ? AND id < ?))');args.push(cursor[0],cursor[0],cursor[1],cursor[0],cursor[1],cursor[2]);}
      const result=await d1.prepare(`SELECT * FROM (${orderColumns}) listed ${clauses.length?'WHERE '+clauses.join(' AND '):''} ORDER BY workDate DESC,sortAt DESC,id DESC LIMIT ?`).bind(...args,size+1).all<Record<string,unknown>>();
      const results=result.results.slice(0,size),last=results.at(-1);
      return {results:results.map(({sortAt,...order})=>order),nextCursor:result.results.length>size&&last?JSON.stringify([last.workDate,last.sortAt,last.id]):null};
    };
    if(url.searchParams.get('ordersOnly')==='1'){
      let cursor:string[]|null=null;
      const raw=url.searchParams.get('cursor'),search=url.searchParams.get('q')||'';
      if(search.length>200)return Response.json({error:'جستجوی دستور حداکثر ۲۰۰ نویسه است.'},{status:400});
      if(raw){try{const parsed=JSON.parse(raw);if(!Array.isArray(parsed)||parsed.length!==3||parsed.some(value=>typeof value!=='string'||value.length>200))throw Error();cursor=parsed;}catch{return Response.json({error:'نشانی صفحهٔ دستورها معتبر نیست.'},{status:400});}}
      const page=await readOrders(url.searchParams.get('outputOnly')!=='0',search,cursor);
      return Response.json({orders:page.results,nextCursor:page.nextCursor},{headers:{'Cache-Control':'private, no-store'}});
    }
    const orders=await readOrders(false);
    const requestedId = url.searchParams.get("orderId") || "";
    const selectedId = requestedId || String((await readOrders(true,'',null,1)).results[0]?.id || "");
    if (!selectedId) return Response.json({ orders: orders.results, ordersNextCursor:orders.nextCursor, selectedId: "", report: null });
    const order = await d1.prepare(`SELECT o.id, o.order_code as orderCode, o.plan_id as planId,
      o.product_name as productName, o.bom_revision_id as bomRevisionId, o.bom_revision_no as bomRevisionNo,
      o.work_date as workDate, o.target_count as targetCount, o.responsible_name as responsibleName, o.status,
      ${canReadMonthlyPlan(user) ? "p.plan_month" : "''"} as planMonth FROM production_orders o LEFT JOIN production_plans p ON p.id = o.plan_id WHERE o.id = ?`)
      .bind(selectedId).first<{ id: string; orderCode: string; planId: string; productName: string; bomRevisionId: string; bomRevisionNo: number; workDate: string; targetCount: number; responsibleName: string; status: string; planMonth: string }>();
    if (!order) return Response.json({ error: "دستور تولید پیدا نشد." }, { status: 404 });

    const [hasCutoverSchema,hasCartonSchema]=await Promise.all([
      d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='bom_plan_cutovers'").first(),
      d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='packaging_carton_stages'").first(),
    ]);
    const amended=hasCutoverSchema && Boolean(await d1.prepare("SELECT 1 FROM bom_plan_cutovers WHERE scope='order' AND entity_id=? LIMIT 1").bind(order.id).first());
    const basisColumns=amended?'s.accepted AS segmentAccepted,s.packed AS segmentPacked,(SELECT revision_no FROM bom_revisions WHERE id=s.revision_id) AS segmentRevisionNo':'NULL AS segmentAccepted,NULL AS segmentPacked,NULL AS segmentRevisionNo';
    const lineSource=amended?'bom_order_segment_quantities s JOIN bom_lines b ON b.bom_revision_id=s.revision_id':'bom_lines b';
    const [bomLines, production, packaging, packagingActual, packagingOmissions] = await Promise.all([
      d1.prepare(`SELECT b.id,b.bom_revision_id as bomRevisionId,b.section,b.item_name as itemName,b.item_code as itemCode,b.quantity,b.unit,b.notes,${basisColumns},
        b.catalog_item_id as catalogItemId,c.code as catalogCode,c.base_unit as baseUnit,p.policy as el009LinePolicy
        FROM ${lineSource} LEFT JOIN inventory_catalog c ON c.id=b.catalog_item_id LEFT JOIN el009_line_policy p ON p.line_id=b.id WHERE ${amended?'s.order_id':'b.bom_revision_id'}=? ORDER BY b.section,b.item_name,b.bom_revision_id`).bind(amended?order.id:order.bomRevisionId)
        .all<{ id: string; bomRevisionId:string; section: string; itemName: string; itemCode: string; quantity: string; unit: string;segmentRevisionNo:number|null;segmentAccepted:number|null;segmentPacked:number|null;notes:string;catalogItemId:string;catalogCode:string;baseUnit:string;el009LinePolicy:string }>(),
      d1.prepare(`SELECT COALESCE(SUM(total_count), 0) as processed,
        COALESCE(SUM(accepted_count + repaired_count), 0) as accepted,
        COALESCE(SUM(scrap_count), 0) as scrap FROM workflow_records
        WHERE form_type = 'production' AND work_order_code = ? AND COALESCE(result,'') <> 'cancelled'`).bind(order.orderCode)
        .first<{ processed: number; accepted: number; scrap: number }>(),
      d1.prepare(`SELECT COALESCE(SUM(b.packed_qty), 0) as packed,
        COALESCE(SUM(b.scrap_qty), 0) as scrap FROM packaging_batches b
        JOIN workflow_records w ON w.id = b.source_workflow_record_id WHERE w.work_order_code = ? AND COALESCE(w.result,'') <> 'cancelled'`).bind(order.orderCode)
        .first<{ packed: number; scrap: number }>(),
      d1.prepare(`SELECT c.bom_line_id as bomLineId, MAX(c.item_name) as itemName,
        MIN(c.unit) as minUnit, MAX(c.unit) as unit, COALESCE(SUM(c.quantity), 0) as actualQty
        FROM packaging_consumptions c JOIN packaging_batches b ON b.id = c.packaging_batch_id
        JOIN workflow_records w ON w.id = b.source_workflow_record_id
        WHERE w.work_order_code = ? AND COALESCE(w.result,'') <> 'cancelled' GROUP BY c.bom_line_id`).bind(order.orderCode)
        .all<{ bomLineId: string; itemName: string; minUnit:string; unit: string; actualQty: number }>(),
      hasCartonSchema?d1.prepare(`SELECT l.id as bomLineId,SUM(b.packed_qty) as omittedQty FROM packaging_batches b
        JOIN workflow_records w ON w.id=b.source_workflow_record_id JOIN bom_lines l ON l.bom_revision_id=b.bom_revision_id
        WHERE w.work_order_code IN (?,?) AND COALESCE(w.result,'')<>'cancelled' AND NOT (${packagingStandardApplies('b','l')})
        ${amended?`AND EXISTS(SELECT 1 FROM bom_order_revision_segments s WHERE s.order_id=? AND s.revision_id=l.bom_revision_id
          AND (s.unchanged OR w.bom_revision_id=s.revision_id OR (s.accepts_legacy AND COALESCE(w.bom_revision_id,'')='')))`:''}
        GROUP BY l.id`).bind(...(amended?[order.id,order.orderCode,order.id]:[order.orderCode,order.orderCode])).all<{bomLineId:string;omittedQty:number}>():{results:[]},
    ]);
    const assemblyLines = bomLines.results.filter(line => stageFor(line) === "assembly").map(line => ({
      ...line,
      actualTargetUnit: line.catalogItemId&&line.catalogCode&&line.baseUnit
        &&materialNeedQuantity({...line,itemCode:line.itemCode||line.catalogCode},{id:line.catalogItemId,code:line.catalogCode,baseUnit:line.baseUnit})!==null
        ?line.baseUnit:line.unit,
    }));
    const receiptActual = await readModuleReceiptVarianceActuals(d1, order, assemblyLines.map(line=>line.id), Boolean(amended));
    const receiptCandidates = new Set<string>(receiptActual.flatMap((row:{candidateIds:string[]})=>row.candidateIds));
    const assemblyActual = await readAssemblyVarianceRequestActuals(d1,order,receiptCandidates);
    const coexisting = assemblyActual.some((row:{bomLineId:string})=>receiptCandidates.has(row.bomLineId));
    const access = coexisting ? await sourceDocumentAccess(d1,user) : {request:false,receipt:false};
    const assemblyByLine = mergeAssemblyVarianceActuals(assemblyLines, assemblyActual, receiptActual, access);
    const packagingByLine = new Map(packagingActual.results.map((row) => [row.bomLineId, row]));
    const omittedByLine = new Map(packagingOmissions.results.map(row=>[row.bomLineId,row.omittedQty]));
    const el009Rows=bomLines.results.filter(line=>line.catalogCode?.toUpperCase()==='EL009'||line.itemCode?.toUpperCase()==='EL009');
    const policy=el009Rows.length?await d1.prepare("SELECT p.policy,c.applied_at as cutover FROM el009_order_policy p CROSS JOIN el009_policy_cutover c WHERE p.order_id=? AND c.id='owner-500-v1'").bind(order.id).first<{policy:string;cutover:string}>():null;
    const activities=el009Rows.length?await d1.prepare(`SELECT l.bom_line_id as lineId,a.created_at FROM assembly_consumptions a JOIN cleanroom_material_request_lines l ON l.id=a.request_line_id WHERE a.production_order_id=?
      UNION ALL SELECT c.bom_line_id as lineId,c.created_at FROM packaging_consumptions c JOIN packaging_batches b ON b.id=c.packaging_batch_id JOIN workflow_records w ON w.id=b.source_workflow_record_id WHERE w.work_order_code=? AND COALESCE(w.result,'')<>'cancelled'`).bind(order.id,order.orderCode).all<{lineId:string;created_at:string}>():{results:[]};
    const basisRevision=amended?"COALESCE(NULLIF(w.bom_revision_id,''),(SELECT s.revision_id FROM bom_order_revision_segments s WHERE s.order_code=w.work_order_code AND s.accepts_legacy=1))":"NULL";
    const bases=el009Rows.length?await d1.prepare(`SELECT 'assembly' as stage,${basisRevision} AS revisionId,w.created_at FROM workflow_records w WHERE w.form_type='production' AND w.work_order_code=? AND COALESCE(w.result,'')<>'cancelled' AND w.accepted_count+w.repaired_count>0
      UNION ALL SELECT 'packaging' as stage,${basisRevision} AS revisionId,b.created_at FROM packaging_batches b JOIN workflow_records w ON w.id=b.source_workflow_record_id WHERE w.work_order_code=? AND COALESCE(w.result,'')<>'cancelled' AND b.packed_qty>0`).bind(order.orderCode,order.orderCode).all<{stage:string;revisionId:string|null;created_at:string}>():{results:[]};
    const rows = bomLines.results.filter((line) => stageFor(line) !== "excluded").map((line) => {
      const stage = stageFor(line) as "assembly" | "packaging";
      const assembly = stage==="assembly" ? assemblyByLine.get(line.id) : undefined;
      const actual = stage==="assembly" ? assembly : packagingByLine.get(line.id);
      const basisQty = stage === "assembly" ? Number(line.segmentAccepted ?? production?.accepted ?? 0)
        : Math.max(0,Number(line.segmentPacked ?? packaging?.packed ?? 0)-(omittedByLine.get(line.id)??0));
      const isEl009=line.catalogCode?.toUpperCase()==='EL009'||line.itemCode?.toUpperCase()==='EL009';
      const verified=isEl009&&line.catalogCode?.toUpperCase()==='EL009'&&line.catalogItemId&&line.baseUnit?el009VarianceAmount({line:{...line,productName:order.productName},catalog:{id:line.catalogItemId,code:line.catalogCode,baseUnit:line.baseUnit},policy:policy?.policy,cutover:policy?.cutover,activity:[...activities.results.filter(a=>a.lineId===line.id),...bases.results.filter(a=>a.stage===stage&&(!amended||a.revisionId===line.bomRevisionId))]}):null;
      const unitMismatch=Boolean(actual&&(actual.unit!==line.baseUnit||actual.minUnit!==line.baseUnit));
      const catalog=line.catalogItemId&&line.catalogCode&&line.baseUnit?{id:line.catalogItemId,code:line.catalogCode,baseUnit:line.baseUnit}:null;
      const approvedQty=!isEl009&&catalog?materialNeedQuantity({...line,itemCode:line.itemCode||line.catalogCode},catalog):null;
      const parsedQuantity = isEl009?(verified?.valid&&!unitMismatch?{ok:true,value:verified.amount,error:''}:{ok:false,value:0,error:unitMismatch?'واحد مصرف واقعی با واحد انبار منطبق نیست.':verified?.reason||'هویت یا مبنای لیبل قابل اثبات نیست.'}):approvedQty!==null?{ok:true,value:approvedQty,error:''}:parseBomQuantity(line.quantity, line.unit || actual?.unit || "");
      const perUnitQty = parsedQuantity.ok ? parsedQuantity.value : 0;
      const quantityError = parsedQuantity.ok ? "" : parsedQuantity.error;
      const standardQty = parsedQuantity.ok ? rounded(perUnitQty * basisQty) : null;
      const actualQty = assembly?.actualUnknownReason||isEl009&&unitMismatch?null:rounded(Number(actual?.actualQty || 0)); const varianceQty = standardQty===null||actualQty===null?null:rounded(actualQty - standardQty);
      const variancePercent = standardQty!==null&&varianceQty!==null&&standardQty > 0 ? Math.round((varianceQty / standardQty) * 1000) / 10 : null;
      const status = assembly?.actualUnknownReason ? "unknown_actual" : !parsedQuantity.ok ? "unconfigured" : basisQty <= 0 ? "no_basis" : perUnitQty <= 0 ? "unconfigured" : actualQty === 0 && !assembly?.actualSources && (standardQty||0) > 0 ? "missing_actual" : (varianceQty||0) > 0.0001 ? "over" : (varianceQty||0) < -0.0001 ? "under" : "balanced";
      return { bomLineId: line.id, segmentRevisionNo:line.segmentRevisionNo, stage, section: line.section, itemName: line.itemName, itemCode: line.itemCode,
        bomQuantity: line.quantity, unit: (isEl009||approvedQty!==null&&catalog?line.baseUnit:line.unit) || actual?.unit || "واحد", quantityError, perUnitQty, basisQty,
        standardQty, actualQty, varianceQty, variancePercent, actualItemName: actual?.itemName || "", status,
        ...(assembly?.actualSources?{actualSources:assembly.actualSources,actualUnknownReason:assembly.actualUnknownReason}:{}) };
    });
    const excludedRows = bomLines.results.filter((line) => stageFor(line) === "excluded").map((line) => ({
      itemName: line.itemName, section: line.section, quantity: line.quantity, unit: line.unit,
      reason: "مصرف تزریق به دستور مونتاژ متصل نیست و در این گزارش محاسبه نمی‌شود.",
    }));
    const summary = {
      target: Number(order.targetCount), processed: Number(production?.processed || 0), accepted: Number(production?.accepted || 0),
      productionScrap: Number(production?.scrap || 0), packed: Number(packaging?.packed || 0), packagingScrap: Number(packaging?.scrap || 0),
      balanced: rows.filter((row) => row.status === "balanced").length, over: rows.filter((row) => row.status === "over").length,
      under: rows.filter((row) => row.status === "under" || row.status === "missing_actual").length,
      unconfigured: rows.filter((row) => row.status === "unconfigured").length,
      unknownActual: rows.filter((row) => row.status === "unknown_actual").length,
      noBasis: rows.filter((row) => row.status === "no_basis").length,
    };
    return Response.json({ orders: orders.results, ordersNextCursor:orders.nextCursor, selectedId, report: { order, rows, excludedRows, summary, generatedAt: new Date().toISOString() } }, {headers:{"Cache-Control":"private, no-store"}});
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED";
    return Response.json({ error: unauthorized ? "ابتدا وارد سامانه شوید." : "محاسبه انحراف مصرف انجام نشد." }, { status: unauthorized ? 401 : 500 });
  }
}
