import {canReadMonthlyPlan} from "../../lib/monthly-plan-policy.mjs";
import { getD1 } from "../../../db";
import { AuthUser, isProductionManager, requireSessionUser } from "../../../db/auth";
import { parseBomQuantity } from "../../lib/bom-quantity.mjs";
import { isFactoryManager } from "../../lib/system-access.mjs";
import { permissionAllows } from "../../lib/access-policy.mjs";
import { existingWarehouseReadIds } from '../../lib/warehouse-settings.mjs';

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

    const [bomLines, production, assemblyActual, packaging, packagingActual] = await Promise.all([
      d1.prepare(`SELECT id, section, item_name as itemName, item_code as itemCode, quantity, unit
        FROM bom_lines WHERE bom_revision_id = ? ORDER BY section, item_name`).bind(order.bomRevisionId)
        .all<{ id: string; section: string; itemName: string; itemCode: string; quantity: string; unit: string }>(),
      d1.prepare(`SELECT COALESCE(SUM(total_count), 0) as processed,
        COALESCE(SUM(accepted_count + repaired_count), 0) as accepted,
        COALESCE(SUM(scrap_count), 0) as scrap FROM workflow_records
        WHERE form_type = 'production' AND work_order_code = ? AND COALESCE(result,'') <> 'cancelled'`).bind(order.orderCode)
        .first<{ processed: number; accepted: number; scrap: number }>(),
      d1.prepare(`SELECT l.bom_line_id as bomLineId, MAX(a.item_name) as itemName,
        MAX(a.unit) as unit, COALESCE(SUM(a.quantity), 0) as actualQty
        FROM assembly_consumptions a JOIN cleanroom_material_request_lines l ON l.id = a.request_line_id
        WHERE a.production_order_id = ? GROUP BY l.bom_line_id`).bind(order.id)
        .all<{ bomLineId: string; itemName: string; unit: string; actualQty: number }>(),
      d1.prepare(`SELECT COALESCE(SUM(b.packed_qty), 0) as packed,
        COALESCE(SUM(b.scrap_qty), 0) as scrap FROM packaging_batches b
        JOIN workflow_records w ON w.id = b.source_workflow_record_id WHERE w.work_order_code = ? AND COALESCE(w.result,'') <> 'cancelled'`).bind(order.orderCode)
        .first<{ packed: number; scrap: number }>(),
      d1.prepare(`SELECT c.bom_line_id as bomLineId, MAX(c.item_name) as itemName,
        MAX(c.unit) as unit, COALESCE(SUM(c.quantity), 0) as actualQty
        FROM packaging_consumptions c JOIN packaging_batches b ON b.id = c.packaging_batch_id
        JOIN workflow_records w ON w.id = b.source_workflow_record_id
        WHERE w.work_order_code = ? AND COALESCE(w.result,'') <> 'cancelled' GROUP BY c.bom_line_id`).bind(order.orderCode)
        .all<{ bomLineId: string; itemName: string; unit: string; actualQty: number }>(),
    ]);
    const assemblyByLine = new Map(assemblyActual.results.map((row) => [row.bomLineId, row]));
    const packagingByLine = new Map(packagingActual.results.map((row) => [row.bomLineId, row]));
    const rows = bomLines.results.filter((line) => stageFor(line) !== "excluded").map((line) => {
      const stage = stageFor(line) as "assembly" | "packaging";
      const actual = (stage === "assembly" ? assemblyByLine : packagingByLine).get(line.id);
      const basisQty = stage === "assembly" ? Number(production?.accepted || 0) : Number(packaging?.packed || 0);
      const parsedQuantity = parseBomQuantity(line.quantity, line.unit || actual?.unit || "");
      const perUnitQty = parsedQuantity.ok ? parsedQuantity.value : 0;
      const quantityError = parsedQuantity.ok ? "" : parsedQuantity.error;
      const standardQty = rounded(perUnitQty * basisQty);
      const actualQty = rounded(Number(actual?.actualQty || 0)); const varianceQty = rounded(actualQty - standardQty);
      const variancePercent = standardQty > 0 ? Math.round((varianceQty / standardQty) * 1000) / 10 : null;
      const status = basisQty <= 0 ? "no_basis" : perUnitQty <= 0 ? "unconfigured" : actualQty === 0 && standardQty > 0 ? "missing_actual" : varianceQty > 0.0001 ? "over" : varianceQty < -0.0001 ? "under" : "balanced";
      return { bomLineId: line.id, stage, section: line.section, itemName: line.itemName, itemCode: line.itemCode,
        bomQuantity: line.quantity, unit: line.unit || actual?.unit || "واحد", quantityError, perUnitQty, basisQty,
        standardQty, actualQty, varianceQty, variancePercent, actualItemName: actual?.itemName || "", status };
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
      noBasis: rows.filter((row) => row.status === "no_basis").length,
    };
    return Response.json({ orders: orders.results, ordersNextCursor:orders.nextCursor, selectedId, report: { order, rows, excludedRows, summary, generatedAt: new Date().toISOString() } });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED";
    return Response.json({ error: unauthorized ? "ابتدا وارد سامانه شوید." : "محاسبه انحراف مصرف انجام نشد." }, { status: unauthorized ? 401 : 500 });
  }
}
