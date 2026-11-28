import { activeModuleRecordSql } from '../../lib/module-cancellation-state.mjs';
import { canReadMonthlyPlan } from "../../lib/monthly-plan-policy.mjs";
import { purchaseStageScopes } from "../../lib/access-policy.mjs";
import { materialsKeeperRole } from "../../lib/jk4-access-names.mjs";
import { injectionPublishedPlanFilter } from "../../lib/injection-workflow-policy.mjs";
import type { Resource, ResourceReader } from "./_phase1";
import { manager } from "./_report-sources";

const planner = (user: ResourceReader) => manager(user) || (user.site?.planner ?? /برنامه.?ریزی/.test(user.roleTitle));

/** Keep the bearer API's own lifecycle projection and apply explicit stage grants. */
function purchaseScope(user: ResourceReader, values: unknown[], alias: "r" | "pr" = "r") {
  if (user.site) {
    const site = user.site.purchase?.[alias];
    if (!site) return "0 = 1";
    values.push(...site.args);
    return site.sql;
  }
  values.push(user.userId,user.roleTitle);
  const manages = `EXISTS (SELECT 1 FROM role_permissions pm WHERE pm.role_title = ? AND pm.view_id = 'purchase'
    AND pm.can_view = 1 AND (pm.can_edit = 1 OR pm.can_approve = 1))`;
  const stage=(name:keyof typeof purchaseStageScopes)=>{
    values.push(user.userId,purchaseStageScopes[name],user.roleTitle,purchaseStageScopes[name]);
    return `COALESCE((SELECT p.can_view FROM user_permission_overrides p WHERE p.user_id=? AND p.view_id=?),(SELECT r.can_view FROM role_permissions r WHERE r.role_title=? AND r.view_id=?),0)=1`;
  };
  const decision=stage('decision'),buy=stage('buy'),receive=stage('receive');
  values.push(user.userId);
  return `(COALESCE((SELECT p.can_view FROM user_permission_overrides p WHERE p.user_id=? AND p.view_id='purchase'),1)=1
    AND CASE WHEN ${manages} OR ${decision} THEN 1
      WHEN ${buy} THEN ${alias}.status IN ('approved','purchased','received')
      WHEN ${receive} THEN ${alias}.status IN ('purchased','received')
      ELSE ${alias}.requested_by_user_id=? END)`;
}

function purchaseProjection(row: Record<string, unknown>) {
  let source: unknown;
  try { source = JSON.parse(String(row.items)); } catch { source = null; }
  const valid = Array.isArray(source) && source.every((item) => item && typeof item === "object" && !Array.isArray(item));
  const scalarText = (value: unknown) => typeof value === "string" ? value : null;
  const items = valid ? (source as Record<string, unknown>[]).map((item) => ({
    itemName: scalarText(item.itemName), quantity: typeof item.quantity === "number" && Number.isFinite(item.quantity) ? item.quantity : null,
    unit: scalarText(item.unit), warehouseId: scalarText(item.warehouseId), supplierName: scalarText(item.supplierName),
  })) : null;
  return { ...row, items, itemsState: valid ? "source" : "invalid_source" };
}

const purchaseFields = ["id", "request_no", "status", "warehouse_id", "supplier_name", "priority", "items", "approved_at", "purchased_at", "received_at", "created_at"];
const purchase: Resource = { table: "purchase_requests", fields: purchaseFields, scope: "purchase:read", views: ["purchase"], rowScope: purchaseScope, project: purchaseProjection, filters: { status: "status", warehouseId: "warehouse_id", requestNo: "request_no" }, date: "created_at" };

export const purchaseHistory: Resource = {
  table: "purchase_request_history", fields: ["id", "purchase_request_id", "request_no", "action", "created_at"],
  scope: "purchase:read", views: ["purchase"], parentColumn: "purchase_request_id", date: "created_at",
  rowScope: (user, values) => `EXISTS (SELECT 1 FROM purchase_requests pr WHERE pr.id = r.purchase_request_id AND ${purchaseScope(user, values, "pr")})`,
};

