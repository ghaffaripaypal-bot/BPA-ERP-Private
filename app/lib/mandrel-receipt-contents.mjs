import { resolveApprovedAssemblyIdentity } from './assembly-source-approvals.mjs';
import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import { steelMandrelContents, steelPinPartName } from './steel-mandrel-pin.mjs';

const outputPrefix = 'ASMOUT-';
const mandrelKeys = new Set(['trocar:ماندرن پلی کربنات سایز 5', 'trocar:ماندرن استیل سایز 5']);
const inputsByOutput = `WITH RECURSIVE outputs(id) AS (
  SELECT value FROM json_each(?)
  UNION
  SELECT m.item_id FROM outputs o
  JOIN inventory_movements m ON m.reference_no=substr(o.id,8)
  WHERE m.movement_type='production_consume' AND m.quantity<0 AND substr(m.item_id,1,7)='ASMOUT-'
) `;

export function receiptBackedMandrel(stock) {
  return stock.id.startsWith(outputPrefix) && mandrelKeys.has(stock.entity_key);
}

function groupByRecord(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const group = grouped.get(row.recordId) || [];
    group.push(row);
    grouped.set(row.recordId, group);
  }
  return grouped;
}

function savedDetails(value) {
  try {
    const details = JSON.parse(value || '{}');
    return details && typeof details === 'object' && !Array.isArray(details) ? details : null;
  } catch {
    return null;
  }
}

function exactCatalog(catalog, catalogId, code, unit) {
  const match = catalog.find(row => row.id === catalogId);
  return Boolean(match?.is_active && match.code === code && match.base_unit === unit
    && catalog.filter(row => row.is_active && row.code.toUpperCase() === code.toUpperCase()).length === 1);
}

function recordedApprovals(details) {
  const approvals = new Map();
  for (const [map, flag] of [[details.mandrelSpringApproval, 'ownerSpringApproval'], [details.bladeFiveApproval, 'ownerBladeApproval']]) {
    if (map === undefined) continue;
    if (!map || typeof map !== 'object' || Array.isArray(map)) return null;
    for (const [key, id] of Object.entries(map)) {
      if (typeof id !== 'string' || !id || approvals.has(key)) return null;
      approvals.set(key, { id, flag });
    }
  }
  return approvals;
}

function requiredInputs(record, parts, catalog, details) {
  const approvals = recordedApprovals(details);
  const inputs = new Map();
  let usedSteelPin = false;
  if (!approvals) return null;
  for (const part of parts) {
    if (part.kind === 'qc') continue;
    if (!['raw','module'].includes(part.kind) || !Number.isSafeInteger(part.quantity) || part.quantity < 1) return null;
    let identity = part.entity_key;
    let quantity = part.quantity;
    if (part.kind === 'raw') {
      const approval = approvals.get(part.entity_key);
      const component = approval ? resolveApprovedAssemblyIdentity(part, catalog, {parentKey:record.entityKey}) : part;
      if (approval && (!component[approval.flag] || component.catalog_id !== approval.id)) return null;
      approvals.delete(part.entity_key);
      if (component.stock_status !== 'linked' || component.unit !== 'عدد') return null;
      let code = component.catalog_code;
      identity = component.catalog_id;
      if (details.steelMandrelPin && part.entity_key === 'trocar:پین استیل') {
        const marker = details.steelMandrelPin;
        if (marker.version !== record.versionId || steelPinPartName(record.versionId,part) === part.name) return null;
        const pin = steelMandrelContents(new Map([[identity, quantity]]), record.entityKey, marker);
        if (!pin?.size) return null;
        [[identity,quantity]] = pin;
        code = 'ET053';
        usedSteelPin = true;
      }
      if (!exactCatalog(catalog, identity, code, component.unit)) return null;
    }
    const key = part.kind+':'+identity;
    const input = inputs.get(key) || {kind:part.kind, identity, perUnit:0, posted:0, composition:null};
    input.perUnit += quantity;
    inputs.set(key,input);
  }
  return inputs.size && !approvals.size && (details.steelMandrelPin === undefined || usedSteelPin) ? inputs : null;
}

function sameStockIdentity(move) {
  return move.liveItemId === move.itemId && move.unit === 'عدد' && move.nowUnit === move.unit
    && move.warehouseId === move.nowWarehouseId && move.lot === move.nowLot;
}

function sameComposition(first, second) {
  return first.size === second.size && [...first].every(([id, quantity]) => second.get(id) === quantity);
}

