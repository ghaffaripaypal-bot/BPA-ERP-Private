import {approvedBomUnitConversion} from './bom-unit-approvals.mjs';

const movementType='production_consume';
const validQuantity=quantity=>typeof quantity==='number'&&Number.isFinite(quantity);
const sameQuantity=(a,b)=>validQuantity(a)&&validQuantity(b)&&Math.abs(a-b)<1e-8;

function groupBy(rows,key){
  const groups=new Map();
  for(const row of rows){
    const id=key(row);
    const group=groups.get(id)||[];
    group.push(row);
    groups.set(id,group);
  }
  return groups;
}

function sourceDetail(row,kind,canRead){
  if(!canRead)return {kind,quantity:null,unit:'',restricted:true};
  return {kind,quantity:validQuantity(row.quantity)?row.quantity:null,unit:row.unit||'',
    ...(row.documentLabel?{documentLabel:row.documentLabel}:{}),
    ...(kind==='request'&&row.documentId?{href:'/?view=cleanroom-requests&cleanroom='+encodeURIComponent(row.documentId)}:{}),
    ...(kind==='receipt'&&row.moduleRecordId?{href:'/?view=module&moduleRecord='+encodeURIComponent(row.moduleRecordId)}:{})};
}

function sameDocumentMovement(event,movement){
  return movement?.movementType===movementType&&movement.itemId===event.itemId
    &&movement.warehouseId===event.warehouseId&&Boolean(event.itemId&&event.warehouseId)
    &&movement.unit===event.unit&&sameQuantity(-movement.quantity,event.quantity);
}

function normalizedMovement(movement,line,unit){
  if(!movement.unit||!unit)return null;
  if(movement.unit===unit)return -movement.quantity;
  const approval=approvedBomUnitConversion(line.catalogCode,movement.unit,unit);
  return approval?-movement.quantity*approval.factor:null;
}

function simpleActual(rows){
  const names=rows.map(row=>row.itemName).filter(Boolean).sort();
  const units=rows.map(row=>row.unit||'').sort();
  return {itemName:names.at(-1),minUnit:units[0],unit:units.at(-1),
    actualQty:rows.reduce((total,row)=>total+Number(row.quantity||0),0)};
}

function requestMovements(rows,line){
  const movements=[];
  const ordinary=[];
  for(const row of rows){
    if(row.requestRevisionId!==line.bomRevisionId||!row.documentId)
      return {reason:'identity'};
    if(!row.itemCatalogId)return {reason:'provenance'};
    if(row.itemCatalogId!==line.catalogItemId)return {reason:'identity'};
    if(row.optionalBridgeCount>1)return {reason:'provenance'};
    const bridge=row.optionalMovement;
    if(bridge){
      if(bridge.recordId!==row.workflowId||bridge.status!=='applied'||!['workflow','module'].includes(bridge.sourceType)
        ||bridge.itemId!==row.itemId||bridge.warehouseId!==row.warehouseId||bridge.catalogItemId!==line.catalogItemId
        ||bridge.unit!==row.unit||!sameQuantity(bridge.quantity,row.quantity)
        ||!sameDocumentMovement(row,bridge.movement)||bridge.movement.referenceNo!==bridge.recordId)
        return {reason:'provenance'};
      movements.push(bridge.movement);
    }else if(row.workflowOwned&&!row.eventId.startsWith('PCASC-'))ordinary.push(row);
    else return {reason:'provenance'};
  }

  // The writer's exact workflow and stock reference owns the whole event group.
  // Amounts verify its completeness, never select a similar movement.
  const byUnitAndQuantity=(a,b)=>a.unit.localeCompare(b.unit)||a.quantity-b.quantity;
  for(const group of groupBy(ordinary,row=>JSON.stringify([row.workflowId,row.itemId])).values()){
    const ledger=group[0].workflowMovements;
    if(!ledger.length||ledger.length!==group.length)return {reason:'provenance'};
    if([...group,...ledger].some(event=>!event.unit||!validQuantity(event.quantity)||event.quantity===0))return {reason:'unit'};
    const events=[...group].sort(byUnitAndQuantity);
    const signed=[...ledger].sort((a,b)=>a.unit.localeCompare(b.unit)||b.quantity-a.quantity);
    if(!events.every((event,index)=>sameDocumentMovement(event,signed[index])))
      return {reason:'provenance'};
    movements.push(...ledger);
  }
  return {movements};
}

