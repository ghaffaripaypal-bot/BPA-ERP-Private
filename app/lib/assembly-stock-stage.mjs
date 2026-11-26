// The same catalog item can label a transferred raw part and an assembled output.
const rawStockSql = stock => `COALESCE((
  SELECT COALESCE(entity.kind,'')='raw' FROM assembly_flow_stock_entities link
  LEFT JOIN assembly_flow_entities entity ON entity.version_id=link.version_id AND entity.entity_key=link.entity_key
  WHERE link.item_id=${stock}.id
), ${stock}.id NOT LIKE 'ASMOUT-%' AND ${stock}.item_category NOT IN ('assembly_module','WIP استپلر 60P'))`;
export const assemblyRawStockSql = rawStockSql('i');

// A stock summary is physical on-hand. Reservations and operation eligibility are separate.
export const sideRivetStockStageSqlFor = stock => `(SELECT CASE
 WHEN modern.item_id IS NOT NULL THEN CASE WHEN modern.family='stapler' AND modern.output_name='پرچ بغل'
  AND modern.disposition='wip' AND (link.item_id IS NULL OR
    (legacy.kind='module' AND legacy.family='stapler' AND legacy.name='پرچ بغل')) THEN 'side' ELSE 'other' END
 WHEN legacy.family='stapler' AND legacy.kind='module' AND legacy.name='پرچ بغل' THEN 'side'
 WHEN ${rawStockSql('rivet')} THEN 'raw'
 ELSE 'other' END
 FROM inventory_items rivet
 JOIN inventory_catalog c ON c.id=rivet.catalog_item_id AND c.code='ES018' AND c.base_unit='عدد' AND rivet.unit=c.base_unit
 JOIN warehouses w ON w.id=rivet.warehouse_id AND w.code='WH-ASSEMBLY'
 LEFT JOIN assembly_module_output_links modern ON modern.item_id=rivet.id
 LEFT JOIN assembly_flow_stock_entities link ON link.item_id=rivet.id
 LEFT JOIN assembly_flow_entities legacy ON legacy.version_id=link.version_id AND legacy.entity_key=link.entity_key
 WHERE rivet.id=${stock}.id)`;
export const sideRivetStockStageSql = sideRivetStockStageSqlFor('inventory_items');

export const isSideRivetDisplayCatalog = row =>
  row?.code === 'WIP-STP-SIDE-RIVET' && row.name === 'پرچ بغل آماده' && row.baseUnit === 'عدد' && Number(row.isActive) === 1;
