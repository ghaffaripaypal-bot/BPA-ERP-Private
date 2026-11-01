-- Older module clients fabricated WO-<product> without selecting an order.
-- Treat only those non-order placeholders as unassigned. Keep genuine order,
-- product, quantity, capacity and single-allocation guards intact.
DROP TRIGGER IF EXISTS stapler_output_capacity_insert;
--> statement-breakpoint
CREATE TRIGGER stapler_output_capacity_insert BEFORE INSERT ON workflow_module_outputs
WHEN NOT EXISTS (SELECT 1 FROM stapler_output_sources s JOIN workflow_records w ON w.id=NEW.workflow_record_id
 WHERE s.id=NEW.module_record_id AND s.product_name=w.product_name AND w.form_type='production'
 AND w.total_count=NEW.quantity AND s.remaining_quantity>=NEW.quantity
 AND (s.work_order='' OR s.work_order=w.work_order_code OR
   (s.work_order='WO-' || s.product_name AND NOT EXISTS
     (SELECT 1 FROM production_orders p WHERE p.order_code=s.work_order))))
BEGIN SELECT RAISE(ABORT,'STAPLER_OUTPUT_CONFLICT'); END;
