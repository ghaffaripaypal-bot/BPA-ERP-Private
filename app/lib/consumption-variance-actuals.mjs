export function mergeAssemblyVarianceActuals(requestRows=[],receiptRows=[]){
  const map=new Map();
  for(const row of receiptRows)map.set(row.bomLineId,row);
  for(const row of requestRows)map.set(row.bomLineId,row);
  return map;
}

export async function readModuleReceiptVarianceActuals(d1,order,amended=false){
  const tables=await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('assembly_module_receipts','module_records')").bind().all();
  const names=new Set((tables.results||[]).map(row=>row.name));
  if(!names.has('assembly_module_receipts')||!names.has('module_records'))return [];
  const result=await d1.prepare(`SELECT b.id as bomLineId, MAX(json_extract(a.value,'$.itemName')) as itemName,
    MIN(json_extract(a.value,'$.unit')) as minUnit, MAX(json_extract(a.value,'$.unit')) as unit,
    COALESCE(SUM(json_extract(a.value,'$.quantity')),0) as actualQty
    FROM assembly_module_receipts r
    JOIN module_records m ON m.id=r.record_id
    JOIN production_orders o ON o.id=? AND (m.work_order=o.order_code OR m.work_order=o.id)
    JOIN bom_lines b ON b.bom_revision_id=${amended?`COALESCE((
      SELECT c.source_revision_id FROM bom_plan_cutovers c WHERE c.scope='order' AND c.entity_id=o.id
        AND m.rowid<=c.module_watermark ORDER BY c.rowid LIMIT 1),o.bom_revision_id)`:'o.bom_revision_id'} AND (
      (COALESCE(json_extract(a.value,'$.catalogItemId'),'')<>'' AND b.catalog_item_id=json_extract(a.value,'$.catalogItemId'))
      OR b.item_name=COALESCE(json_extract(a.value,'$.itemName'),json_extract(a.value,'$.name'))
    ), json_each(r.receipt_json,'$.allocations') a
    WHERE r.revision_no=(SELECT MAX(latest.revision_no) FROM assembly_module_receipts latest WHERE latest.record_id=r.record_id)
      AND COALESCE(json_extract(r.receipt_json,'$.status'),'')<>'cancelled'
      AND json_extract(a.value,'$.kind')='direct'
    GROUP BY b.id`).bind(order.id).all();
  return result.results||[];
}
