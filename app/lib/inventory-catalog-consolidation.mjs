import {isSystemOwner} from './system-access.mjs';

export const inventoryConsolidationAction = 'inventory-catalog-consolidation';
export const retiredInventoryCatalogMessage = 'هویت قبلی کالا حذف شده است؛ شناسنامهٔ مرجع فعال را انتخاب کنید.';
const applyAction = `${inventoryConsolidationAction}:apply`;
const reverseAction = `${inventoryConsolidationAction}:reverse`;
export const inventoryConsolidationStatusView = 'inventory_catalog_consolidation_status';
export const activeInventoryConsolidationView = 'inventory_catalog_consolidation_active';
const pairView = 'inventory_catalog_consolidation_pairs';
const sqlText = text => `'${text.replaceAll("'", "''")}'`;
const sqlName = name => `"${name.replaceAll('"', '""')}"`;

export async function canonicalConsolidatedCatalogId(db,id) {
  if (!id) return id;
  const pair = await db.prepare(`SELECT target_id FROM ${activeInventoryConsolidationView} WHERE source_id=?`).bind(id).first();
  return pair?.target_id ?? id;
}

// Name/barcode-only maintenance cannot guess a replacement identity.
export const allowLegacyInventoryCatalogLinkSql = `NOT EXISTS (SELECT 1 FROM ${activeInventoryConsolidationView} p
  WHERE (inventory_items.unit=p.unit AND inventory_items.item_name IN (p.source_name,p.target_name))
  OR upper(trim(inventory_items.barcode))=p.source_code)`;

