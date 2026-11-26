// The same catalog item can label a transferred raw part and an assembled output.
export const assemblyRawStockSql = `COALESCE((
  SELECT COALESCE(entity.kind,'')='raw' FROM assembly_flow_stock_entities link
  LEFT JOIN assembly_flow_entities entity ON entity.version_id=link.version_id AND entity.entity_key=link.entity_key
  WHERE link.item_id=i.id
), i.id NOT LIKE 'ASMOUT-%' AND i.item_category NOT IN ('assembly_module','WIP استپلر 60P'))`;

// A stock summary is physical on-hand. Reservations and operation eligibility are separate.
export const sideRivetStockStageSql = `(SELECT CASE
 WHEN modern.item_id IS NOT NULL THEN CASE WHEN modern.family='stapler' AND modern.output_name='پرچ بغل'
  AND modern.disposition='wip' AND (link.item_id IS NULL OR
    (legacy.kind='module' AND legacy.family='stapler' AND legacy.name='پرچ بغل')) THEN 'side' ELSE 'other' END
 WHEN legacy.family='stapler' AND legacy.kind='module' AND legacy.name='پرچ بغل' THEN 'side'
 WHEN ${assemblyRawStockSql} THEN 'raw'
 ELSE 'other' END
 FROM inventory_items i
 JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.code='ES018' AND c.base_unit='عدد' AND i.unit=c.base_unit
 JOIN warehouses w ON w.id=i.warehouse_id AND w.code='WH-ASSEMBLY'
 LEFT JOIN assembly_module_output_links modern ON modern.item_id=i.id
 LEFT JOIN assembly_flow_stock_entities link ON link.item_id=i.id
 LEFT JOIN assembly_flow_entities legacy ON legacy.version_id=link.version_id AND legacy.entity_key=link.entity_key
 WHERE i.id=inventory_items.id)`;
