// Shared by the read model and atomic gate guard. Callers must also verify
// the explicit claim (or its absence). Similar lines alone never link records.
export const sterileMovementIdentity = `
  d.status IN ('dispatched_open','dispatched_closed') AND trim(d.dispatch_no)<>''
  AND m.reference_no=d.dispatch_no AND m.movement_type='out' AND trim(m.id)<>''
  AND m.item_id=d.inventory_item_id AND m.warehouse_id=d.warehouse_id AND m.item_name=d.item_name
  AND m.unit=d.unit AND m.lot_number=d.lot_number AND m.quantity=d.quantity AND m.movement_date=d.dispatch_date
  AND NOT EXISTS (SELECT 1 FROM inventory_movements other WHERE other.reference_no=d.dispatch_no AND other.id<>m.id)`;

export const sterileGateIdentity = `
  d.inventory_item_id=l.inventory_item_id AND d.warehouse_id=l.warehouse_id
  AND d.item_name=l.item_name AND d.unit=l.unit AND d.lot_number=l.lot_number AND d.quantity=l.approved_qty
  AND ${sterileMovementIdentity}`;
