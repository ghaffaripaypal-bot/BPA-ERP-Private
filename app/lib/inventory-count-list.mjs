export const OPEN_INVENTORY_COUNT_STATUSES = Object.freeze(['draft', 'returned', 'submitted']);

export function inventoryCountListSelectSql(countFields, placeholders) {
  return `${countFields} WHERE c.warehouse_id IN (${placeholders})
    AND (
      c.status IN ('draft','returned','submitted')
      OR c.id IN (
        SELECT id FROM inventory_counts
        WHERE warehouse_id IN (${placeholders})
        ORDER BY updated_at DESC
        LIMIT 100
      )
    )
    ORDER BY c.updated_at DESC`;
}