function contentsFromReceipt(itemId, readback, catalog, memo, visiting = new Set()) {
  if (memo.has(itemId)) return memo.get(itemId);
  if (visiting.has(itemId)) return null;
  const record = readback.records.get(itemId);
  if (!record || !Number.isSafeInteger(record.totalCount) || !Number.isSafeInteger(record.healthyCount)
    || !Number.isSafeInteger(record.currentQty) || record.healthyCount < 1 || record.healthyCount > record.totalCount
    || record.currentQty < 0 || record.currentQty > record.healthyCount) return null;
  const details = savedDetails(record.details);
  if (!details) return null;
  const inputs = requiredInputs(record, readback.parts.get(record.recordId) || [], catalog, details);
  if (!inputs) return null;

  const moves = readback.movements.get(record.recordId) || [];
  const output = moves.filter(move=>move.type === 'production_output');
  if (output.length !== 1 || output[0].itemId !== itemId || !sameStockIdentity(output[0])
    || output[0].quantity !== record.healthyCount) return null;

  const ancestors = new Set([...visiting,itemId]);
  const consumedByChild = new Map();
  for (const movement of moves) {
    if (movement.type === 'production_output') continue;
    if (movement.type !== 'production_consume' || !sameStockIdentity(movement)
      || !Number.isSafeInteger(movement.quantity) || movement.quantity >= 0) return null;
    const childOutput = movement.itemId.startsWith(outputPrefix);
    const child = childOutput ? readback.records.get(movement.itemId) : null;
    if (childOutput && (!child || child.versionId !== record.versionId)) return null;
    if (!childOutput && movement.sourceKind && movement.sourceKind !== 'raw') return null;
    const identity = child ? 'module:'+child.entityKey : 'raw:'+movement.catalogId;
    const input = inputs.get(identity);
    if (!input) return null;
    if (child) {
      const consumed = (consumedByChild.get(movement.itemId) || 0) - movement.quantity;
      if (consumed > child.healthyCount) return null;
      const composition = contentsFromReceipt(movement.itemId,readback,catalog,memo,ancestors);
      if (!composition || (input.composition && !sameComposition(input.composition,composition))) return null;
      consumedByChild.set(movement.itemId,consumed);
      input.composition = composition;
    }
    input.posted -= movement.quantity;
  }

  const result = new Map();
  for (const input of inputs.values()) {
    if (input.posted < input.perUnit * record.totalCount) return null;
    const components = input.kind === 'raw' ? [[input.identity,1]] : input.composition;
    if (!components) return null;
    for (const [id,count] of components) result.set(id,(result.get(id)||0)+count*input.perUnit);
  }
  memo.set(itemId,result);
  return result;
}

export async function readMandrelReceiptContents(db, stocks, catalog, cache = new Map()) {
  const ids = stocks.map(stock=>stock.id).filter(id=>!cache.has(id));
  if (!ids.length) return cache;
  const bind = JSON.stringify(ids);
  const all = async statement => (await db.prepare(inputsByOutput+statement).bind(bind).all()).results;
  const [records,parts,movements] = await Promise.all([
    all(`SELECT i.id itemId,r.record_id recordId,r.version_id versionId,r.entity_key entityKey,
      m.total_count totalCount,m.healthy_count healthyCount,i.current_qty currentQty,d.details_json details
      FROM outputs o JOIN inventory_items i ON i.id=o.id
      JOIN assembly_flow_stock_entities s ON s.item_id=i.id
      JOIN assembly_record_routes r ON r.record_id=substr(o.id,8) AND r.version_id=s.version_id AND r.entity_key=s.entity_key
      JOIN assembly_flow_entities e ON e.version_id=s.version_id AND e.entity_key=s.entity_key AND e.kind='module'
      JOIN module_records m ON m.id=r.record_id
      LEFT JOIN record_operation_details d ON d.record_id=m.id AND d.record_type='module'
      WHERE m.record_mode='operational' AND ${activeModuleRecordSql('m.id')}`),
    all(`SELECT r.record_id recordId,p.parent_key,p.component_key,p.source_row,p.quantity,
      c.entity_key,c.name,c.family,c.kind,c.unit,c.stock_status,c.catalog_id,c.catalog_code
      FROM outputs o JOIN assembly_record_routes r ON r.record_id=substr(o.id,8)
      JOIN assembly_flow_inputs p ON p.version_id=r.version_id AND p.parent_key=r.entity_key
      LEFT JOIN assembly_flow_entities c ON c.version_id=p.version_id AND c.entity_key=p.component_key
      ORDER BY p.source_row,p.component_key`),
    all(`SELECT m.reference_no recordId,m.movement_type type,m.item_id itemId,m.warehouse_id warehouseId,
      m.lot_number lot,m.unit,m.quantity,i.id liveItemId,i.warehouse_id nowWarehouseId,i.lot_number nowLot,
      i.unit nowUnit,i.catalog_item_id catalogId,e.kind sourceKind
      FROM outputs o JOIN inventory_movements m ON m.reference_no=substr(o.id,8)
      LEFT JOIN inventory_items i ON i.id=m.item_id
      LEFT JOIN assembly_flow_stock_entities s ON s.item_id=i.id
      LEFT JOIN assembly_flow_entities e ON e.version_id=s.version_id AND e.entity_key=s.entity_key
      ORDER BY m.reference_no,m.id`),
  ]);
  const readback = {records:new Map(records.map(row=>[row.itemId,row])),parts:groupByRecord(parts),movements:groupByRecord(movements)};
  const memo = new Map();
  // Cache only the requested results for the lifetime of the supply projection.
  // Its revision check fences stock or source changes during these reads.
  for (const id of ids) cache.set(id,contentsFromReceipt(id,readback,catalog,memo));
  return cache;
}
