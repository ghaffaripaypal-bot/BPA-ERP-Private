import {requiredBomQty} from "../../lib/bom-quantity.mjs";
import {canReadMonthlyPlan} from "../../lib/monthly-plan-policy.mjs";
import {progressFilter} from '../../lib/management-report-filters.mjs';
import {getD1} from "../../../db";
import {hasRolePermission,requireSessionUser} from "../../../db/auth";
import {todayInTehran} from '../../lib/factory-integrity.mjs';

// Read only. Supply is per BOM component/unit, never summed with finished goods.
export async function GET(request:Request) {
  try {
    const user=await requireSessionUser(request);
    if(!await hasRolePermission(user,'ppc','view') && !await hasRolePermission(user,'reports','view')&&!await hasRolePermission(user,'progress','view'))return Response.json({error:'مجوز گزارش پیشرفت ندارید.'},{status:403});
    const d1=getD1();
    if(new URL(request.url).searchParams.get('summary')==='plans'){
      if(!canReadMonthlyPlan(user))return Response.json({error:'دسترسی برنامه ماهانه فعال نیست.'},{status:403});
      const totals=await d1.prepare(`SELECT p.id AS planId,COALESCE(SUM(w.accepted_count+w.repaired_count),0) AS completed,
        COALESCE(SUM(w.scrap_count),0) AS scrap,
        COALESCE(SUM(CASE WHEN w.work_date=? THEN w.accepted_count+w.repaired_count ELSE 0 END),0) AS todayCompleted
        FROM production_plans p LEFT JOIN workflow_records w ON w.plan_id=p.id AND w.form_type='production' AND w.result<>'cancelled'
        GROUP BY p.id`).bind(todayInTehran()).all();
      return Response.json({planTotals:totals.results,basis:'ثبت تولید روزانهٔ متصل به شناسهٔ برنامه؛ همهٔ سوابق، مستقل از صفحه‌بندی'});
    }
    let filter,orderFilter;
    try{filter=progressFilter(new URL(request.url).searchParams);orderFilter=progressFilter(new URL(request.url).searchParams,'o.');}
    catch(error){return Response.json({error:error instanceof Error?error.message:'بازه معتبر نیست.'},{status:400});}
    const orders=await d1.prepare(`SELECT o.id,o.order_code as orderCode,${canReadMonthlyPlan(user)?"o.plan_code":"''"} as planCode,${canReadMonthlyPlan(user)?"o.plan_id":"''"} as planId,o.product_name as productName,
      o.target_count as plannedQty,o.status,o.work_date as workDate,o.responsible_name as responsibleName,
      COALESCE((SELECT SUM(w.total_count) FROM workflow_records w WHERE w.form_type='production' AND w.result<>'cancelled' AND w.work_order_code=o.order_code),0) as producedQty,
      MAX(o.created_at,COALESCE((SELECT MAX(w.created_at) FROM workflow_records w WHERE w.form_type='production' AND w.result<>'cancelled' AND w.work_order_code=o.order_code),''),
        COALESCE((SELECT MAX(h.created_at) FROM cleanroom_material_request_history h JOIN cleanroom_material_requests r ON r.id=h.request_id WHERE r.production_order_id=o.id),'')) as lastActivity
      FROM production_orders o${orderFilter.where} ORDER BY o.created_at DESC,o.id LIMIT 200`).bind(...orderFilter.args).all();
    const components=await d1.prepare(`SELECT o.id as orderId,b.id as bomLineId,b.item_name as partName,b.item_code as partCode,b.section as moduleName,b.unit,b.quantity as perProductQty,CASE WHEN s.unchanged=0 THEN (SELECT r.revision_no FROM bom_revisions r WHERE r.id=s.revision_id) END AS segmentRevisionNo,
      CASE WHEN s.revision_id<>o.bom_revision_id THEN s.processed ELSE MAX(0,o.target_count-
        (SELECT COALESCE(SUM(prior.processed),0) FROM bom_order_segment_quantities prior WHERE prior.order_id=o.id AND prior.revision_id<>o.bom_revision_id)) END as segmentQty,
      COALESCE((SELECT SUM(l.delivered_qty) FROM cleanroom_material_request_lines l JOIN cleanroom_material_requests r ON r.id=l.request_id
        WHERE r.production_order_id=o.id AND r.status<>'cancelled' AND l.bom_line_id=b.id),0) as suppliedQty
      FROM production_orders o JOIN bom_order_segment_quantities s ON s.order_id=o.id JOIN bom_lines b ON b.bom_revision_id=s.revision_id
      WHERE o.id IN (SELECT id FROM production_orders${filter.where} ORDER BY created_at DESC,id LIMIT 200)`).bind(...filter.args).all<Record<string,unknown>>();
    const supply=await d1.prepare(`SELECT r.production_order_id as orderId,r.request_no as requestNo,r.status,w.keeper_name as responsibleName
      FROM cleanroom_material_requests r LEFT JOIN warehouses w ON w.id=r.cleanroom_warehouse_id WHERE r.status<>'cancelled' AND r.production_order_id<>''
      AND r.production_order_id IN (SELECT id FROM production_orders${filter.where} ORDER BY created_at DESC,id LIMIT 200) ORDER BY r.created_at DESC`).bind(...filter.args).all<Record<string,unknown>>();
    const unassigned=await d1.prepare(`SELECT r.id,r.request_no as requestNo,r.product_name as productName,r.status,l.item_name as partName,l.item_code as partCode,l.unit,l.requested_qty as requestedQty,l.delivered_qty as suppliedQty
      FROM cleanroom_material_requests r JOIN cleanroom_material_request_lines l ON l.request_id=r.id
      WHERE r.production_order_id='' AND r.status<>'cancelled' ORDER BY r.created_at DESC,r.id,l.id LIMIT 200`).all();
    const count=await d1.prepare(`SELECT COUNT(*) as total FROM production_orders${filter.where}`).bind(...filter.args).first<{total:number}>();
    const rows=orders.results.map((raw)=>{
      const row=raw as Record<string,unknown>,planned=Number(row.plannedQty),produced=Number(row.producedQty);
      return {...row,remainingQty:Math.max(0,planned-produced),productionPercent:planned>0?produced/planned*100:null,
        supplyRequests:supply.results.filter(s=>s.orderId===row.id),
        components:components.results.filter(c=>c.orderId===row.id).map(c=>{
          const required=requiredBomQty(c.perProductQty,c.unit,Number(c.segmentQty));
          return {...c,requiredQty:required,remainingQty:required==null?null:Math.max(0,required-Number(c.suppliedQty)),supplyPercent:required==null?null:Number(c.suppliedQty)/required*100};
        })};
    });
    return Response.json({orders:rows,unassigned:unassigned.results,totalOrders:count?.total || 0,limit:200});
  } catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return Response.json({error:e instanceof Error&&e.message==='AUTH_REQUIRED'?'ابتدا وارد شوید.':'دریافت گزارش پیشرفت انجام نشد.'},{status:e instanceof Error&&e.message==='AUTH_REQUIRED'?401:500});}
}