export function mergeAssemblyVarianceActuals(lines,requestRows,receiptRows,access){
  const requests=groupBy(requestRows,row=>row.bomLineId);
  const receipts=groupBy(receiptRows.flatMap(row=>row.candidateIds.map(candidate=>({...row,candidate}))),row=>row.candidate);
  const actuals=new Map();
  for(const line of lines){
    const request=requests.get(line.id)||[], receipt=receipts.get(line.id)||[];
    if(!request.length){
      const assigned=receipt.filter(row=>row.candidateIds.length===1);
      if(assigned.length)actuals.set(line.id,simpleActual(assigned));
      continue;
    }
    const base=simpleActual(request);
    if(!receipt.length){
      actuals.set(line.id,base);
      continue;
    }

    const details=[
      ...(access.request?request.map(row=>sourceDetail(row,'request',Boolean(row.documentId))):[sourceDetail(null,'request',false)]),
      ...(access.receipt?receipt.map(row=>sourceDetail(row,'receipt',true)):[sourceDetail(null,'receipt',false)]),
    ];
    const itemName=access.request&&request.every(row=>row.documentId)?base.itemName:'';
    const unresolved=reason=>actuals.set(line.id,{itemName,unit:line.actualTargetUnit,minUnit:line.actualTargetUnit,
      actualQty:null,actualUnknownReason:reason,actualSources:details});
    if(!line.catalogItemId||receipt.some(row=>row.candidateIds.length!==1||row.catalogItemId!==line.catalogItemId)){
      unresolved('identity');
      continue;
    }
    const proof=requestMovements(request,line);
    if(!proof.movements){
      unresolved(proof.reason);
      continue;
    }
    if(!receipt.every(row=>row.stockCatalogItemId===line.catalogItemId
      &&row.movement?.referenceNo===row.moduleRecordId&&sameDocumentMovement(row,row.movement)
      &&row.quantity>0)){
      unresolved('provenance');
      continue;
    }
    const requestById=new Map(proof.movements.map(move=>[move.id,move]));
    const receiptById=new Map(receipt.map(row=>[row.movement.id,row.movement]));
    if(requestById.size!==proof.movements.length||receiptById.size!==receipt.length){
      unresolved('provenance');
      continue;
    }
    const once=new Map([...requestById,...receiptById]);
    const unit=line.actualTargetUnit;
    const normalized=[...once.values()].map(movement=>normalizedMovement(movement,line,unit));
    if(normalized.some(quantity=>quantity===null)){
      unresolved('unit');
      continue;
    }
    actuals.set(line.id,{itemName,actualQty:normalized.reduce((total,value)=>total+value,0),
      unit,minUnit:unit,actualSources:details});
  }
  return actuals;
}

// A carton recipe records omissions for its own pinned BOM, never for a newer
// or older revision of the same product. Duplicate or malformed metadata
// cannot make an unmarked batch disappear from the standard.
export function packagingStandardApplies(batchAlias,lineAlias){
  return `NOT EXISTS (
    SELECT 1 FROM packaging_carton_stages carton,
      json_each(CASE WHEN json_valid(carton.recipe_json) THEN carton.recipe_json ELSE '{}' END,'$.authenticityExcludedBomLineIds') omitted
    WHERE carton.packaging_batch_id=${batchAlias}.id AND ${batchAlias}.bom_revision_id=${lineAlias}.bom_revision_id
      AND typeof(omitted.key)='integer' AND omitted.type='text' AND omitted.value=${lineAlias}.id
  )`;
}

function movementFrom(row){
  if(!row.moveId)return null;
  return {id:row.moveId,movementType:row.moveType,itemId:row.moveItemId,warehouseId:row.moveWarehouseId,
    unit:row.moveUnit,quantity:row.moveQuantity,referenceNo:row.moveReferenceNo};
}

