/** Summarize the visible stock and reservations without rescanning them for every catalog item. */
export function warehouseCatalogTotals(catalog, visibleItems, reservations, allowedWarehouseIds) {
 const byId = new Map(), byName = new Map();
 for (const row of catalog) {
  const total = {onHandQty:0, reservedQty:0, warehouses:new Map()};
  byId.set(row.id, total);
  const matches = byName.get(row.name);
  if (matches) matches.push(total);
  else byName.set(row.name, [total]);
 }
 for (const item of visibleItems) {
  const matches = item.catalogItemId ? [byId.get(item.catalogItemId)] : byName.get(item.itemName) || [];
  for (const total of matches) {
   if (!total) continue;
   total.onHandQty += Number(item.currentQty || 0);
   if (!total.warehouses.has(item.warehouseId)) total.warehouses.set(item.warehouseId, 0);
  }
 }
 for (const hold of reservations) {
  if (allowedWarehouseIds && !allowedWarehouseIds.has(hold.warehouseId)) continue;
  const amount = Number(hold.reservedQty || 0);
  const byIdentity = byId.get(hold.catalogItemId);
  const byLegacyName = byName.get(hold.itemName) || [];
  // The catalog total matches ID OR name, once. Warehouse balances prefer the
  // explicit catalog identity, falling back to name only for older reservations.
  if (byIdentity) byIdentity.reservedQty += amount;
  for (const total of byLegacyName) {
   if (total !== byIdentity) total.reservedQty += amount;
  }
  for (const total of hold.catalogItemId ? [byIdentity] : byLegacyName) {
   if (total?.warehouses.has(hold.warehouseId))
    total.warehouses.set(hold.warehouseId, total.warehouses.get(hold.warehouseId) + amount);
  }
 }
 return catalog.map(row => {
  const {onHandQty,reservedQty,warehouses} = byId.get(row.id);
  const warehouseBalances = Array.from(warehouses, ([warehouseId,qty]) => ({warehouseId,reservedQty:qty}));
  return {...row,onHandQty,reservedQty,availableQty:Math.max(0,onHandQty-reservedQty),warehouseBalances};
 });
}
