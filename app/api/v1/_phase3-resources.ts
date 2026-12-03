import { paddedDateSql } from "../../lib/production-period.mjs";
import { version } from "../../../package.json";
import type { Resource } from "./_phase1";
import { phase2Resources as source } from "./_phase2-resources";
import { reportRole, sourceRows, stockSource } from "./_report-sources";
import { consumptionReport } from "./_phase3-consumption";
import { traceReport } from "./_phase3-trace";

const categories = ["machine", "mold", "material", "color", "unit", "department", "product_variant", "scrap_reason"];
const operationalViews = ["dashboard", "ppc", "module", "plan", "work-orders", "production-dossier", "progress", "injection-plan", "qc-inspections", "nonconformities", "bom", "master-definitions", "material-needs", "warehouse", "inventory-counts", "cleanroom-requests", "packaging", "sterile-dispatch", "transfer", "purchase", "forms", "reports", "monthly-closing", "consumption-variance", "lot-traceability", "performance", "shift-definitions"];

export const phase3Resources: Record<string, Resource> = {
  "reports/summary": {
    scope: "reports:read", views: ["reports"], allow: reportRole,
    sources: [source["workflow-records"], stockSource, source["purchase-requests"]],
    fields: ["id", "workflow_records", "stock_rows", "purchase_requests"],
    table: (user, values) => {
      const workflows = sourceRows(source["workflow-records"], ["id"], user, values);
      const stocks = sourceRows(stockSource, ["id"], user, values);
      const requests = sourceRows(source["purchase-requests"], ["id"], user, values);
      return `(SELECT 'summary' AS id, (SELECT COUNT(*) FROM (${workflows})) AS workflow_records,
        (SELECT COUNT(*) FROM (${stocks})) AS stock_rows, (SELECT COUNT(*) FROM (${requests})) AS purchase_requests)`;
    },
  },
  "reports/production": {
    scope: "reports:read", views: ["reports"], allow: reportRole, sources: [source["workflow-records"]],
    fields: ["id", "work_date", "product_name", "form_type", "module_name", "record_count", "total_count", "accepted_count", "repaired_count", "scrap_count", "rejected_count"],
    filters: { productName: "product_name", formType: "form_type", moduleName: "module_name" }, date: "work_date",
    table: (user, values) => {
      const rows = sourceRows(source["workflow-records"], ["work_date", "product_name", "form_type", "module_name", "total_count", "accepted_count", "repaired_count", "scrap_count", "rejected_count", "result"], user, values);
      // The public API returns the original date spelling. The ERP date window
      // compares both calendars using a padded day, including legacy Persian digits.
      const day = user.site ? paddedDateSql('work_date') : 'substr(work_date,1,10)';
      return `(WITH dated AS MATERIALIZED (
        SELECT ${day} AS report_day, * FROM (${rows}) WHERE COALESCE(result,'') <> 'cancelled'
      ) SELECT hex(report_day) || ':' || hex(product_name) || ':' || hex(form_type) || ':' || hex(module_name) AS id,
        report_day AS work_date, product_name, form_type, module_name, COUNT(*) AS record_count, SUM(total_count) AS total_count,
        SUM(accepted_count) AS accepted_count, SUM(repaired_count) AS repaired_count, SUM(scrap_count) AS scrap_count, SUM(rejected_count) AS rejected_count
        FROM dated GROUP BY report_day, product_name, form_type, module_name)`;
    },
  },
  "reports/inventory": {
    scope: "reports:read", views: ["reports"], allow: reportRole, sources: [stockSource],
    fields: ["id", "warehouse_id", "catalog_item_id", "item_name", "unit", "on_hand_qty", "lot_count", "item_rows"],
    filters: { warehouseId: "warehouse_id", catalogItemId: "catalog_item_id", itemName: "item_name", unit: "unit" },
    table: (user, values) => {
      const rows = sourceRows(stockSource, ["warehouse_id", "catalog_item_id", "item_name", "unit", "lot_number", "current_qty"], user, values);
      return `(SELECT hex(warehouse_id) || ':' || hex(catalog_item_id) || ':' || hex(item_name) || ':' || hex(unit) AS id,
        warehouse_id, catalog_item_id, item_name, unit, SUM(current_qty) AS on_hand_qty, COUNT(DISTINCT lot_number) AS lot_count, COUNT(*) AS item_rows
        FROM (${rows}) GROUP BY warehouse_id, catalog_item_id, item_name, unit)`;
    },
  },
  "reports/purchases": {
    scope: "reports:read", views: ["reports"], allow: reportRole, sources: [source["purchase-requests"]],
    fields: ["id", "work_date", "warehouse_id", "status", "request_count"], filters: { status: "status", warehouseId: "warehouse_id" }, date: "work_date",
    table: (user, values) => {
      const rows = sourceRows(source["purchase-requests"], ["created_at", "warehouse_id", "status"], user, values);
      return `(SELECT hex(substr(created_at,1,10)) || ':' || hex(warehouse_id) || ':' || hex(status) AS id,
        substr(created_at,1,10) AS work_date, warehouse_id, status, COUNT(*) AS request_count
        FROM (${rows}) GROUP BY substr(created_at,1,10), warehouse_id, status)`;
    },
  },
  "reports/consumption-variance": consumptionReport,
  "reports/lot-traceability": traceReport,
  "settings/general": {
    scope: "settings:read", views: ["admin"],
    fields: ["id", "service", "api_version", "app_version", "locale", "time_zone", "direction", "font"],
    // There is no general-settings DB table in this checkout. Expose only
    // the public code metadata; never read env or a generic settings blob.
    table: (_user, values) => {
      values.push("general", "BPA ERP", "v1", version, "fa-IR", "Asia/Tehran", "rtl", "BPA-Vazir");
      return "(SELECT ? AS id, ? AS service, ? AS api_version, ? AS app_version, ? AS locale, ? AS time_zone, ? AS direction, ? AS font)";
    },
  },
  "settings/master-definitions": {
    table: "master_definitions", scope: "settings:read", views: ["master-definitions"],
    fields: ["id", "category", "code", "name", "sort_order", "is_active", "created_at", "updated_at"],
    filters: { category: "category", isActive: "is_active" },
    rowScope: (_user, values) => { values.push(...categories); return `r.category IN (${categories.map(() => "?").join(",")})`; },
  },
  "settings/shifts": {
    table: "work_shifts", scope: "settings:read", views: ["shift-definitions"],
    fields: ["id", "code", "name", "start_time", "end_time", "break_minutes", "is_active", "created_at", "updated_at"], filters: { isActive: "is_active" },
  },
  "settings/roles": {
    table: "role_permissions", scope: "settings:read", views: ["admin"],
    fields: ["id", "role_title", "view_id", "can_view", "can_record", "can_edit", "can_approve"],
    filters: { roleTitle: "role_title", viewId: "view_id" },
    rowScope: (_user, values) => { values.push(...operationalViews); return `r.view_id IN (${operationalViews.map(() => "?").join(",")})`; },
  },
};
