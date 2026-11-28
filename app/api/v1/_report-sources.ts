import type { Resource, ResourceReader } from "./_phase1";
import { resourcePredicate } from "./_source-policy";

export const stockSource: Resource = { table: "inventory_items", fields: [], scope: "warehouse:read", views: ["warehouse"], warehouses: ["warehouse_id"] };
export const movementSource: Resource = { table: "inventory_movements", fields: [], scope: "warehouse:read", views: ["warehouse"], warehouses: ["warehouse_id"] };
export const bomSource: Resource = { table: "bom_lines", fields: [], scope: "bom:read", views: ["bom"] };
export const manager = (user: ResourceReader) => user.site?.manager ??
  (user.userId === "usr-milad-zamani" || /مدیر تولید|مدیر کل|ادمین سیستم/.test(user.roleTitle));
export const reportRole = (user: ResourceReader) => manager(user) ||
  (user.site?.planner ?? /برنامه.?ریزی/.test(user.roleTitle)) || /سرپرست تولید/.test(user.roleTitle);

/** Build a complete authorized source cohort, never a paginated API response. */
export function sourceRows(resource: Resource, columns: string[], principal: ResourceReader, values: unknown[]) {
  if (typeof resource.table !== "string") throw new Error("REPORT_SOURCE_INVALID");
  const where = resourcePredicate(resource, principal, values);
  const fields = columns.map((column) => `${resource.expressions?.[column] ?? `r.${column}`} AS ${column}`).join(", ");
  return `SELECT ${fields} FROM ${resource.table} r WHERE ${where}`;
}