const movementFields=`v.id as moveId,v.movement_type as moveType,v.item_id as moveItemId,
  v.warehouse_id as moveWarehouseId,v.unit as moveUnit,v.quantity as moveQuantity,v.reference_no as moveReferenceNo`;

export async function readAssemblyVarianceRequestActuals(d1,order,receiptCandidates){
  const simple=await d1.prepare(`SELECT l.bom_line_id as bomLineId,a.item_name as itemName,a.unit,a.quantity
    FROM assembly_consumptions a JOIN cleanroom_material_request_lines l ON l.id=a.request_line_id
    WHERE a.production_order_id=?`).bind(order.id).all();
  const overlapping=[...new Set((simple.results||[]).map(row=>row.bomLineId).filter(id=>receiptCandidates.has(id)))];
  if(!overlapping.length)return simple.results||[];
  const optional=await d1.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('production_consumption_receipts','production_consumption_lines')").first();
  const bridgeFields=optional?.n===2?`, bridge.n as optionalBridgeCount,
    h.record_id as pcRecordId,h.source_type as pcSourceType,h.status as pcStatus,
    pc.id as pcId,pc.item_id as pcItemId,pc.warehouse_id as pcWarehouseId,pc.catalog_item_id as pcCatalogItemId,
    pc.unit as pcUnit,pc.quantity as pcQuantity,${movementFields}`:'';
  const bridgeCTE=optional?.n===2?`, optionalBridge AS (
    SELECT pc.assembly_consumption_id AS eventId, MIN(pc.id) AS lineId, COUNT(*) AS n
    FROM production_consumption_lines pc JOIN scoped s ON s.eventId=pc.assembly_consumption_id GROUP BY pc.assembly_consumption_id
  )`:'';
  const bridgeJoins=optional?.n===2?`LEFT JOIN optionalBridge bridge ON bridge.eventId=s.eventId
    LEFT JOIN production_consumption_lines pc ON pc.id=bridge.lineId
    LEFT JOIN production_consumption_receipts h ON h.id=pc.receipt_id LEFT JOIN inventory_movements v ON v.id=pc.movement_id`:'';
  const result=await d1.prepare(`WITH scoped AS MATERIALIZED (
    SELECT a.rowid as eventOrder,a.id as eventId,l.bom_line_id as bomLineId,a.item_name as itemName,a.unit,a.quantity,
    a.workflow_record_id as workflowId,r.id as documentId,r.request_no as documentLabel,r.bom_revision_id as requestRevisionId,
    i.id as itemId,i.warehouse_id as warehouseId,i.catalog_item_id as itemCatalogId,w.id IS NOT NULL as workflowOwned
    FROM assembly_consumptions a JOIN cleanroom_material_request_lines l ON l.id=a.request_line_id
    LEFT JOIN cleanroom_material_requests r ON r.id=l.request_id AND r.id=a.cleanroom_request_id AND r.production_order_id=a.production_order_id
    LEFT JOIN inventory_items i ON i.id='CRASM-'||l.id
    LEFT JOIN workflow_records w ON w.id=a.workflow_record_id AND w.form_type='production' AND w.cleanroom_request_id=r.id
      AND w.work_order_code IN (?,?) AND w.bom_revision_id=r.bom_revision_id
    WHERE a.production_order_id=? AND l.bom_line_id IN (SELECT value FROM json_each(?))
  ), workflowScopes AS (
    SELECT DISTINCT workflowId,itemId FROM scoped WHERE workflowOwned AND itemId IS NOT NULL
  ), ledger AS (
    SELECT scope.workflowId,scope.itemId,json_group_array(json_object('id',v.id,'movementType',v.movement_type,
      'itemId',v.item_id,'warehouseId',v.warehouse_id,'unit',v.unit,'quantity',v.quantity,'referenceNo',v.reference_no)) AS entries
    FROM inventory_movements v JOIN workflowScopes scope ON scope.workflowId=v.reference_no AND scope.itemId=v.item_id
    WHERE v.movement_type='production_consume' GROUP BY scope.workflowId,scope.itemId
  )${bridgeCTE}
    SELECT s.*,COALESCE(ledger.entries,'[]') AS workflowMovements ${bridgeFields}
    FROM scoped s LEFT JOIN ledger ON ledger.workflowId=s.workflowId AND ledger.itemId=s.itemId
    ${bridgeJoins} ORDER BY s.eventOrder`).bind(order.id,order.orderCode,order.id,JSON.stringify(overlapping)).all();
  const details=(result.results||[]).map(row=>({...row,workflowMovements:JSON.parse(row.workflowMovements),
    optionalMovement:row.pcId?{recordId:row.pcRecordId,status:row.pcStatus,sourceType:row.pcSourceType,
      itemId:row.pcItemId,warehouseId:row.pcWarehouseId,catalogItemId:row.pcCatalogItemId,
      unit:row.pcUnit,quantity:row.pcQuantity,movement:movementFrom(row)}:null}));
  const detailedLines=new Set(overlapping);
  return [...(simple.results||[]).filter(row=>!detailedLines.has(row.bomLineId)),...details];
}

