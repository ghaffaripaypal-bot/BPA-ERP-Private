/** The additive marker table is absent on pre-migration stock data. */
export async function hasInjectionReturnStockOrigins(db) {
  return Boolean(await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_return_stock_origins'").first());
}

export function ordinaryInventoryOriginSql(installed) {
  return installed
    ? 'NOT EXISTS(SELECT 1 FROM injection_return_stock_origins origin WHERE origin.item_id=inventory_items.id)'
    : '1';
}

export async function isUnknownInjectionReturnStock(db, installed, itemId) {
  return installed && Boolean(await db.prepare('SELECT 1 FROM injection_return_stock_origins WHERE item_id=?').bind(itemId).first());
}

export function injectionReturnStockOriginGuards(db, installed, itemId, unknown = false) {
  if (!installed) return [];
  return [db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_return_stock_origins WHERE item_id=?)=?
    THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(itemId, unknown ? 1 : 0)];
}
