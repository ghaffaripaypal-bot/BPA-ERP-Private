// Preparation only: no API/DB integration until physical balances are accepted.
// Needs must already reflect exact BOM revision, remaining targets and confirmed
// module offsets. This function never converts units or invents module stock.
export function allocateMaterialNeeds(stock, reservations, needs) {
  const balances = new Map();
  const validate = row => {
    if (!row.itemId || !row.unit) throw Error('MATERIAL_IDENTITY_REQUIRED');
    if (typeof row.quantity !== 'number' || !Number.isFinite(row.quantity) || row.quantity < 0)
      throw Error('MATERIAL_QUANTITY_INVALID');
    const prior = balances.get(row.itemId);
    if (prior && prior.unit !== row.unit) throw Error('MATERIAL_UNIT_MISMATCH');
    return prior;
  };
  for (const row of stock) {
    validate(row);
    if (balances.has(row.itemId)) throw Error('MATERIAL_DUPLICATE_STOCK');
    balances.set(row.itemId, {unit:row.unit, stock:row.quantity, reserved:0, allocated:0});
  }
  for (const row of reservations) {
    if (row.status !== 'active') continue;
    const b = validate(row) || {unit:row.unit, stock:0, reserved:0, allocated:0};
    b.reserved += row.quantity;
    balances.set(row.itemId,b);
  }
  return needs.map(row => {
    if (!row.orderId) throw Error('MATERIAL_ORDER_REQUIRED');
    const b = validate(row) || {unit:row.unit, stock:0, reserved:0, allocated:0};
    const free = Math.max(0,b.stock-b.reserved-b.allocated);
    const allocated = Math.min(free,row.quantity);
    b.allocated += allocated;
    balances.set(row.itemId,b);
    return {...row, allocated, shortage:row.quantity-allocated, freeAfter:free-allocated,
      overReserved:Math.max(0,b.reserved-b.stock)};
  });
}
