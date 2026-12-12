import {sterileGateReportSql} from './sterile-gate-report.mjs';
import {flowFilter} from './flow-report.mjs';
import {workDatePredicate,workDateRangeValues} from './management-report-filters.mjs';
import {readyProducts} from './ready-product-packaging-policy.mjs';
// All identifiers below are application constants. Request values are bound.
const fields={
 bomCutovers:['order_id','revision_id','processed'],
 products:['id','code','name'],orders:['id','order_code','plan_id','product_name','bom_revision_id','bom_revision_no','work_date','target_count','status'],plans:['id','plan_code','target_count','start_date','due_date'],
 declarations:['id','record_mode','work_order_code','product_name','work_date','accepted_count','repaired_count','total_count','scrap_count','result','bom_revision_id'],
 injections:['id','injection_material_request_id','product_name','work_date','accepted_count','repaired_count','scrap_count','material_kg','result'],
 modules:['id','record_mode','work_order','product_name','module_name','work_date','shift','repaired_count','repair_pending_count','healthy_count','scrap_count','scrap_details'],
 ncrs:['id','ncr_no','source_release_id','product_name','lot_number','unit','created_at','followup_release_id','disposition','status','rejected_qty'],
 checks:['id','source_release_id','product_name','lot_number','received_qty','sample_size','accepted_qty','rejected_qty','result','inspected_at','finalized_release'],
 releases:['id','lot_number','release_no','source_type','source_record_id','target_warehouse_id','item_name','unit','quantity','status','received_at','created_at'],
 receipts:['source_release_id','declared_qty','received_qty','discrepancy_reason','received_at'],
 batches:['id','batch_no','source_release_id','source_workflow_record_id','source_inventory_item_id','product_name','bom_revision_id','bom_revision_no','packed_qty','scrap_qty','returned_to_assembly_qty','delivered_qty','box_scrap_qty','carton_scrap_qty','discrepancy_qty','packaging_date','status'],
 movements:['id','reference_no','movement_type','warehouse_id','item_id','item_name','unit','quantity','lot_number','movement_date'],
 operationDetails:['record_id','details_json'],
 dispatches:['id','dispatch_no','inventory_item_id','warehouse_id','item_name','unit','quantity','lot_number','dispatch_date','dispatch_time','status','movement_id','actualExitAt','gatePermitNo','gateActorName'],
 warehouses:['id','code','name','is_active','warehouse_type'],items:['id','catalog_item_id','warehouse_id','item_name','unit','current_qty'],
 reservations:['id','source_type','source_id','warehouse_id','catalog_item_id','item_name','quantity','fulfilled_qty','status'],allocations:['reservation_id','item_id','unit','kind','entity_key','bom_revision_id'],
 revisions:['id','product_id','revision_no'],bom:['id','bom_revision_id','section','item_name','item_code','catalog_item_id','quantity','unit','notes'],catalog:['id','code','name','base_unit','is_active'],el009Policies:['order_id','policy'],el009LinePolicies:['line_id','policy'],
 entities:['version_id','entity_key','name','family','kind','catalog_id','catalog_code','unit','stock_status'],edges:['version_id','parent_key','component_key','quantity'],routes:['record_id','version_id','entity_key'],readyAllocations:['workflow_id','module_id','item_id','quantity'],
 programs:['id','product_name','part_name','target_count','status','start_date','created_at','superseded_by'],injectionLinks:['program_row_id','order_id','bom_revision_id','catalog_item_id'],materialLinks:['request_id','program_row_id'],materialRequests:['id','request_no','requested_kg','delivered_kg','consumed_kg','request_date','delivered_at','status'],
 supplyRequests:['id','request_no','production_order_id','product_name','status','completed_at','created_at'],supplyLines:['id','request_id','bom_line_id','item_name','item_code','inventory_item_id','unit','requested_qty','delivered_qty'],
 waste:['id','workflow_record_id','item_name','quantity','reason'],processing:['release_id','declared_quantity','received_quantity','scrap_quantity','created_at'],processingEvents:['id','release_id','stage','good','scrap','reason','work_date'],
 consumptions:['id','packaging_batch_id','bom_line_id','inventory_item_id','item_name','unit','quantity'],readyEvidence:['packaging_batch_id','product_code','rule_version'],transfers:['id','transfer_no','source_warehouse_id','target_warehouse_id','item_id','item_name','quantity','unit','status','received_at','catalog_item_id','ready_product_code','ready_product_name','source_item_unit']
};
const jsonRows=(key,from,where='1')=>`'${key}',json((SELECT json_group_array(json_object(${fields[key].map(c=>`'${c}',t.${c}`).join(',')})) FROM ${from} t WHERE ${where}))`;

