import {physicalReceiptLineageAvailableSql} from './qc-receipt-policy.mjs';
import {warehouseStockViewScope} from './warehouse-settings.mjs';

// A receipt is identified by its batch document. A material lot may be shared by
// several injection runs, and the same output lot can have several documents.
export async function readWarehouseSuggestions(db,user,allWarehouses){
 const scope=warehouseStockViewScope(user,allWarehouses);
 const {results}=await db.prepare(`WITH kinds(kind,code) AS (VALUES ('injection','WH-CLEAN'),('injection_scrap','WH-MILL')),
 candidates AS (
  SELECT COALESCE(q.id,r.id||':'||k.kind) AS id,r.id AS sourceId,q.release_no AS releaseNo,q.status AS releaseStatus,
   w.id AS warehouseId,w.name AS target,k.kind,r.work_date AS workDate,r.created_at AS createdAt,
   COALESCE(q.item_name,NULLIF(r.module_name,''),NULLIF(r.mold_code,''),r.product_name) AS itemName,
   COALESCE(q.lot_number,'') AS lotNumber,COALESCE(q.unit,'عدد') AS unit,
   COALESCE(CASE WHEN q.status='received' THEN COALESCE(v.counted_quantity,c.received_quantity) END,
    q.quantity,CASE WHEN k.kind='injection' THEN r.accepted_count ELSE r.scrap_count END) AS expected
  FROM workflow_records r CROSS JOIN kinds k
  LEFT JOIN quality_releases q ON q.source_record_id=r.id AND q.source_type=k.kind
  JOIN warehouses w ON w.code=k.code AND w.is_active=1 AND (q.id IS NULL OR w.id=q.target_warehouse_id)
  LEFT JOIN injection_receipt_variances v ON v.release_id=q.id
  LEFT JOIN component_processing_receipts c ON c.release_id=q.id
  WHERE r.form_type='injection' AND r.result<>'cancelled' AND ${scope.sql}
   AND (CASE WHEN k.kind='injection' THEN r.accepted_count ELSE r.scrap_count END)>0
   AND (q.id IS NULL OR (q.status NOT IN ('cancelled','voided') AND ${physicalReceiptLineageAvailableSql('q')}))
 ), byStockRow AS (
  SELECT m.reference_no,m.warehouse_id,m.item_name,m.lot_number,m.unit,m.item_id,MAX(0,SUM(m.quantity)) AS qty
  FROM inventory_movements m
  WHERE m.reference_no IN (SELECT releaseNo FROM candidates WHERE releaseNo<>'')
   AND ((m.movement_type='in' AND m.quantity>0) OR (m.movement_type='adjustment' AND m.quantity<0
    AND m.notes='برگشت دریافت بچ برای اصلاح آمار تزریق'))
  GROUP BY m.reference_no,m.warehouse_id,m.item_name,m.lot_number,m.unit,m.item_id
 )
 SELECT b.id,b.sourceId,b.releaseNo,b.releaseStatus,b.target,b.kind,b.workDate,b.itemName,b.lotNumber,b.unit,
  b.expected,COALESCE(SUM(m.qty),0) AS received,ROUND(b.expected-COALESCE(SUM(m.qty),0),3) AS quantity
 FROM candidates b LEFT JOIN byStockRow m ON m.reference_no=b.releaseNo AND m.warehouse_id=b.warehouseId
  AND m.item_name=b.itemName AND m.lot_number=b.lotNumber AND m.unit=b.unit
 GROUP BY b.id HAVING quantity>0 ORDER BY b.createdAt DESC,b.sourceId DESC,b.kind,b.id`)
  .bind(...scope.args).all();
 return results;
}
