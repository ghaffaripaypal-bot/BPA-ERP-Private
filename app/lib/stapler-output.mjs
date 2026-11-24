import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import {readLabelHandoff} from './assembly-label-handoff.mjs';
import { STAPLER_PRODUCT } from './stapler-pilot.mjs';
import { normalizeModuleText } from './module-context.mjs';
export const isStaplerPilotProduct = name => normalizeModuleText(name)===normalizeModuleText(STAPLER_PRODUCT.name);
export async function staplerOutputSources(d1,productName,workOrder='') {
  if(!isStaplerPilotProduct(productName))return [];
  const rows=await d1.prepare(`SELECT id,product_name AS productName,module_name AS moduleName,work_date AS workDate,work_order AS workOrder,
    healthy_count AS healthyCount,declared_quantity AS declaredQty,legacy_quantity AS legacyQty,remaining_quantity AS remainingQty,(SELECT details_json FROM record_operation_details d WHERE d.record_id=s.id) AS operationDetails
    FROM stapler_output_sources s WHERE product_name=? AND remaining_quantity>0 AND EXISTS(SELECT 1 FROM module_records m WHERE m.id=s.id AND m.record_mode='operational' AND ${activeModuleRecordSql('m.id')})
      AND (work_order='' OR work_order=? OR (work_order='WO-' || product_name
        AND NOT EXISTS (SELECT 1 FROM production_orders p WHERE p.order_code=s.work_order)))
    ORDER BY work_date,id`).bind(productName,workOrder).all();
  return rows.results.map(row=>({...row,labelHandoff:readLabelHandoff(row.operationDetails)}));
}
export function allocateStaplerOutput(d1,workflowId,moduleId,quantity){
  return d1.prepare(`INSERT INTO workflow_module_outputs(workflow_record_id,module_record_id,quantity)
    VALUES(?,CASE WHEN ${activeModuleRecordSql('?')} THEN ? ELSE json('STAPLER_OUTPUT_CONFLICT') END,?)`).bind(workflowId,moduleId,moduleId,quantity);
}
