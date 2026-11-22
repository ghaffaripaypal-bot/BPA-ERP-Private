// A general stock credit never restores custody. Only the exact compensating
// movement for an issued holder, linked to the original record and lot, does.
export const returnedHolderIssueSql = `(m.id GLOB 'HLDI-*' AND m.movement_type='production_consume' AND m.quantity<0 AND EXISTS(
 SELECT 1 FROM inventory_movements reversal JOIN record_operation_details d ON d.record_id=m.reference_no
 WHERE reversal.id='HLDR-'||m.id AND reversal.movement_type='adjustment' AND reversal.quantity=-m.quantity
 AND reversal.reference_no=m.reference_no AND reversal.item_id=m.item_id AND reversal.warehouse_id=m.warehouse_id
 AND reversal.unit=m.unit AND reversal.lot_number=m.lot_number AND d.record_type='module'
 AND json_extract(d.details_json,'$.operationalHolder.itemId')=m.item_id))`;
export const externalReuseSql=`SELECT COALESCE(SUM(ABS(m.quantity)),0) n FROM inventory_movements m WHERE m.item_id=?
 AND (m.quantity<0 OR m.movement_type IN('out','count_adjustment_out','production_consume','ledger_baseline_out'))
 AND NOT EXISTS(SELECT 1 FROM assembly_module_reuse_claims c WHERE c.movement_id=m.id) AND NOT ${returnedHolderIssueSql}`;
