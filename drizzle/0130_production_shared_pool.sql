-- One atomic publisher transaction retires only the former work-order holds.
-- Capture their prior state for audit before the update.
INSERT INTO audit_events (
 id, area, action, entity_type, entity_id, summary, before_data, after_data,
 created_by_user_id, created_by_name
)
SELECT 'RELEASE-0130-PRODUCTION-SHARED-POOL', 'production', 'retire_production_reservations',
 'order_supply', '', 'آزادسازی رزروهای قبلی دستور تولید برای استخر مشترک',
 json_group_array(json_object(
  'id', id, 'warehouseId', warehouse_id, 'sourceId', source_id, 'sourceLineId', source_line_id,
  'quantity', quantity, 'fulfilledQuantity', fulfilled_qty, 'updatedAt', updated_at,
  'status', status
 )),
 json_object('count', count(*), 'status', 'cancelled'), 'system-publisher', 'انتشار ERP'
FROM (
 SELECT * FROM stock_reservations WHERE source_type='production_order' AND status='active' ORDER BY id
)
HAVING count(*)>0;

UPDATE stock_reservations SET status='cancelled', updated_at=CURRENT_TIMESTAMP
WHERE source_type='production_order' AND status='active';

SELECT CASE
 WHEN changes()=COALESCE((SELECT json_extract(after_data,'$.count') FROM audit_events
   WHERE id='RELEASE-0130-PRODUCTION-SHARED-POOL'),0)
  AND NOT EXISTS (SELECT 1 FROM stock_reservations WHERE source_type='production_order' AND status='active')
 THEN 1 ELSE json('PRODUCTION_SHARED_POOL_RETIREMENT_MISMATCH')
END;
