import type { Resource, ResourceReader } from "./_phase1";

export function managesWarehouses(principal: ResourceReader) {
  return principal.site?.managesWarehouses ??
    (principal.userId === "usr-milad-zamani" || /مدیر تولید|مدیر کل|ادمین سیستم|سرپرست انبارها/.test(principal.roleTitle));
}

function warehouseClause(column: string, principal: ResourceReader, values: unknown[]) {
  values.push(principal.userId, principal.userId);
  const historical = principal.existingWarehouseReadIds ?? [];
  values.push(...historical);
  return `EXISTS (SELECT 1 FROM warehouses aw WHERE aw.id = ${column} AND
    (aw.keeper_user_id = ? OR EXISTS (SELECT 1 FROM warehouse_user_access aa
      WHERE aa.warehouse_id = aw.id AND aa.user_id = ? AND aa.can_view = 1)
      ${historical.length ? `OR aw.id IN (${historical.map(()=>'?').join(',')})` : ''}))`;
}

/** The same predicate is used by entity reads and all report source cohorts. */
export function resourcePredicate(resource: Resource, principal: ResourceReader, values: unknown[]) {
  const clauses: string[] = [];
  if (resource.rowScope) clauses.push(`(${resource.rowScope(principal, values)})`);
  if (!managesWarehouses(principal)) {
    for (const column of resource.warehouses ?? []) clauses.push(warehouseClause(`r.${column}`, principal, values));
    if (resource.catalog) clauses.push(`EXISTS (SELECT 1 FROM inventory_items ai WHERE ai.catalog_item_id = r.id AND ${warehouseClause("ai.warehouse_id", principal, values)})`);
  }
  return clauses.length ? clauses.join(" AND ") : "1 = 1";
}
