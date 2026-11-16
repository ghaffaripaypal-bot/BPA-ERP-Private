// SQLite's JSON-path error includes the path. An invalid JSON document loses the guard's name.
const outboundStockConflictPath = 'WAREHOUSE_OUTBOUND_STOCK_CONFLICT';
export const outboundStockConflictSql = `json_extract('[]', '${outboundStockConflictPath}')`;
export const isOutboundStockConflict = error => error instanceof Error && error.message.includes(`bad JSON path: '${outboundStockConflictPath}'`);
const stockConflictSql = "json('STOCK_TRANSACTION_CONFLICT')";

/** Keep this statement before mutations in the same D1 batch as the ledger entry. */
export function stockTransactionGuard(d1, itemId, warehouseId, quantity, conflictSql = stockConflictSql) {
  return d1.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM inventory_items WHERE id = ? AND warehouse_id = ? AND current_qty >= ?
  ) THEN 1 ELSE ${conflictSql} END`).bind(itemId, warehouseId, quantity);
}

export function isStockTransactionConflict(error) {
  return /STOCK_TRANSACTION_CONFLICT|COUNT_TRANSACTION_CONFLICT|PACKAGING_TRANSACTION_CONFLICT|PRODUCTION_RESERVATION|malformed JSON/i.test(error instanceof Error ? error.message : String(error));
}

/** Validate the result inside the same atomic batch as the stock mutation.
 * Compare the delta to remaining headroom as well: MAX_SAFE + a fraction
 * can round back to MAX_SAFE before a sum-only range check sees it.
 */
export function stockResultGuard(d1, itemId, warehouseId, delta, conflictSql = stockConflictSql) {
  return d1.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM inventory_items WHERE id = ? AND warehouse_id = ?
      AND current_qty BETWEEN -9007199254740991 AND 9007199254740991
      AND ? BETWEEN -9007199254740991 AND 9007199254740991
      AND current_qty + ? BETWEEN -9007199254740991 AND 9007199254740991
      AND (? <= 0 OR ? <= 9007199254740991 - current_qty)
      AND (? >= 0 OR -? <= 9007199254740991 + current_qty)
  ) THEN 1 ELSE ${conflictSql} END`)
    .bind(itemId, warehouseId, delta, delta, delta, delta, delta, delta);
}
