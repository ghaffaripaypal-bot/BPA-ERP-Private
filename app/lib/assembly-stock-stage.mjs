import {traceableLot} from './factory-integrity.mjs';

// Callers pass positive physical stock for one assembly stage, before holds.
export function ambiguousCountLot(row,stageRows){
 const lot=String(row.lot_number||'').trim();
 return !traceableLot(lot)||stageRows.some(other=>other.id!==row.id
  &&String(other.lot_number||'').trim()===lot);
}

// The same catalog item can label a transferred raw part and an assembled output.
const rawStockSql = stock => `COALESCE((
  SELECT COALESCE(entity.kind,'')='raw' FROM assembly_flow_stock_entities link
  LEFT JOIN assembly_flow_entities entity ON entity.version_id=link.version_id AND entity.entity_key=link.entity_key
  WHERE link.item_id=${stock}.id
), ${stock}.id NOT LIKE 'ASMOUT-%' AND ${stock}.item_category NOT IN ('assembly_module','WIP استپلر 60P'))`;
export const assemblyRawStockSql = rawStockSql('i');

// Counted WIP is an approved identity in the same flow version as the
// operation. The counted label is descriptive; the stored link owns identity.
export const countedWipMatchSqlFor = (item,entity) => `${entity}.kind='module'
 AND ((${entity}.entity_key LIKE 'count-baseline:%' AND ${entity}.stock_status='approved_count_baseline'
       AND ${item}.item_category='assembly_count_baseline')
  OR (${entity}.entity_key LIKE 'count-addendum:%' AND ${entity}.stock_status='approved_count_addendum'
       AND ${item}.item_category='assembly_stock_addendum'))
 AND ${entity}.catalog_id=${item}.catalog_item_id AND ${entity}.unit=${item}.unit
 AND EXISTS(SELECT 1 FROM inventory_catalog c WHERE c.id=${entity}.catalog_id
  AND c.code=${entity}.catalog_code AND c.base_unit=${entity}.unit AND c.is_active=1)`;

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

// Some assembly stages post with a flow identity and no catalog code. A prior
// coded receipt can identify their display group without changing the stock row.
/** @param {D1Database} db @returns {Promise<{itemId:string,warehouseId:string,catalogItemId:string}[]>} */
export async function readAssemblyOutputDisplayRows(db) {
  const {results}=await db.prepare(`WITH output_document AS (
    SELECT item_id,warehouse_id,reference_no,item_name,unit,lot_number,MIN(julianday(created_at)) AS registered_at
    FROM inventory_movements WHERE movement_type='production_output' AND quantity>0
    GROUP BY item_id,warehouse_id,reference_no,item_name,unit,lot_number
    HAVING registered_at IS NOT NULL
  ), routed_output AS (
    SELECT i.id,i.warehouse_id,i.catalog_item_id,i.item_name,i.unit,r.version_id,r.entity_key,m.registered_at
    FROM inventory_items i
    JOIN warehouses w ON w.id=i.warehouse_id AND w.code='WH-ASSEMBLY' AND w.is_active=1
    JOIN assembly_record_routes r ON i.id='ASMOUT-'||r.record_id
    JOIN module_records mr ON mr.id=r.record_id AND mr.record_mode='operational'
    JOIN assembly_flow_stock_entities link ON link.item_id=i.id AND link.version_id=r.version_id AND link.entity_key=r.entity_key
    JOIN assembly_flow_entities e ON e.version_id=r.version_id AND e.entity_key=r.entity_key
      AND e.kind IN ('module','ready') AND e.name=i.item_name AND e.unit=i.unit
    JOIN output_document m ON m.item_id=i.id AND m.warehouse_id=i.warehouse_id AND m.reference_no=r.record_id
      AND m.item_name=i.item_name AND m.unit=i.unit AND m.lot_number=i.lot_number
  ), same_stage_code AS (
    SELECT u.id AS itemId,u.warehouse_id AS warehouseId,u.item_name,u.unit,MIN(p.catalog_item_id) AS catalogItemId
    FROM routed_output u
    JOIN routed_output p ON p.warehouse_id=u.warehouse_id AND p.version_id=u.version_id AND p.entity_key=u.entity_key
      AND p.item_name=u.item_name AND p.unit=u.unit AND p.catalog_item_id<>''
    WHERE u.catalog_item_id=''
    GROUP BY u.id
    HAVING COUNT(DISTINCT p.catalog_item_id)=1 AND MIN(p.registered_at)<u.registered_at
  )
  SELECT match.itemId,match.warehouseId,match.catalogItemId FROM same_stage_code match
  JOIN inventory_catalog c ON c.id=match.catalogItemId AND c.is_active=1 AND trim(c.code)<>''
    AND c.name=match.item_name AND c.base_unit=match.unit
    AND c.code NOT IN ('ES018','WIP-STP-SIDE-RIVET')`).all();
  return results;
}