export async function retiredCatalogLabelGuard(db,name,unit) {
  const pair=await db.prepare(`SELECT source_id AS sourceId,target_code AS targetCode FROM ${pairView}
    WHERE unit=? AND ? IN (source_name,target_name)`).bind(unit,name).first();
  if(!pair)return {retired:false};
  const active=`SELECT 1 FROM ${activeInventoryConsolidationView} WHERE source_id=?`;
  return {retired:Boolean(await db.prepare(active).bind(pair.sourceId).first()),targetCode:pair.targetCode,
    guard:db.prepare(`SELECT CASE WHEN NOT EXISTS(${active}) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(pair.sourceId)};
}

const originalRowTables = new Set(['inventory_catalog','inventory_items','inventory_movements','inventory_count_lines']);
const frozenTables = /^(assembly_|record_operation_details$|purchase_|production_|packaging_|ready_packaging|cleanroom_|goods_|warehouse_transfers$|qc_|injection_|workflow_)/;
const frozenColumn = /(?:_json$|^(?:requested_items|items|source_lines|source_snapshot|before_data|after_data)$)/;
const directCatalogColumn = /(?:catalog(?:_item)?_id|^(?:item_code|catalog_code))$/;
const directStockColumn = /(?:^|_)item_id$/;
const mandrelParents = {
  'mandrel-blade':['trocar:پیش تولید ماژول 1 استیل سایز 5','trocar:پیش تولید ماژول 1 سایز 5'],
  'mandrel-spring':['trocar:ماندرن استیل سایز 10','trocar:ماندرن استیل سایز 12','trocar:ماندرن استیل سایز 5',
    'trocar:ماندرن سایز 10','trocar:ماندرن سایز 12','trocar:ماندرن پلی کربنات سایز 5'],
};
const installedFlow = '(SELECT id FROM assembly_flow_versions ORDER BY rowid LIMIT 1)';

function mandrelProof(pair) {
  const parents=mandrelParents[pair.history_policy];
  if(!parents)return '';
  const parentKeys=parents.map(sqlText).join(',');
  return `,reviewed_mandrel_entity AS (
    SELECT e.version_id,e.entity_key FROM assembly_flow_entities e WHERE e.version_id=${installedFlow}
      AND e.family='trocar' AND e.kind='raw' AND e.stock_status='linked' AND e.catalog_id=${sqlText(pair.source_id)}
      AND e.catalog_code=${sqlText(pair.source_code)} AND e.unit=${sqlText(pair.unit)}
      AND e.name=${sqlText(pair.source_name)} AND e.entity_key=${sqlText('trocar:'+pair.source_name)}
      AND (SELECT COUNT(*) FROM assembly_flow_inputs a WHERE a.version_id=e.version_id AND a.component_key=e.entity_key)= ${parents.length}
      AND NOT EXISTS(SELECT 1 FROM assembly_flow_inputs a WHERE a.version_id=e.version_id AND a.component_key=e.entity_key
        AND (a.parent_key NOT IN (${parentKeys}) OR a.quantity<>1))
  ),reviewed_mandrel_lots AS (
    SELECT s.item_id FROM assembly_flow_stock_entities s JOIN moving i ON i.id=s.item_id
    JOIN reviewed_mandrel_entity e ON e.version_id=s.version_id AND e.entity_key=s.entity_key
    JOIN warehouses w ON w.id=i.warehouse_id
    WHERE w.code='WH-ASSEMBLY' AND i.item_category='assembly_opening' AND i.unit=${sqlText(pair.unit)}
  ),reviewed_spring_lines AS (
    SELECT l.id,l.movement_id FROM production_consumption_lines l
    JOIN moving i ON i.id=l.item_id JOIN reviewed_mandrel_lots lot ON lot.item_id=i.id
    JOIN production_consumption_receipts r ON r.id=l.receipt_id
    JOIN inventory_movements m ON m.id=l.movement_id
    WHERE ${sqlText(pair.history_policy)}='mandrel-spring' AND l.catalog_item_id=${sqlText(pair.source_id)}
      AND r.source_type='module' AND r.source_kind='canonical_assembly_inputs' AND r.authority_version=${installedFlow}
      AND r.source_id IN ('trocar:ماندرن سایز 10','trocar:ماندرن سایز 12') AND r.status IN ('applied','reversed')
      AND l.entity_key='' AND l.item_name=i.item_name AND l.unit=i.unit AND l.warehouse_id=i.warehouse_id AND l.lot_number=i.lot_number
      AND m.movement_type='production_consume' AND m.item_id=l.item_id AND m.reference_no=r.record_id
      AND m.warehouse_id=l.warehouse_id AND m.item_name=l.item_name AND m.unit=l.unit AND m.lot_number=l.lot_number
      AND m.quantity=CASE WHEN r.status='reversed' THEN l.quantity ELSE -l.quantity END
  )`;
}

function reviewedMandrelReference(table,pair) {
  if(!mandrelParents[pair.history_policy])return '';
  switch(table){
   case 'assembly_flow_entities':return 'EXISTS (SELECT 1 FROM reviewed_mandrel_entity e WHERE e.version_id=r.version_id AND e.entity_key=r.entity_key)';
   case 'assembly_flow_stock_entities':return 'r.item_id IN (SELECT item_id FROM reviewed_mandrel_lots)';
   case 'production_consumption_lines':return 'r.id IN (SELECT id FROM reviewed_spring_lines)';
   case 'stock_reservations':return `r.catalog_item_id=${sqlText(pair.source_id)} AND r.status='cancelled' AND r.source_type='cleanroom_request'
    AND EXISTS(SELECT 1 FROM warehouses w WHERE w.id=r.warehouse_id AND w.code='WH-CLEAN')
    AND NOT EXISTS(SELECT 1 FROM production_stock_allocations a WHERE a.reservation_id=r.id)`;
   default:return '';
  }
}

// Original ledger/count rows link by lot ID and are retained intact. Other
// references may pin the old catalog identity, including in frozen documents.
async function dependentReferences(db,pair) {
  const source=sqlText(pair.source_id),code=sqlText(pair.source_code);
  const columns = (await db.prepare(`SELECT t.name AS tableName,c.name AS columnName,
    EXISTS(SELECT 1 FROM pragma_foreign_key_list(t.name) f WHERE f."table"='inventory_catalog' AND f."from"=c.name) AS catalogForeignKey
    FROM sqlite_schema t CROSS JOIN pragma_table_info(t.name) c
    WHERE t.type='table' AND t.name NOT LIKE 'sqlite_%' ORDER BY t.name,c.cid`).all()).results;
  const byTable = new Map();
  for (const {tableName,columnName,catalogForeignKey} of columns) {
    if (originalRowTables.has(tableName)) continue;
    const column = `r.${sqlName(columnName)}`;
    let condition;
    if (catalogForeignKey||directCatalogColumn.test(columnName)) condition = `${column} IN (${source},${code})`;
    else if (directStockColumn.test(columnName)) {
      condition = `${column} IN (SELECT id FROM moving)`;
      if(pair.history_policy==='purchase-opening'&&tableName==='purchase_receipt_lines'&&columnName==='inventory_item_id')
        condition = `(${condition} AND r.id NOT IN (SELECT id FROM reviewed_purchase_lines))`;
    }
    else if (frozenTables.test(tableName)&&frozenColumn.test(columnName)) {
      condition = `(instr(${column},json_quote(${source}))>0 OR instr(${column},json_quote(${code}))>0
        OR EXISTS(SELECT 1 FROM moving WHERE instr(${column},json_quote(moving.id))>0))`;
    }
    if (condition) byTable.set(tableName,[...(byTable.get(tableName)||[]),condition]);
  }
  return [...byTable].map(([table,conditions]) => {
    const reviewed=reviewedMandrelReference(table,pair);
    return `EXISTS(SELECT 1 FROM ${sqlName(table)} r WHERE (${conditions.join(' OR ')})${reviewed?` AND NOT (${reviewed})`:''})`;
  }).join(' OR ');
}

const catalogFacts = `json_object('id',id,'code',code,'name',name,'unit',base_unit,'barcode',barcode,
  'active',is_active,'category',category,'description',description,'updatedAt',updated_at,
  'createdAt',created_at,'createdByUserId',created_by_user_id,'createdByName',created_by_name,'rowId',rowid)`;

const purchaseProof = `SELECT l.id,l.movement_id FROM purchase_receipt_lines l
  JOIN moving i ON i.id=l.inventory_item_id JOIN inventory_movements m ON m.id=l.movement_id AND m.item_id=i.id
  JOIN warehouses w ON w.id=i.warehouse_id
  JOIN purchase_receipts receipt ON receipt.id=l.receipt_id AND receipt.request_id=l.request_id
  JOIN purchase_requests request ON request.id=receipt.request_id
  JOIN audit_events evidence ON evidence.id='PURCHASE-RECEIPT-NO-LOT-'||l.id
    AND evidence.entity_id=l.id AND evidence.entity_type='purchase_receipt_line'
    AND evidence.area='purchase' AND evidence.action='receipt_lot_exemption'
  WHERE w.code='WH-CONS' AND l.catalog_item_id='' AND l.item_code='' AND l.request_line_id GLOB 'legacy:*'
    AND l.warehouse_id=i.warehouse_id AND l.supplier_name=i.supplier AND l.lot_number='' AND i.lot_number=''
    AND l.item_name=i.item_name AND l.unit=i.unit AND m.warehouse_id=i.warehouse_id
    AND m.movement_type='in' AND l.quantity>0 AND m.quantity=l.quantity AND m.lot_number=l.lot_number AND m.unit=l.unit
    AND evidence.after_data=json_object('warehouseCode',w.code,'lineId',l.id,'requestLineId',l.request_line_id,
      'receiptId',l.receipt_id,'requestId',l.request_id,'warehouseId',l.warehouse_id,'inventoryItemId',l.inventory_item_id,
      'movementId',l.movement_id,'quantityText',l.quantity_text)`;

async function protectedScopeQuery(db,scopedIds) {
  const purchaseIds=`SELECT receipt_id FROM purchase_receipt_lines WHERE inventory_item_id IN (${scopedIds})`;
  const requestIds=`SELECT request_id FROM purchase_receipt_lines WHERE inventory_item_id IN (${scopedIds})`;
  const consumptionIds=`SELECT receipt_id FROM production_consumption_lines WHERE item_id IN (${scopedIds})`;
  const tables=[['stock','inventory_items','id','id'],['movements','inventory_movements','item_id','id'],
    ['counts','inventory_count_lines','inventory_item_id','id'],['purchases','purchase_receipt_lines','inventory_item_id','id'],
    ['purchaseReceipts','purchase_receipts','id','id',purchaseIds],['purchaseRequests','purchase_requests','id','id',requestIds],
    ['cleanroom','cleanroom_material_request_lines','inventory_item_id','id'],['consumption','production_consumption_lines','item_id','id'],
    ['consumptionReceipts','production_consumption_receipts','id','id',consumptionIds],
    ['allocations','production_stock_allocations','item_id','reservation_id'],['assembly','assembly_flow_stock_entities','item_id','item_id']];
  const projections=await Promise.all(tables.map(async ([name,table,link,order,ids=scopedIds]) => {
    const {results}=await db.prepare(`PRAGMA table_info(${sqlName(table)})`).all();
    const fields=results.map(column=>column.name).filter(column=>table!=='inventory_items'||column!=='catalog_item_id');
    const row=`json_array(${fields.map(sqlName).join(',')})`;
    return `${sqlText(name)},json((SELECT json_group_array(json(${row})) FROM (
      SELECT * FROM ${sqlName(table)} WHERE ${sqlName(link)} IN (${ids}) ORDER BY ${sqlName(order)})))`;
  }));
  return `SELECT json_object(${projections.join(',')})`;
}

async function buildSnapshotQueries(db,pair) {
  const source=sqlText(pair.source_id),target=sqlText(pair.target_id);
  const codes=[pair.source_code,pair.target_code].map(sqlText).join(',');
  const applied=sqlText(applyAction);
  const both=`catalog_item_id IN (${source},${target})`;
  const scopedIds=`SELECT id FROM inventory_items WHERE ${both}`;
  const balances=`(SELECT json_group_array(json_object('warehouseId',warehouse_id,'quantity',qty)) FROM (
    SELECT warehouse_id,SUM(current_qty) AS qty FROM inventory_items WHERE ${both} GROUP BY warehouse_id ORDER BY warehouse_id))`;
  const protectedScope=await protectedScopeQuery(db,scopedIds);
  const references=await dependentReferences(db,pair);
  const bom=pair.history_policy==='tyvek' ? `(SELECT COUNT(*) FROM bom_lines b JOIN bom_revisions r ON r.id=b.bom_revision_id
    JOIN products p ON p.id=r.product_id WHERE p.code='BPD-12' AND p.is_active=1 AND r.status='active'
      AND r.revision_no=5 AND b.catalog_item_id=${target} AND b.item_code='ET056' AND b.unit='عدد' AND b.quantity=1)` : '1';
  const purchase=pair.history_policy==='purchase-opening';
  const mandrel=mandrelProof(pair);
  const snapshot=`WITH latest AS (SELECT * FROM ${inventoryConsolidationStatusView} WHERE source_id=${source}),
    moving AS (SELECT * FROM inventory_items WHERE catalog_item_id=${source}
      OR id IN (SELECT value FROM latest,json_each(latest.before_data,'$.lotIds') WHERE latest.action=${applied}))
    ${purchase?`,reviewed_purchase_lines AS (${purchaseProof})`:''}${mandrel}
    SELECT json_object(
      'revision',(SELECT revision FROM operation_revision WHERE id=1),
      'event',json((SELECT json_object('id',audit_id,'action',action,'before',json(before_data),'after',json(after_data)) FROM latest)),
      'source',json((SELECT ${catalogFacts} FROM inventory_catalog WHERE id=${source})),
      'target',json((SELECT ${catalogFacts} FROM inventory_catalog WHERE id=${target})),
      'duplicateCode',EXISTS(SELECT 1 FROM inventory_catalog WHERE upper(trim(code)) IN (${codes}) AND id NOT IN (${source},${target})),
      'oldRowIdOccupied',EXISTS(SELECT 1 FROM inventory_catalog WHERE rowid=(SELECT json_extract(before_data,'$.sourceCatalog.rowId') FROM latest WHERE action=${applied})),
      'approvedBom',${bom},
      'invalidLot',EXISTS(SELECT 1 FROM moving WHERE unit<>${sqlText(pair.unit)} OR item_name<>${sqlText(pair.source_name)}
        OR catalog_item_id<>CASE WHEN (SELECT action FROM latest)=${applied} THEN ${target} ELSE ${source} END),
      'invalidTargetUnit',EXISTS(SELECT 1 FROM inventory_items WHERE catalog_item_id=${target} AND unit<>${sqlText(pair.unit)}),
      'lots',json((SELECT json_group_array(json_object('id',id,'warehouse',warehouse_id,'quantity',current_qty,'unit',unit,
        'name',item_name,'lot',lot_number,'supplier',supplier,'barcode',barcode,'lastMovementAt',last_movement_at))
        FROM (SELECT * FROM moving ORDER BY id))),
      'movements',json((SELECT json_group_array(json_array(id,warehouse_id,quantity,unit,lot_number,movement_date,created_at,reference_no,movement_type))
        FROM (SELECT m.* FROM inventory_movements m JOIN moving i ON i.id=m.item_id ORDER BY m.id))),
      'counts',json((SELECT json_group_array(json_array(line.id,line.count_id,c.status,c.count_date,line.system_qty,
        line.actual_qty,line.variance_qty,line.counted_at,line.unit,line.lot_number))
        FROM (SELECT l.* FROM inventory_count_lines l JOIN moving i ON i.id=l.inventory_item_id ORDER BY l.id) line
        LEFT JOIN inventory_counts c ON c.id=line.count_id)),
      'purchaseEvidence',json(${purchase?'(SELECT json_group_array(movement_id) FROM (SELECT movement_id FROM reviewed_purchase_lines ORDER BY id))':"'[]'"}),
      'springEvidence',json(${mandrel?'(SELECT json_group_array(movement_id) FROM (SELECT movement_id FROM reviewed_spring_lines ORDER BY id))':"'[]'"}),
      'mandrelEvidence',${mandrel?'(SELECT COUNT(*) FROM reviewed_mandrel_lots)':'0'},
      'dependent',${references ? `(${references})` : '1'},
      'balances',printf('%s',${balances}),
      'byCode',json((SELECT json_group_array(json_object('warehouseId',warehouse_id,'catalogItemId',catalog_item_id,'quantity',qty)) FROM (
        SELECT warehouse_id,catalog_item_id,SUM(current_qty) AS qty FROM inventory_items WHERE ${both}
        GROUP BY warehouse_id,catalog_item_id ORDER BY warehouse_id,catalog_item_id))),
      'protectedScope',printf('%s',(${protectedScope}))
    )`;
  return {snapshot,balances,protectedScope};
}

async function fingerprint(value) {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),byte => byte.toString(16).padStart(2,'0')).join('');
}

function matches(entry,pair,side) {
  return entry?.id===pair[`${side}_id`]&&entry.code===pair[`${side}_code`]&&entry.name===pair[`${side}_name`]
    &&entry.barcode===pair[`${side}_barcode`]&&entry.category===pair[`${side}_category`]
    &&entry.unit===pair.unit&&entry.active===1;
}

function validSourceHistory(policy,state) {
  if(policy==='stock')return state.movements.length===0&&state.counts.length===0;
  if(policy==='tyvek')return state.movements.every(row=>row[8]==='initial_import')&&state.counts.every(row=>row[2]==='approved');
  if(policy==='purchase-opening')return state.purchaseEvidence.length===state.movements.length&&state.purchaseEvidence.length>0
    &&state.movements.every(row=>state.purchaseEvidence.includes(row[0]))&&state.counts.length===0;
  if(mandrelParents[policy])return state.mandrelEvidence===state.lots.length
    &&state.movements.every(row=>['adjust','count_adjustment_out'].includes(row[8])||state.springEvidence.includes(row[0]))
    &&state.counts.every(row=>['approved','draft'].includes(row[2]));
  return false;
}

const conflict = code => Response.json({code,error:'هویت، وابستگی یا وضعیت موجودی تغییر کرده است؛ پیش‌نمایش را تازه و مدارک کالا را تطبیق دهید.'},{status:409});

export async function consolidateInventoryCatalog(db,user,input) {
  if (!isSystemOwner(user)) return Response.json({error:'یکپارچه‌سازی شناسنامه فقط برای مالک سامانه فعال است.'},{status:403});
  const {mode,token,sourceCode} = input;
  if (!['preview','apply','reverse'].includes(mode)||typeof sourceCode!=='string'||(mode!=='preview'&&(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)))) {
    return Response.json({error:'کد قبلی کالا، پیش‌نمایش معتبر و نوع عملیات الزامی است.'},{status:400});
  }
  const pair=await db.prepare(`SELECT * FROM ${pairView} WHERE source_code=?`).bind(sourceCode.trim().toUpperCase()).first();
  if(!pair)return Response.json({error:'این شناسنامه در فهرست موارد بررسی‌شدهٔ یکپارچه‌سازی نیست.'},{status:404});
  const sourceId=pair.source_id,targetId=pair.target_id;
  const targetCode=pair.target_code;
  const {snapshot,balances,protectedScope}=await buildSnapshotQueries(db,pair);
  const data = (await db.prepare(`SELECT (${snapshot}) AS state`).first()).state;
  const state = JSON.parse(data);
  const isApplied = state.event?.action===applyAction;
  const reverse = mode==='reverse';
  const before = state.event?.before;
  const sourceOK = isApplied ? !state.source&&matches(before?.sourceCatalog,pair,'source')&&Number.isSafeInteger(before.sourceCatalog.rowId)
    : matches(state.source,pair,'source');
  if (!sourceOK||!matches(state.target,pair,'target')||state.duplicateCode||state.approvedBom!==1) return conflict('INVENTORY_CONSOLIDATION_IDENTITY_MISMATCH');
  if (mode==='apply'&&isApplied&&token===before.token) return Response.json({state:'already-applied'});
  if (reverse&&state.event?.action===reverseAction&&token===state.event.after.token) return Response.json({state:'already-reversed'});

  const factsFingerprint = await fingerprint(JSON.stringify({lots:state.lots,movements:state.movements,counts:state.counts}));
  if (!state.lots.length||state.invalidLot||state.invalidTargetUnit||state.dependent||!validSourceHistory(pair.history_policy,state)||!Number.isSafeInteger(state.revision)
    || (isApplied&&factsFingerprint!==before.factsFingerprint)) {
    return conflict('INVENTORY_CONSOLIDATION_DEPENDENCY_CONFLICT');
  }
  const reviewedToken = await fingerprint(data);
  if (mode==='preview') return Response.json({state:isApplied?'applied':'ready',token:reviewedToken,sourceCode:pair.source_code,targetCode,
    unit:pair.unit,balances:JSON.parse(state.balances),byCode:state.byCode});
  if (isApplied!==reverse||reviewedToken!==token) return conflict('INVENTORY_CONSOLIDATION_STALE');

  const auditId=`AUD-${crypto.randomUUID()}`;
  const eventAction=reverse?reverseAction:applyAction;
  const lotIds=state.lots.map(row=>row.id);
  const auditBefore=JSON.stringify(reverse?{receiptId:state.event.id,sourceId,targetId}:{lotIds,factsFingerprint,sourceCatalog:state.source,token});
  const auditAfter=JSON.stringify({sourceCode:pair.source_code,targetCode,sourceId,targetId,token,lotCount:lotIds.length});
  const audit = db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
    VALUES(?,'inventory',?,'inventory_catalog',?,?,?,?,?,?)`).bind(auditId,eventAction,sourceId,
    `${reverse?'برگشت یکپارچه‌سازی شناسنامه':'یکپارچه‌سازی شناسنامه'} ${pair.source_code} / ${targetCode}`,
    auditBefore,auditAfter,user.id,user.displayName);
  const changeLinks = db.prepare('UPDATE inventory_items SET catalog_item_id=? WHERE catalog_item_id=? AND id IN (SELECT value FROM json_each(?))')
    .bind(reverse?sourceId:targetId,reverse?targetId:sourceId,JSON.stringify(lotIds));
  const removeLegacy = db.prepare('DELETE FROM inventory_catalog WHERE id=? AND code=? AND is_active=1').bind(sourceId,pair.source_code);
  const restoreLegacy = () => {
    const catalog=before.sourceCatalog;
    const rowId=state.oldRowIdOccupied?null:catalog.rowId;
    return db.prepare(`INSERT INTO inventory_catalog(rowid,id,code,name,base_unit,barcode,is_active,category,description,updated_at,created_at,created_by_user_id,created_by_name)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(rowId,catalog.id,catalog.code,catalog.name,catalog.unit,catalog.barcode,catalog.active,
      catalog.category,catalog.description,catalog.updatedAt,catalog.createdAt,catalog.createdByUserId,catalog.createdByName);
  };
  // A logical restore can reuse the retired row's SQLite slot for another
  // master. Restore the exact business ID and fields without touching it.
  const omitRowId=reverse&&state.oldRowIdOccupied;
  const expectedSource=reverse?{...before.sourceCatalog}:null;
  if(omitRowId)delete expectedSource.rowId;
  const verify = db.prepare(`SELECT CASE WHEN (${protectedScope})=? AND ${balances}=?
    AND (SELECT ${catalogFacts} FROM inventory_catalog WHERE id=?)=?
    AND (SELECT ${omitRowId?`json_remove(${catalogFacts},'$.rowId')`:catalogFacts} FROM inventory_catalog WHERE id=?) IS ?
    AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(trim(code))=?)=?
    AND (SELECT COUNT(*) FROM inventory_items WHERE catalog_item_id=? AND id IN (SELECT value FROM json_each(?)))=?
    AND (SELECT COUNT(*) FROM inventory_items WHERE catalog_item_id=?)=?
    AND EXISTS(SELECT 1 FROM ${inventoryConsolidationStatusView} WHERE source_id=? AND audit_id=? AND action=? AND before_data=? AND after_data=?)
    THEN 1 ELSE json('INVENTORY_CONSOLIDATION_POSTCONDITION') END`).bind(state.protectedScope,state.balances,targetId,JSON.stringify(state.target),
    sourceId,expectedSource?JSON.stringify(expectedSource):null,pair.source_code,Number(reverse),reverse?sourceId:targetId,JSON.stringify(lotIds),
    lotIds.length,sourceId,reverse?lotIds.length:0,sourceId,auditId,eventAction,auditBefore,auditAfter);
  await db.batch([
    db.prepare(`SELECT CASE WHEN (${snapshot})=? THEN 1 ELSE json('INVENTORY_CONSOLIDATION_CONFLICT') END`).bind(data),
    ...(reverse?[audit,restoreLegacy(),changeLinks]:[changeLinks,removeLegacy,audit]),
    verify,
  ]);
  return Response.json({state:reverse?'reversed':'applied',sourceCode:pair.source_code,targetCode,lots:lotIds.length});
}
