import {approvedBomUnitConversion} from './bom-unit-approvals.mjs';
import {safeBomAmount} from './bom-amount.mjs';
import {parseBomQuantity} from './bom-quantity.mjs';

/** Per-unit BOM need in the catalog base unit when a conversion is approved, otherwise the raw parsed quantity. */
export function materialNeedQuantity(line, catalog) {
  if (catalog) {
    const amount = safeBomAmount({
      ...line,
      catalogItemId: catalog.id,
      itemCode: line.itemCode || catalog.code,
      quantity: line.quantity,
      unit: line.unit,
      bomAuthoring: true,
    }, [catalog]);
    if (amount.valid && Number.isFinite(amount.amount) && amount.amount > 0) return amount.amount;
    return null;
  }
  const parsed = parseBomQuantity(line.quantity, line.unit);
  return parsed.ok && Number.isFinite(parsed.value) && parsed.value > 0 ? parsed.value : null;
}

export function materialNeedConversion(line, catalog) {
  const from = String(line.unit || '').trim();
  const to = String(catalog?.baseUnit || line.baseUnit || '').trim();
  const code = catalog?.code || line.catalogCode || line.itemCode;
  return approvedBomUnitConversion(code, from, to);
}