function idSet(rows,...keys){
 const s=new Set();
 for(const row of rows||[])for(const key of keys){
  const v=row[key];
  if(v!=null&&v!=='')s.add(String(v));
 }
 return s;
}
function hasId(s,v){return v!=null&&v!==''&&s.has(String(v));}
function pick(rows,key,allowed){return (rows||[]).filter(row=>hasId(allowed,row[key]));}
/* 13 scoped CTE refs is the measured maximum on SQLite 3.54 (node:sqlite). Live Liara is better-sqlite3 13.0.3 / 3.53.4. Remaining arrays are unfiltered base tables; JS keeps the same ancestor-closure membership. */
function scopeFlowSnapshot(snap,product){
 const orderIds=idSet(snap.orders,'id');
 const planIds=idSet(snap.orders,'plan_id');
 const declIds=idSet(snap.declarations,'id');
 const cancelled=new Set(snap.cancelledModuleIds||[]);
 delete snap.cancelledModuleIds;
 snap.modules=(snap.modules||[]).filter(row=>!cancelled.has(row.id));
 const moduleIds=idSet(snap.modules,'id');
 const injectionIds=idSet(snap.injections,'id');
 const releaseIds=idSet(snap.releases,'id');
 const releaseNos=idSet(snap.releases,'release_no');
 const batchIds=idSet(snap.batches,'id');
 const batchNos=idSet(snap.batches,'batch_no');
 const dispatchNos=idSet(snap.dispatches,'dispatch_no');
 const supplyIds=idSet(snap.supplyRequests,'id');
 const supplyNos=idSet(snap.supplyRequests,'request_no');
 const transferNos=idSet(snap.transfers,'transfer_no');
 const itemIds=idSet(snap.items,'id');
 const requestIds=idSet(snap.materialRequests,'id');
 const programIds=idSet(snap.programs,'id');
 snap.bomCutovers=pick(snap.bomCutovers,'order_id',orderIds);
 const revisionIds=new Set([...idSet(snap.bomCutovers,'revision_id'),...idSet(snap.orders,'bom_revision_id'),...idSet(snap.batches,'bom_revision_id')]);
 const movementNos=new Set([...releaseNos,...batchNos,...dispatchNos,...supplyNos,...moduleIds,...declIds,...transferNos]);
 snap.plans=pick(snap.plans,'id',planIds);
 snap.movements=(snap.movements||[]).filter(t=>hasId(movementNos,t.reference_no));
 const allocReservationIds=idSet((snap.allocations||[]).filter(a=>hasId(itemIds,a.item_id)),'reservation_id');
 snap.reservations=(snap.reservations||[]).filter(t=>{
  if(!product)return true;
  if(hasId(orderIds,t.source_id)||hasId(allocReservationIds,t.id))return true;
  return (snap.items||[]).some(i=>i.warehouse_id===t.warehouse_id&&(i.catalog_item_id===t.catalog_item_id||t.catalog_item_id===''));
 });
 snap.allocations=pick(snap.allocations,'item_id',itemIds);
 snap.revisions=pick(snap.revisions,'id',revisionIds);
 snap.bom=pick(snap.bom,'bom_revision_id',revisionIds);
 snap.el009Policies=pick(snap.el009Policies,'order_id',orderIds);
 snap.el009LinePolicies=pick(snap.el009LinePolicies,'line_id',idSet(snap.bom,'id'));
 snap.routes=pick(snap.routes,'record_id',moduleIds);
 snap.readyAllocations=pick(snap.readyAllocations,'workflow_id',declIds);
 snap.injectionLinks=pick(snap.injectionLinks,'program_row_id',programIds);
 snap.materialLinks=pick(snap.materialLinks,'request_id',requestIds);
 snap.supplyLines=pick(snap.supplyLines,'request_id',supplyIds);
 snap.waste=pick(snap.waste,'workflow_record_id',declIds);
 snap.processing=pick(snap.processing,'release_id',releaseIds);
 snap.processingEvents=pick(snap.processingEvents,'release_id',releaseIds);
 snap.consumptions=pick(snap.consumptions,'packaging_batch_id',batchIds);
 snap.readyEvidence=pick(snap.readyEvidence,'packaging_batch_id',batchIds);
 if(snap.optionalReceipts){
  const recordIds=new Set([...declIds,...moduleIds]);
  snap.optionalReceipts=pick(snap.optionalReceipts,'record_id',recordIds);
  const receiptIds=idSet(snap.optionalReceipts,'id');
  if(snap.optionalLines)snap.optionalLines=pick(snap.optionalLines,'receipt_id',receiptIds);
 }
 if(snap.injectionAllocations)snap.injectionAllocations=pick(snap.injectionAllocations,'workflow_record_id',injectionIds);
 if(snap.injectionWorkflowPrograms)snap.injectionWorkflowPrograms=pick(snap.injectionWorkflowPrograms,'workflow_record_id',injectionIds);
 return snap;
}

