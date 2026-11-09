// A product defect is evidence only when the stored receipt matches its stock movement.
export function forcepsDefect(details, recordId, movements) {
  let value;
  try { value = typeof details === 'string' ? JSON.parse(details || '{}') : details || {}; } catch { return {present:false}; }
  const receipt = value.forcepsDefect;
  if (!receipt || typeof receipt !== 'object') return {present:false};
  const movement = movements.find(m => m.id === receipt.movementId);
  const valid = Number.isSafeInteger(receipt.count) && receipt.count > 0 &&
    typeof receipt.itemId === 'string' && receipt.itemId !== '' &&
    typeof receipt.warehouseId === 'string' && receipt.warehouseId !== '' &&
    typeof receipt.catalogId === 'string' && receipt.catalogId !== '' &&
    ['PA-BF-18','PA-BF-23'].includes(receipt.productCode) &&
    movement?.reference_no === recordId && movement.movement_type === 'production_consume' &&
    movement.item_id === receipt.itemId && movement.warehouse_id === receipt.warehouseId &&
    movement.unit === 'عدد' && Number(movement.quantity) === -receipt.count &&
    (movement.lot_number || '') === (receipt.lot || '');
  return {present:true,valid,receipt};
}