export const phase2Resources: Record<string, Resource> = {
  "purchase-requests": purchase,
  // A read model of completed purchase requests, not a new receipt entity.
  "purchase-receipts": { ...purchase, date: "received_at", rowScope: (user, values) => `r.status = 'received' AND r.received_at <> '' AND ${purchaseScope(user, values)}` },
  "production-plans": {
    table: "production_plans", fields: ["id", "plan_code", "plan_batch_code", "plan_month", "product_name", "bom_revision_id", "bom_revision_no", "target_count", "start_date", "due_date", "lot_number", "priority", "status", "created_at"],
    scope: "production:read", views: ["plan"], allow: (_user, access) => canReadMonthlyPlan(access),
    filters: { status: "status", productName: "product_name", planCode: "plan_code", planMonth: "plan_month" }, date: "start_date",
  },
  "production-orders": {
    table: "production_orders", fields: ["id", "order_code", "plan_id", "plan_code", "product_name", "bom_revision_id", "bom_revision_no", "work_date", "lot_number", "target_count", "completed_date", "closed_at", "status", "created_at"],
    scope: "production:read", views: ["work-orders"], allow: (user) => planner(user) || /سرپرست تولید|کمک.?سرپرست تولید/.test(user.roleTitle),
    rowScope: (user, values) => { if (planner(user)) return "1 = 1"; values.push(user.displayName); return "r.responsible_name = ? AND r.status = 'released'"; },
    filters: { status: "status", planId: "plan_id", productName: "product_name", lotNumber: "lot_number" }, date: "work_date",
  },
  "workflow-records": {
    table: "workflow_records", fields: ["id", "form_type", "plan_id", "plan_code", "work_order_code", "product_name", "bom_revision_id", "bom_revision_no", "work_date", "shift", "module_name", "machine_code", "mold_code", "material_name", "color_name", "material_lot", "qc_stage", "planned_count", "total_count", "accepted_count", "repaired_count", "scrap_count", "rejected_count", "result", "created_at"],
    scope: "production:read", views: ["forms"],
    rowScope: (user, values) => {
      if (user.site) {
        const types = user.site.workflowTypes;
        if (types === null) return "1 = 1";
        if (!types.length) return "0 = 1";
        values.push(...types);
        return `r.form_type IN (${types.map(() => '?').join(',')})`;
      }
      if (manager(user)) return "1 = 1";
      if (/تزریق/.test(user.roleTitle)) { values.push("injection"); return "r.form_type = ?"; }
      if (/QC/.test(user.roleTitle)) return "0 = 1";
      values.push("production"); return "r.form_type = ?";
    },
    filters: { formType: "form_type", planId: "plan_id", planCode: "plan_code", productName: "product_name", workOrderCode: "work_order_code", machineCode: "machine_code" }, date: "work_date",
  },
  "module-records": {
    table: "module_records", fields: ["id", "work_date", "shift", "module_name", "product_name", "activity_type", "activity_name", "work_order", "total_count", "healthy_count", "repaired_count", "repair_pending_count", "washing_count", "returned_count", "scrap_count", "actual_minutes", "downtime_minutes", "created_at"],
    scope: "production:read", views: ["module"], rowScope: ()=>activeModuleRecordSql('r.id'), filters: { productName: "product_name", moduleName: "module_name", workOrder: "work_order" }, date: "work_date",
  },
  "injection-weekly-plans": {
    table: "injection_weekly_plans", fields: ["id", "week_label", "plan_id", "product_name", "target_count", "machine_code", "replacement_mold_code", "replacement_target_count", "replacement_material_name", "replacement_color_name", "mold_code", "part_name", "start_date", "end_date", "material_name", "color_name", "status", "created_at", "updated_at"],
    scope: "production:read", views: ["injection-plan"], allow: (user) => !!user.site || manager(user) || user.userId === "usr-vahedi" || /تزریق/.test(user.roleTitle),
    rowScope: (user) => user.site && !user.site.seesInjectionPlanningQueue ? injectionPublishedPlanFilter : "1 = 1",
    filters: { status: "status", planId: "plan_id", machineCode: "machine_code", productName: "product_name" }, date: "start_date",
  },
  "injection-material-requests": {
    table: "injection_material_requests", fields: ["id", "request_no", "request_date", "machine_code", "mold_code", "part_name", "material_item_id", "material_name", "material_lot", "requested_kg", "approved_kg", "delivered_kg", "consumed_kg", "color_type", "color_name", "color_code", "color_weight_kg", "color_percent", "drying_temperature", "status", "approved_at", "delivered_at", "created_at"],
    scope: "production:read", views: ["forms"], filters: { status: "status", machineCode: "machine_code", materialLot: "material_lot" }, date: "request_date",
  },
  "packaging-batches": {
    table: "packaging_batches", fields: ["id", "batch_no", "source_release_id", "source_workflow_record_id", "source_inventory_item_id", "product_name", "bom_revision_id", "bom_revision_no", "source_lot", "final_lot", "packed_qty", "scrap_qty", "packaging_counter", "delivered_qty", "box_consumed_qty", "box_scrap_qty", "carton_consumed_qty", "carton_scrap_qty", "discrepancy_qty", "packaging_date", "status", "created_at"],
    scope: "production:read", views: ["packaging"], allow: (user) => manager(user) || user.roleTitle === materialsKeeperRole || /بسته‌بندی|QC|سرپرست انبارها/.test(user.roleTitle),
    rowScope: (user, values) => {
      if (manager(user) || user.roleTitle !== materialsKeeperRole) return "1 = 1";
      values.push(user.userId, user.userId);
      const historical = user.existingWarehouseReadIds ?? [];
      values.push(...historical);
      return `EXISTS (SELECT 1 FROM warehouses pw WHERE pw.is_active = 1 AND pw.code IN ('WH-PACK','PACKING')
        AND (pw.keeper_user_id = ? OR EXISTS (SELECT 1 FROM warehouse_user_access a
          WHERE a.warehouse_id = pw.id AND a.user_id = ? AND a.can_view = 1)
          ${historical.length ? `OR pw.id IN (${historical.map(()=>'?').join(',')})` : ''})
        AND (CASE WHEN r.source_release_id LIKE 'ready-stock:%'
          THEN EXISTS (SELECT 1 FROM inventory_items i WHERE i.id = r.source_inventory_item_id AND i.warehouse_id = pw.id)
          ELSE EXISTS (SELECT 1 FROM quality_releases q WHERE q.id = r.source_release_id AND q.target_warehouse_id = pw.id)
        END))`;
    },
    expressions: { status: "COALESCE((SELECT q.status FROM quality_releases q WHERE q.source_type = 'packaging' AND q.source_record_id = r.id LIMIT 1), r.status)" },
    filters: { status: "status", productName: "product_name", finalLot: "final_lot" }, date: "packaging_date",
  },
  "sterile-dispatches": {
    table: "sterile_dispatches", fields: ["id", "dispatch_no", "warehouse_id", "inventory_item_id", "item_name", "unit", "quantity", "lot_number", "dispatch_date", "dispatch_time", "destination_name", "waybill_no", "status", "created_at"],
    scope: "production:read", views: ["sterile-dispatch"], allow: (user) => user.userId !== "usr-yazdan" && user.username !== "yazdan", warehouses: ["warehouse_id"],
    rowScope: () => "EXISTS (SELECT 1 FROM warehouses fw WHERE fw.id = r.warehouse_id AND fw.code = 'WH-FIN' AND fw.is_active = 1)",
    filters: { status: "status", lotNumber: "lot_number" }, date: "dispatch_date",
  },
  "qc-inspections": {
    table: "qc_inspections", fields: ["id", "inspection_no", "template_id", "template_name", "stage", "source_release_id", "product_name", "lot_number", "supplier_name", "module_name", "part_name", "production_date", "batch_counter", "inspection_time", "received_qty", "sample_size", "accepted_qty", "rejected_qty", "result", "finalized_release", "inspected_at"],
    scope: "production:read", views: ["qc-inspections"], allow: (user) => manager(user) || /QC|سرپرست تولید/.test(user.roleTitle),
    filters: { stage: "stage", productName: "product_name", lotNumber: "lot_number", result: "result" }, date: "inspected_at",
  },
  nonconformities: {
    table: "quality_nonconformities", fields: ["id", "ncr_no", "inspection_id", "source_release_id", "product_name", "lot_number", "source_type", "unit", "rejected_qty", "status", "disposition", "due_date", "followup_release_id", "created_at", "updated_at", "closed_at"],
    scope: "production:read", views: ["nonconformities"], allow: (user) => manager(user) || /QC|سرپرست تولید|کمک.?سرپرست تولید|تزریق|انبار/.test(user.roleTitle),
    filters: { status: "status", productName: "product_name", lotNumber: "lot_number" }, date: "created_at",
  },
  "quality-releases": {
    table: "quality_releases", fields: ["id", "release_no", "source_type", "source_record_id", "target_warehouse_id", "item_name", "unit", "quantity", "lot_number", "status", "qc_at", "received_at", "created_at"],
    scope: "production:read", views: ["qc-inspections"],
    rowScope: (user, values) => {
      if (manager(user) || /QC|سرپرست انبارها/.test(user.roleTitle)) return "1 = 1";
      values.push(user.userId, user.userId);
      if (user.roleTitle !== materialsKeeperRole) {
        return "(r.created_by_user_id = ? OR EXISTS (SELECT 1 FROM warehouses qw WHERE qw.id = r.target_warehouse_id AND qw.keeper_user_id = ?))";
      }
      values.push(user.userId);
      const historical = user.existingWarehouseReadIds ?? [];
      values.push(...historical);
      return `(r.created_by_user_id = ? OR EXISTS (SELECT 1 FROM warehouses qw WHERE qw.id = r.target_warehouse_id AND qw.is_active = 1
        AND (qw.keeper_user_id = ? OR EXISTS (SELECT 1 FROM warehouse_user_access a
          WHERE a.warehouse_id = qw.id AND a.user_id = ? AND a.can_view = 1)
          ${historical.length ? `OR qw.id IN (${historical.map(()=>'?').join(',')})` : ''})))`;
    },
    filters: { status: "status", sourceType: "source_type", lotNumber: "lot_number", targetWarehouseId: "target_warehouse_id" }, date: "created_at",
  },
};
