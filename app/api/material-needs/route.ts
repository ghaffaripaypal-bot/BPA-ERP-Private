import {purchaseReadScope} from '../../../db/purchase-access';
import {decoratePurchaseSupply} from '../../lib/purchase-shortage-source.mjs';
import {canReadMonthlyPlan} from "../../lib/monthly-plan-policy.mjs";
import { getRuntimeD1 } from "../../../db/runtime-schema";
import { hasRolePermission, isProductionManager, isProductionPlanner, requireRolePermission, requireSessionUser } from "../../../db/auth";
import {productionSupplyProjection,reservationStock} from '../../lib/production-supply.mjs';
import {readInjectionMaterialEstimates} from '../../lib/injection-material-estimate.mjs';
import {maskUncertainSupply} from '../../lib/production-supply-summary.mjs';
import {readInjectionEligibility} from '../../lib/injection-mold-catalog.mjs';
import {permissionAllows} from '../../lib/access-policy.mjs';
import {injectionWorkflowScopes} from '../../lib/injection-workflow-policy.mjs';
import {warehouseStockViewScope} from '../../lib/warehouse-settings.mjs';
import {isFactoryManager} from '../../lib/system-access.mjs';

// A read projection for MRP. This does not grant access to production planning,
// warehouse movements, personnel, suppliers, notes, or document editing.
export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "material-needs", "view");
    const d1 = getRuntimeD1();
    const estimateRevision=await d1.prepare('SELECT (SELECT revision FROM production_supply_revision WHERE id=1) supply,(SELECT revision FROM operation_revision WHERE id=1) operation').first<{supply:number;operation:number}>();
    if(!Number.isInteger(estimateRevision?.supply)||!Number.isInteger(estimateRevision?.operation))throw Error('PRODUCTION_RESERVATION_CONFLICT');
    const parentPlanVisible = canReadMonthlyPlan(user);
    const managesOrders=parentPlanVisible&&isProductionPlanner(user);
    const bomColumns = await d1.prepare("PRAGMA table_info(bom_lines)").all<{name:string}>();
    const catalogColumn = bomColumns.results.some(column=>column.name==='catalog_item_id') ? 'catalog_item_id' : "''";
    const manager = isProductionManager(user) || user.roleTitle.includes("سرپرست انبارها");
    const stockScope = warehouseStockViewScope(user, manager || isFactoryManager(user));
    const [plans, products, revisions, lines, items, catalog] = await Promise.all([
      parentPlanVisible ? d1.prepare(`SELECT id,plan_code AS planCode,product_name AS productName,target_count AS targetCount,status,plan_month AS planMonth
        FROM production_plans p WHERE status='active' OR EXISTS(
          SELECT 1 FROM production_orders o WHERE o.plan_id=p.id AND o.status='released'
        ) ORDER BY plan_code,id`).all<{id:string;planMonth:string;status:string}>() : Promise.resolve({results:[]}),
      d1.prepare(`SELECT id,code,name,family,variant,bom_status AS bomStatus,is_active AS isActive
        FROM products ORDER BY code,id`).all(),
      d1.prepare(`SELECT id,product_id AS productId,revision_no AS revisionNo,status
        FROM bom_revisions ORDER BY product_id,revision_no DESC`).all(),
      d1.prepare(`SELECT id,bom_revision_id AS bomRevisionId,section,item_name AS itemName,
        item_code AS itemCode,${catalogColumn} AS catalogItemId,quantity,unit FROM bom_lines ORDER BY id`).all(),
      d1.prepare(`SELECT i.id,i.warehouse_id AS warehouseId,i.catalog_item_id AS catalogItemId,
        i.item_name AS itemName,i.unit,i.lot_number AS lotNumber,i.current_qty AS currentQty,w.code AS warehouseCode,w.name AS warehouseName
        FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE w.is_active=1 AND ${stockScope.sql}
        ORDER BY i.id`).bind(...stockScope.args).all<{id:string;warehouseId:string;catalogItemId:string;itemName:string;unit:string;lotNumber:string;currentQty:number;warehouseCode:string;warehouseName:string}>(),
      d1.prepare(`SELECT id,code,name,category,base_unit AS baseUnit,is_active AS isActive
        FROM inventory_catalog ORDER BY code,id`).all<{id:string;code:string;name:string;category:string;baseUnit:string;isActive:number}>(),
    ]);
    const issuedOrders = parentPlanVisible ? [] : (await d1.prepare(`SELECT id,order_code AS orderCode,product_name AS productName,bom_revision_id AS bomRevisionId,bom_revision_no AS bomRevisionNo,target_count AS targetCount,status
      FROM production_orders WHERE status='released' ORDER BY created_at DESC,id`).all()).results;
    // The material-needs view permission grants aggregate factory shortage,
    // not the underlying rows or movement access of other warehouses.
    const completeStockScope=true;
    const canDraftInjection=permissionAllows(user,'injection-plan','record')&&permissionAllows(user,injectionWorkflowScopes.shortage)&&
      completeStockScope;
    const supplyProjection=await productionSupplyProjection(d1,{stockScope:'all-active'});
    const injectionEligibility=await readInjectionEligibility(d1);
    const injectionMaterialEstimates=await readInjectionMaterialEstimates(d1,supplyProjection,injectionEligibility,reservationStock);
    const purchaseOrders=await decoratePurchaseSupply(d1,supplyProjection.orders,await purchaseReadScope(user,'p'));
    const estimateAfter=await d1.prepare('SELECT (SELECT revision FROM production_supply_revision WHERE id=1) supply,(SELECT revision FROM operation_revision WHERE id=1) operation').first<{supply:number;operation:number}>();
    if(estimateRevision?.supply!==estimateAfter?.supply||estimateRevision?.operation!==estimateAfter?.operation)throw Error('PRODUCTION_RESERVATION_CONFLICT');
    const authorizedPlanMonths = new Map(plans.results.map(plan=>[plan.id,plan.planMonth]));
    return Response.json({ parentPlanVisible,actorId:user.id, issuedOrders,injectionMaterialEstimates,supplyOrders:purchaseOrders.map(({allocations,dueDate,manualPriority,priorityRevision,...row}:any)=>({...row,...(parentPlanVisible?{dueDate,manualPriority,priorityRevision,planMonth:authorizedPlanMonths.get(row.planId)}:{}),lines:row.lines.map((line:any)=>({...maskUncertainSupply(line,!completeStockScope||row.unresolvedPreproduction),injection:injectionEligibility.get(line.catalogItemId)||{status:'unmapped',molds:[],reason:'هویت کاتالوگ قطعه پیدا نشد.'}}))})),supplyIssues:supplyProjection.issues,canReserve:false,canCancelOrder:managesOrders&&await hasRolePermission(user,'work-orders','record')&&await hasRolePermission(user,'work-orders','delete'),canEditPriority:managesOrders&&await hasRolePermission(user,'work-orders','edit'),canDraftInjection, plans: plans.results.filter(plan=>plan.status==="active"), products: products.results, revisions: revisions.results,
      lines: lines.results, items: items.results.map(({id,warehouseId,catalogItemId,itemName,unit,lotNumber,currentQty})=>({id,warehouseId,catalogItemId,itemName,unit,lotNumber,currentQty})),
      completeStockScope,
      catalogItems: catalog.results.map(row => ({...row,
        onHandQty:items.results.filter(item=>item.catalogItemId===row.id&&item.warehouseCode!=='WH-FP').reduce((sum,item)=>sum+Number(item.currentQty||0),0),
      })), stockScope: "aggregate-active-warehouses-excluding-finished-goods",
      }, {headers: {"Cache-Control":"private, no-store"}});
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const message=error instanceof Error?error.message:"دریافت اطلاعات کسری مواد انجام نشد.";
    if(message==='PRODUCTION_RESERVATION_CONFLICT')return Response.json({error:'موجودی یا اولویت‌ها تغییر کرده‌اند. کسری مواد را تازه کنید.'},{status:409});
    return Response.json({error:message==="ROLE_PERMISSION_DENIED"?"دسترسی مشاهده کسری مواد برای شما فعال نیست.":message},
      {status:message==="AUTH_REQUIRED"?401:message==="ROLE_PERMISSION_DENIED"?403:500});
  }
}
