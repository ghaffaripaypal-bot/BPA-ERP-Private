/** Keep this statement before mutations in the same D1 batch as the ledger entry. */
export function stockTransactionGuard(d1, itemId, warehouseId, quantity) {
  return d1.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM inventory_items WHERE id = ? AND warehouse_id = ? AND current_qty >= ?
  ) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(itemId, warehouseId, quantity);
}

export function isStockTransactionConflict(error) {
  return /STOCK_TRANSACTION_CONFLICT|COUNT_TRANSACTION_CONFLICT|PACKAGING_TRANSACTION_CONFLICT|PRODUCTION_RESERVATION|malformed JSON/i.test(error instanceof Error ? error.message : String(error));
}