export async function readFlowSnapshot(db,rawScope,user){
 const scope=flowFilter(new URLSearchParams(rawScope));
 const hasConsumption=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='production_consumption_receipts'").first();
 const hasOperationDetails=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='record_operation_details'").first();
 const hasInjectionAllocations=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_material_allocations'").first();
 const hasPlanSuccessions=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_plan_successions'").first();
 const hasWorkflowProgramLinks=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_workflow_program_links'").first();
 const hasEl009Policy=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='el009_order_policy'").first();
 const hasEl009LinePolicy=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='el009_line_policy'").first();
 const range=(column,stamp=false)=>{
  if(!scope.from&&!scope.to)return '1';
  if(stamp)return `((s.utcStart='' OR datetime(${column})>=s.utcStart) AND (s.utcEnd='' OR datetime(${column})<s.utcEnd))`;
  return workDatePredicate(column,'s');
 };
 const optionalActivity=alias=>hasConsumption?` OR EXISTS(SELECT 1 FROM production_consumption_receipts cr JOIN production_consumption_lines cl ON cl.receipt_id=cr.id JOIN inventory_movements cm ON cm.id=cl.movement_id WHERE cr.record_id=${alias}.id AND ${range('cm.movement_date')})`:'';
 const product=(x)=>`(s.product='' OR ${x}=s.product)`;
 const ctes=`WITH settings(product,leapYears,fromDay,toDay,utcStart,utcEnd) AS (VALUES(?,?,?,?,?,?)),
 ready_def AS (SELECT json_extract(value,'$.code') code,json_extract(value,'$.bulkCodes') bulk_codes,json_extract(value,'$.legacyCatalogId') legacy_id FROM json_each(?)),
 ready_catalog AS (SELECT rd.code,c.id catalog_id FROM ready_def rd JOIN inventory_catalog c ON c.code IN(SELECT value FROM json_each(rd.bulk_codes)) CROSS JOIN settings s WHERE c.is_active=1 AND c.base_unit='عدد' AND (c.code<>'ITM-E72434FC' OR c.id=rd.legacy_id) AND (SELECT COUNT(*) FROM inventory_catalog cc WHERE cc.code IN(SELECT value FROM json_each(rd.bulk_codes)))=1 AND (s.product='' OR EXISTS(SELECT 1 FROM products p WHERE p.code=rd.code AND p.name=s.product))),
 scoped_ncr AS MATERIALIZED (
  SELECT n.* FROM quality_nonconformities n CROSS JOIN settings s
  WHERE ${product('n.product_name')} AND (n.source_release_id<>'' OR n.followup_release_id<>'') AND (
   ${range('n.created_at',true)} OR EXISTS (
    SELECT 1 FROM quality_releases r WHERE r.source_record_id=n.id AND (
     ${range('r.created_at',true)} OR ${range('r.received_at',true)}
     OR EXISTS(SELECT 1 FROM qc_inspections i WHERE i.source_release_id=r.id AND ${range('i.inspected_at',true)})
     OR EXISTS(SELECT 1 FROM inventory_movements m WHERE m.reference_no=r.release_no AND ${range('m.movement_date')})
    )
   )
  )
 ),
 ncr_orders AS (SELECT w.work_order_code FROM scoped_ncr n JOIN quality_releases r ON r.id=n.source_release_id
  JOIN workflow_records w ON w.id=r.source_record_id WHERE r.source_type='production' AND w.form_type='production' AND w.work_order_code<>''),
 scoped_orders AS (SELECT o.* FROM production_orders o CROSS JOIN settings s WHERE ${product('o.product_name')} AND (
 ${range('o.work_date')} OR o.order_code IN ncr_orders OR o.id IN ncr_orders OR EXISTS(SELECT 1 FROM workflow_records w WHERE (w.work_order_code=o.order_code OR w.work_order_code=o.id) AND (${range('w.work_date')} OR EXISTS(SELECT 1 FROM quality_releases q LEFT JOIN packaging_receipts r ON r.source_release_id=q.id LEFT JOIN packaging_batches b ON b.source_release_id=q.id WHERE q.source_record_id=w.id AND (${range('r.received_at',true)} OR ${range('b.packaging_date')}))))
 OR EXISTS(SELECT 1 FROM module_records m WHERE (m.work_order=o.order_code OR m.work_order=o.id) AND ${range('m.work_date')})
 OR EXISTS(SELECT 1 FROM workflow_records w LEFT JOIN packaging_batches b ON b.source_workflow_record_id=w.id JOIN quality_releases q ON (q.source_type='production' AND q.source_record_id=w.id) OR (q.source_type='packaging' AND q.source_record_id=b.id) WHERE (w.work_order_code=o.order_code OR w.work_order_code=o.id) AND (${range('q.received_at',true)} OR EXISTS(SELECT 1 FROM inventory_movements mv WHERE mv.reference_no=q.release_no AND mv.warehouse_id=q.target_warehouse_id AND ${range('mv.movement_date')})))
 OR EXISTS(SELECT 1 FROM cleanroom_material_requests cr WHERE cr.production_order_id=o.id AND (${range('cr.completed_at',true)} OR EXISTS(SELECT 1 FROM inventory_movements mv WHERE mv.reference_no=cr.request_no AND ${range('mv.movement_date')})))
 OR EXISTS(SELECT 1 FROM injection_supply_links il JOIN injection_weekly_plans ip ON ip.id=il.program_row_id LEFT JOIN injection_material_program_links ml ON ml.program_row_id=ip.id LEFT JOIN injection_material_requests mr ON mr.id=ml.request_id LEFT JOIN workflow_records iw ON iw.injection_material_request_id=mr.id ${hasWorkflowProgramLinks?'AND NOT EXISTS(SELECT 1 FROM injection_workflow_program_links iwpl WHERE iwpl.workflow_record_id=iw.id)':''} LEFT JOIN quality_releases iq ON iq.source_type='injection' AND iq.source_record_id=iw.id LEFT JOIN component_processing_events pe ON pe.release_id=iq.id WHERE il.order_id=o.id AND (${range('ip.start_date')} OR ${range('mr.delivered_at',true)} OR ${range('iw.work_date')} OR ${range('iq.received_at',true)} OR ${range('pe.work_date')}))${hasWorkflowProgramLinks?` OR EXISTS(SELECT 1 FROM injection_workflow_program_links iwpl JOIN injection_supply_links il ON il.program_row_id=iwpl.program_row_id JOIN workflow_records iw ON iw.id=iwpl.workflow_record_id LEFT JOIN quality_releases iq ON iq.source_type='injection' AND iq.source_record_id=iw.id LEFT JOIN component_processing_events pe ON pe.release_id=iq.id WHERE il.order_id=o.id AND (${range('iw.work_date')} OR ${range('iq.received_at',true)} OR ${range('pe.work_date')}))`:''})),
 scoped_declarations AS (SELECT w.* FROM workflow_records w CROSS JOIN settings s WHERE w.form_type='production' AND (EXISTS(SELECT 1 FROM scoped_orders o WHERE o.order_code=w.work_order_code OR o.id=w.work_order_code) OR (${product('w.product_name')} AND (${range('w.work_date')} OR trim(w.work_date)=''${optionalActivity('w')})))),
 scoped_modules AS (SELECT m.* FROM module_records m CROSS JOIN settings s WHERE m.id IN(SELECT a.module_id FROM assembly_ready_allocations a JOIN scoped_declarations w ON w.id=a.workflow_id) OR EXISTS(SELECT 1 FROM scoped_orders o WHERE o.order_code=m.work_order OR o.id=m.work_order) OR (${product('m.product_name')} AND (${range('m.work_date')} OR trim(m.work_date)=''${optionalActivity('m')}))),
 scoped_batches AS (SELECT b.* FROM packaging_batches b CROSS JOIN settings s WHERE b.source_workflow_record_id IN(SELECT id FROM scoped_declarations) OR (${product('b.product_name')} AND (${range('b.packaging_date')} OR trim(b.packaging_date)=''))),
 scoped_releases AS (SELECT q.* FROM quality_releases q CROSS JOIN settings s WHERE q.source_record_id IN(SELECT id FROM scoped_ncr) OR q.id IN(SELECT source_release_id FROM scoped_ncr) OR q.source_record_id IN(SELECT id FROM scoped_declarations) OR q.source_record_id IN(SELECT id FROM scoped_batches) OR (${product('q.item_name')} AND (${range('q.created_at',true)} OR ${range('q.received_at',true)} OR EXISTS(SELECT 1 FROM inventory_movements mv WHERE mv.reference_no=q.release_no AND mv.warehouse_id=q.target_warehouse_id AND mv.unit=q.unit AND ${range('mv.movement_date')}) OR (trim(q.created_at)='' AND trim(q.received_at)='')))),
 scoped_dispatch AS (SELECT x.*,g.movement_id,g.actualExitAt,g.gatePermitNo,g.gateActorName
   FROM sterile_dispatches x LEFT JOIN (${await sterileGateReportSql(db,user)}) g ON g.dispatch_id=x.id
   CROSS JOIN settings s WHERE ${product('x.item_name')} AND (${range('x.dispatch_date')} OR trim(x.dispatch_date)='')),
 scoped_ready_transfers AS (SELECT tr.*,i.catalog_item_id,i.unit source_item_unit,rc.code ready_product_code,p.name ready_product_name FROM warehouse_transfers tr JOIN inventory_items i ON i.id=tr.item_id AND i.warehouse_id=tr.source_warehouse_id JOIN ready_catalog rc ON rc.catalog_id=i.catalog_item_id LEFT JOIN products p ON p.code=rc.code JOIN warehouses wh ON wh.id=tr.target_warehouse_id AND wh.code='WH-PACK' CROSS JOIN settings s WHERE tr.status='received' AND (${range('tr.received_at',true)} OR trim(tr.received_at)='' OR EXISTS(SELECT 1 FROM inventory_movements mv WHERE mv.reference_no=tr.transfer_no AND mv.warehouse_id=tr.target_warehouse_id AND mv.unit=tr.unit AND ${range('mv.movement_date')}))),
 scoped_receipts AS (SELECT r.* FROM packaging_receipts r CROSS JOIN settings s WHERE r.source_release_id IN(SELECT id FROM scoped_releases) OR (NOT EXISTS(SELECT 1 FROM quality_releases q WHERE q.id=r.source_release_id) AND (${range('r.received_at',true)} OR trim(r.received_at)=''))),
 scoped_bom AS (SELECT b.* FROM bom_lines b WHERE b.bom_revision_id IN(SELECT bom_revision_id FROM scoped_orders) OR b.bom_revision_id IN(SELECT bom_revision_id FROM scoped_batches)),
 scoped_items AS (SELECT i.* FROM inventory_items i CROSS JOIN settings s WHERE s.product='' OR i.item_name=s.product OR EXISTS(SELECT 1 FROM scoped_bom b WHERE b.catalog_item_id<>'' AND b.catalog_item_id=i.catalog_item_id) OR i.id IN(SELECT source_inventory_item_id FROM scoped_batches) OR i.id IN(SELECT inventory_item_id FROM scoped_dispatch) OR i.id IN(SELECT 'ASMOUT-'||id FROM scoped_modules) OR i.catalog_item_id IN(SELECT catalog_id FROM ready_catalog) OR i.id IN(SELECT mv.item_id FROM inventory_movements mv JOIN all_releases ar ON ar.release_no=mv.reference_no AND ar.target_warehouse_id=mv.warehouse_id AND ar.unit=mv.unit)),
 scoped_programs AS (SELECT p.*,${hasPlanSuccessions?'(SELECT new_program_id FROM injection_plan_successions WHERE old_program_id=p.id)':"''"} AS superseded_by FROM injection_weekly_plans p CROSS JOIN settings s WHERE EXISTS(SELECT 1 FROM injection_supply_links l JOIN scoped_orders o ON o.id=l.order_id WHERE l.program_row_id=p.id) OR (${product('p.product_name')} AND ${range('p.start_date')})),
 scoped_requests AS (SELECT r.* FROM injection_material_requests r CROSS JOIN settings s WHERE r.id IN(SELECT ml.request_id FROM injection_material_program_links ml JOIN scoped_programs p ON p.id=ml.program_row_id) ${hasWorkflowProgramLinks?'OR r.id IN(SELECT w.injection_material_request_id FROM workflow_records w JOIN injection_workflow_program_links aw ON aw.workflow_record_id=w.id JOIN scoped_programs p ON p.id=aw.program_row_id)':''} OR (s.product='' AND ${range('r.request_date')})),
 scoped_injections AS (SELECT w.* FROM workflow_records w CROSS JOIN settings s WHERE w.form_type='injection' AND (w.injection_material_request_id IN(SELECT id FROM scoped_requests) OR (${product('w.product_name')} AND (${range('w.work_date')} OR EXISTS(SELECT 1 FROM quality_releases iq WHERE iq.source_type='injection' AND iq.source_record_id=w.id AND (EXISTS(SELECT 1 FROM component_processing_events pe WHERE pe.release_id=iq.id AND (${range('pe.work_date')} OR trim(pe.work_date)='')) OR EXISTS(SELECT 1 FROM inventory_movements mv WHERE mv.reference_no=iq.release_no AND mv.warehouse_id=iq.target_warehouse_id AND mv.unit=iq.unit AND ${range('mv.movement_date')}))))))),
 all_releases AS (SELECT * FROM scoped_releases UNION SELECT q.* FROM quality_releases q WHERE q.source_type='injection' AND q.source_record_id IN(SELECT id FROM scoped_injections)),
 scoped_supply AS (SELECT r.* FROM cleanroom_material_requests r CROSS JOIN settings s WHERE r.production_order_id IN(SELECT id FROM scoped_orders) OR (${product('r.product_name')} AND (${range('r.created_at',true)} OR ${range('r.completed_at',true)} OR EXISTS(SELECT 1 FROM inventory_movements mv JOIN cleanroom_material_request_lines l ON l.request_id=r.id AND mv.item_id='CRASM-'||l.id WHERE mv.reference_no=r.request_no AND mv.unit=l.unit AND ${range('mv.movement_date')}))))`;
 const optionalArrays=hasConsumption?[
  "'optionalReceipts',json((SELECT json_group_array(json_object('id',r.id,'record_id',r.record_id,'source_type',r.source_type,'revision',r.revision,'status',r.status,'reason',r.reason,'message',r.message)) FROM production_consumption_receipts r))",
  "'optionalLines',json((SELECT json_group_array(json_object('id',l.id,'receipt_id',l.receipt_id,'movement_id',l.movement_id,'item_id',l.item_id,'warehouse_id',l.warehouse_id,'item_name',l.item_name,'unit',l.unit,'quantity',l.quantity)) FROM production_consumption_lines l))"
 ]:[];
 const arrays=[...optionalArrays,...(hasInjectionAllocations?["'injectionAllocations',json((SELECT json_group_array(json_object('id',a.id,'workflow_record_id',a.workflow_record_id,'request_id',a.request_id,'request_no',r.request_no,'material_lot',a.material_lot,'quantity_delta_kg',a.quantity_delta_kg,'revision_no',a.revision_no)) FROM injection_material_allocations a JOIN injection_material_requests r ON r.id=a.request_id))"]:[]),...(hasOperationDetails?["'operationDetails',json((SELECT json_group_array(json_object('record_id',t.record_id,'details_json',json_object('forcepsDefect',json_extract(t.details_json,'$.forcepsDefect')))) FROM record_operation_details t WHERE CASE WHEN json_valid(t.details_json) THEN json_type(t.details_json,'$.forcepsDefect')='object' ELSE 0 END))"]:[]),
  jsonRows('ncrs','scoped_ncr'),
  jsonRows('checks','qc_inspections',"(t.source_release_id IN(SELECT source_release_id FROM scoped_ncr WHERE source_release_id<>'') OR t.source_release_id IN(SELECT id FROM quality_releases WHERE source_record_id IN(SELECT id FROM scoped_ncr))) AND (t.result='fail' OR t.finalized_release=1)"),
  jsonRows('products','products'),jsonRows('orders','scoped_orders'),jsonRows('plans','production_plans'),
  jsonRows('declarations','scoped_declarations'),jsonRows('modules','scoped_modules'),jsonRows('injections','scoped_injections'),jsonRows('releases','all_releases'),
  jsonRows('receipts','scoped_receipts'),jsonRows('batches','scoped_batches'),
  jsonRows('movements','inventory_movements'),
  jsonRows('dispatches','scoped_dispatch'),jsonRows('warehouses','warehouses'),jsonRows('items','scoped_items'),
  jsonRows('reservations','stock_reservations'),
  jsonRows('allocations','production_stock_allocations'),
  jsonRows('bomCutovers','bom_order_segment_quantities',"t.unchanged=0 AND t.revision_id<>(SELECT o.bom_revision_id FROM production_orders o WHERE o.id=t.order_id)"),jsonRows('revisions','bom_revisions'),jsonRows('bom','bom_lines'),jsonRows('catalog','inventory_catalog'),
  jsonRows('entities','assembly_flow_entities'),jsonRows('edges','assembly_flow_inputs'),jsonRows('routes','assembly_record_routes'),jsonRows('readyAllocations','assembly_ready_allocations'),
  jsonRows('programs','scoped_programs'),jsonRows('injectionLinks','injection_supply_links'),jsonRows('materialLinks','injection_material_program_links'),jsonRows('materialRequests','scoped_requests'),
  jsonRows('supplyRequests','scoped_supply'),jsonRows('supplyLines','cleanroom_material_request_lines'),jsonRows('waste','production_waste_rows'),
  jsonRows('processing','component_processing_receipts'),jsonRows('processingEvents','component_processing_events'),jsonRows('consumptions','packaging_consumptions'),jsonRows('readyEvidence','ready_packaging_evidence'),
  jsonRows('transfers','scoped_ready_transfers')
 ];
 if(hasOperationDetails)arrays.push(`'cancelledModuleIds',json((SELECT json_group_array(record_id) FROM record_operation_details
   WHERE record_type='module' AND CASE WHEN json_valid(details_json)
     THEN json_extract(details_json,'$.moduleCancellation.status')='cancelled' ELSE 0 END))`);
 if(hasWorkflowProgramLinks)arrays.push("'injectionWorkflowPrograms',json((SELECT json_group_array(json_object('workflow_record_id',a.workflow_record_id,'program_row_id',a.program_row_id)) FROM injection_workflow_program_links a))");
 if(hasEl009Policy)arrays.push(jsonRows('el009Policies','el009_order_policy'));
 if(hasEl009LinePolicy)arrays.push(jsonRows('el009LinePolicies','el009_line_policy'));
 const result=await db.prepare(`${ctes} SELECT json_object(${arrays.join(',')}) AS snapshot`).bind(scope.product,...workDateRangeValues(scope.from,scope.to),JSON.stringify(readyProducts)).first();
 if(!result?.snapshot)throw Error('FLOW_REPORT_INCOMPLETE');
 return scopeFlowSnapshot(JSON.parse(result.snapshot),scope.product);
}
