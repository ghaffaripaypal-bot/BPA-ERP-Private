import { STAPLER_PRODUCT } from './stapler-pilot.mjs';
import { normalizeModuleText } from './module-context.mjs';
export const isStaplerPilotProduct = name => normalizeModuleText(name)===normalizeModuleText(STAPLER_PRODUCT.name);
export async function staplerOutputSources(d1,productName,workOrder='') {
  if(!isStaplerPilotProduct(productName))return [];
  const rows=await d1.prepare(`SELECT id,product_name AS productName,module_name AS moduleName,work_date AS workDate,work_order AS workOrder,
    healthy_count AS healthyCount,declared_quantity AS declaredQty,legacy_quantity AS legacyQty,remaining_quantity AS remainingQty
    FROM stapler_output_sources s WHERE product_name=? AND remaining_quantity>0
      AND (work_order='' OR work_order=? OR (work_order='WO-' || product_name
        AND NOT EXISTS (SELECT 1 FROM production_orders p WHERE p.order_code=s.work_order)))
    ORDER BY work_date,id`).bind(productName,workOrder).all();
  return rows.results;
}
export function allocateStaplerOutput(d1,workflowId,moduleId,quantity){
  return d1.prepare('INSERT INTO workflow_module_outputs(workflow_record_id,module_record_id,quantity) VALUES(?,?,?)').bind(workflowId,moduleId,quantity);
}
