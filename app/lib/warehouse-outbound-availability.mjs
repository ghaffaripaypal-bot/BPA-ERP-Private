const text = value => typeof value === 'string' && value.trim().length > 0;
const quantity = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const unknown = reason => ({
 status:'unknown', reason, physicalQty:null, pooledOnHandQty:null, pooledReservedQty:null,
 pooledAvailableQty:null, maxOutboundQty:null,
});

function uniqueIndex(rows, field) {
 const index = new Map();
 for (const row of rows) {
  const key = row[field];
  index.set(key, index.has(key) ? null : row);
 }
 return index;
}

function append(index, key, value) {
 const existing = index.get(key);
 if (existing) existing.push(value);
 else index.set(key, [value]);
}

// Exact equality of warehouse and name mirrors the outbound ledger's pool, including legacy rows.
const poolKey = row => JSON.stringify([row.warehouse_id, row.item_name]);

/** Index one complete raw snapshot once for every Lot in a warehouse listing. */
export function indexWarehouseOutboundAvailability({inventoryItems, reservations, catalog, allocations, complete} = {}) {
 if (complete !== true || ![inventoryItems,reservations,catalog,allocations].every(Array.isArray))
  return () => unknown('تصویر کامل موجودی و رزرو همان انبار در دسترس نیست.');

 const itemsById = uniqueIndex(inventoryItems, 'id');
 const catalogById = uniqueIndex(catalog, 'id'), catalogByName = uniqueIndex(catalog, 'name');
 const itemsByPool = new Map(), holdsByPool = new Map(), allocationsByHold = new Map();
 for (const item of inventoryItems) append(itemsByPool, poolKey(item), item);
 for (const hold of reservations) {
  if (hold.status === 'active') append(holdsByPool, poolKey(hold), hold);
 }
 for (const allocation of allocations) append(allocationsByHold, allocation.reservation_id, allocation);

 const productionHeld = new Map(), custodyHeld = new Map(), invalidTargets = new Set();
 const summaries = new Map();
 for (const [key, items] of itemsByPool) {
  const unit = items[0].unit;
  const holds = holdsByPool.get(key) || [];
  const resolved = row => {
   const catalogRow = row.catalog_item_id ? catalogById.get(row.catalog_item_id) : catalogByName.get(row.item_name);
   return text(unit) && catalogRow?.base_unit === unit;
  };
  let reason = '';
  if (!text(items[0].warehouse_id) || !text(items[0].item_name))
   reason = 'هویت انبار یا نام دقیق کالا روشن نیست.';
  else if (items.some(row => !text(row.id)) || new Set(items.map(row => row.id)).size !== items.length)
   reason = 'هویت ردیف‌های استخر موجودی مبهم است.';
  else if (!text(unit) || items.some(row => row.unit !== unit))
   reason = 'واحد استخر موجودی خالی یا چندگانه است.';
  else if (items.some(row => !resolved(row)))
   reason = 'هویت یا واحد مرجع کاتالوگ موجودی قابل حل نیست.';
  else if (items.some(row => !quantity(row.current_qty)) || holds.some(row => !quantity(row.quantity) || !quantity(row.fulfilled_qty)))
   reason = 'مقدار موجودی یا رزرو معتبر نیست.';
  else if (holds.some(row => !text(row.id)) || new Set(holds.map(row => row.id)).size !== holds.length)
   reason = 'هویت رزروهای فعال مبهم است.';
  else if (holds.some(row => !resolved(row)))
   reason = 'هویت یا واحد مرجع رزرو قابل حل نیست.';
  const onHand = items.reduce((sum,row) => sum + row.current_qty, 0);
  const reserved = holds.reduce((sum,row) => sum + Math.max(0, row.quantity - row.fulfilled_qty), 0);
  if (!reason && (!Number.isFinite(onHand) || !Number.isFinite(reserved)))
   reason = 'جمع موجودی یا رزرو از محدوده عدد معتبر خارج است.';
  summaries.set(key, {onHand, reserved, available:Math.max(0,onHand-reserved), reason});
 }

 // Production protects the sum of open allocations per Lot. Cleanroom custody
 // independently protects the full quantity of each active hold on its source Lot.
 for (const [key, holds] of holdsByPool) {
  const summary = summaries.get(key);
  for (const hold of holds) {
   for (const allocation of allocationsByHold.get(hold.id) || []) {
    const target = itemsById.get(allocation.item_id);
    if (!target || poolKey(target) !== key || allocation.unit !== target.unit || !text(allocation.unit)) {
     invalidTargets.add(allocation.item_id);
     if (summary && !summary.reason) summary.reason = 'هویت یا واحد تخصیص رزرو با استخر موجودی سازگار نیست.';
    } else {
     const remaining = Math.max(0, hold.quantity - hold.fulfilled_qty);
     productionHeld.set(target.id, (productionHeld.get(target.id) || 0) + remaining);
    }
   }
   if (hold.source_type === 'purchase_cleanroom') {
    const target = itemsById.get(hold.source_line_id);
    if (!target || poolKey(target) !== key) {
     invalidTargets.add(hold.source_line_id);
     if (summary && !summary.reason) summary.reason = 'ردیف رزروشدهٔ کلین‌روم با استخر موجودی سازگار نیست.';
    } else {
     custodyHeld.set(target.id, Math.max(custodyHeld.get(target.id) || 0, hold.quantity));
    }
   }
  }
 }

 return itemId => {
  const item = itemsById.get(itemId);
  if (!item || !text(itemId)) return unknown('هویت ردیف موجودی یکتا نیست.');
  const summary = summaries.get(poolKey(item));
  if (summary.reason) return unknown(summary.reason);
  if (invalidTargets.has(itemId)) return unknown('هویت تخصیص رزرو با ردیف موجودی سازگار نیست.');
  const lotFloor = Math.max(productionHeld.get(itemId) || 0, custodyHeld.get(itemId) || 0);
  return {status:'known',reason:'',physicalQty:item.current_qty,pooledOnHandQty:summary.onHand,
   pooledReservedQty:summary.reserved,pooledAvailableQty:summary.available,
   maxOutboundQty:Math.max(0, Math.min(item.current_qty - lotFloor, summary.available))};
 };
}

export function warehouseOutboundAvailability(snapshot = {}) {
 return indexWarehouseOutboundAvailability(snapshot)(snapshot.itemId);
}