export async function readModuleReceiptVarianceActuals(d1,order,assemblyLineIds,amended=false){
  if(!assemblyLineIds.length)return [];
  const tables=await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('assembly_module_receipts','module_records')").bind().all();
  const names=new Set((tables.results||[]).map(row=>row.name));
  if(!names.has('assembly_module_receipts')||!names.has('module_records'))return [];
  const revision=amended?`COALESCE((
    SELECT c.source_revision_id FROM bom_plan_cutovers c WHERE c.scope='order' AND c.entity_id=o.id
      AND m.rowid<=c.module_watermark ORDER BY c.rowid LIMIT 1),o.bom_revision_id)`:'o.bom_revision_id';
  // The chosen BOM is pinned to the module's order segment. Name-only legacy
  // rows keep their single-source fallback but cannot prove material identity.
  const result=await d1.prepare(`SELECT a.*,stock.catalog_item_id as stockCatalogItemId,${movementFields},(
      SELECT json_group_array(candidate.id) FROM bom_lines candidate WHERE candidate.bom_revision_id=a.bomRevisionId
        AND candidate.id IN (SELECT value FROM json_each(?))
        AND CASE WHEN a.catalogItemId IS NOT NULL THEN candidate.catalog_item_id=a.catalogItemId
          ELSE candidate.item_name=a.matchName END
    ) as candidateIds
    FROM (
      SELECT ${revision} as bomRevisionId,m.id as moduleRecordId,r.id as documentLabel,
        NULLIF(json_extract(allocation.value,'$.catalogItemId'),'') as catalogItemId,
        json_extract(allocation.value,'$.itemId') as itemId,json_extract(allocation.value,'$.warehouseId') as warehouseId,
        json_extract(allocation.value,'$.movementId') as movementId,
        json_extract(allocation.value,'$.itemName') as itemName,
        COALESCE(json_extract(allocation.value,'$.itemName'),json_extract(allocation.value,'$.name')) as matchName,
        json_extract(allocation.value,'$.unit') as unit, json_extract(allocation.value,'$.quantity') as quantity
      FROM assembly_module_receipts r
      JOIN module_records m ON m.id=r.record_id
      JOIN production_orders o ON o.id=? AND (m.work_order=o.order_code OR m.work_order=o.id)
      JOIN json_each(r.receipt_json,'$.allocations') allocation
      WHERE r.revision_no=(SELECT MAX(latest.revision_no) FROM assembly_module_receipts latest WHERE latest.record_id=r.record_id)
        AND COALESCE(json_extract(r.receipt_json,'$.status'),'')<>'cancelled'
        AND json_extract(allocation.value,'$.kind')='direct'
    ) a LEFT JOIN inventory_movements v ON v.id=a.movementId
    LEFT JOIN inventory_items stock ON stock.id=a.itemId AND stock.warehouse_id=a.warehouseId`).bind(JSON.stringify(assemblyLineIds),order.id).all();
  return (result.results||[]).map(row=>({...row,candidateIds:JSON.parse(row.candidateIds),movement:movementFrom(row)}));
}
