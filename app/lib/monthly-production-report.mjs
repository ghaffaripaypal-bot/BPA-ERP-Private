import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import {releaseCanReceive} from './qc-receipt-policy.mjs';
import { productionPeriod, inPeriodSql, periodArgs, normalizeTextSql, latinDigits } from './production-period.mjs';
import {openStateSql} from './factory-integrity.mjs';
import {forcepsDefect} from './forceps-defect-report.mjs';

export function readClosedMonthlyReport(snapshotJson) {
  const saved=JSON.parse(String(snapshotJson));
  if(!Array.isArray(saved?.rows)||!Array.isArray(saved?.materials)||!saved.totals||!saved.blockers||!saved.warnings)throw Error('INVALID_SNAPSHOT');
  return saved;
}

export async function buildMonthlyProductionReport(d1, planMonth) {
  const period=productionPeriod(planMonth),args=periodArgs(period);
  const query=async(sql,bind=[]) => (await d1.prepare(sql).bind(...bind).all()).results;
  const directReceipts=(await query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='assembly_module_receipts'")).length>0;
  const operationDetails=(await query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='record_operation_details'")).length>0;
  const active=id=>operationDetails?' AND '+activeModuleRecordSql(id):'';
  const detailsField=operationDetails?"(SELECT details_json FROM record_operation_details d WHERE d.record_id=module_records.id)":"NULL";
  const defectMovementFilter=operationDetails?"AND NOT EXISTS(SELECT 1 FROM record_operation_details d WHERE d.record_id=m.id AND json_valid(d.details_json) AND json_extract(d.details_json,'$.forcepsDefect.movementId')=v.id)":"";
  // New immutable receipts own their exact corrected net consumption. Reusable
  // holder custody is a transfer of an existing part, not fresh material use.
  const historicalModuleFilter=directReceipts?"AND NOT EXISTS(SELECT 1 FROM assembly_module_receipts ar WHERE ar.record_id=m.id)":"";
  const directModuleMaterials=directReceipts?`UNION ALL SELECT m.product_name,json_extract(a.value,'$.itemName'),json_extract(a.value,'$.unit'),json_extract(a.value,'$.quantity'),m.work_date
    FROM assembly_module_receipts r JOIN module_records m ON m.id=r.record_id,json_each(r.receipt_json,'$.allocations') a
    WHERE r.revision_no=(SELECT MAX(latest.revision_no) FROM assembly_module_receipts latest WHERE latest.record_id=r.record_id)
      AND COALESCE(json_extract(r.receipt_json,'$.status'),'')<>'cancelled' AND json_extract(a.value,'$.kind')='direct'`:"";
  const cartonStages=(await query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='packaging_carton_stages'")).length>0;
  const [plans,workflows,modules,packaging,quality,assembly,packMaterials,unresolved,openCleanroom,openInjection,lowStock,openPurchases,pendingOutput,defectMovements,openCarton]=await Promise.all([
    query(`SELECT id,product_name AS productName,target_count AS targetCount,status FROM production_plans WHERE ${normalizeTextSql('plan_month')}=?`,[latinDigits(planMonth).trim()]),
    query(`SELECT id,product_name AS productName,form_type AS formType,accepted_count AS acceptedCount,repaired_count AS repairedCount,scrap_count AS scrapCount,material_kg AS materialKg,material_name AS materialName FROM workflow_records WHERE ${inPeriodSql('work_date')}`,args),
    query(`SELECT id,product_name AS productName,module_name AS moduleName,healthy_count AS healthyCount,scrap_count AS scrapCount,${detailsField} AS operationDetails FROM module_records WHERE ${inPeriodSql('work_date')}${active('module_records.id')}`,args),
    query(`SELECT id,product_name AS productName,packed_qty AS packedQty,scrap_qty AS scrapQty FROM packaging_batches WHERE ${inPeriodSql('packaging_date')}`,args),
    query(`SELECT q.id,q.source_type AS sourceType,q.source_record_id AS sourceRecordId,q.item_name AS productName,q.quantity,q.status,
      (SELECT COUNT(*) FROM quality_nonconformities n WHERE n.source_release_id=q.id AND COALESCE(n.status,'') NOT IN ('closed','scrapped') AND COALESCE(n.status,'') NOT GLOB 'closed_*') AS openNcr
      FROM quality_releases q JOIN quality_source_dates s ON s.id=q.id WHERE ${inPeriodSql('s.work_date')}`,args),
    query(`SELECT product_name AS productName,item_name AS itemName,unit,SUM(quantity) AS quantity FROM (
      SELECT m.product_name,v.item_name,v.unit,-v.quantity AS quantity,m.work_date FROM inventory_movements v
      JOIN module_records m ON m.id=v.reference_no WHERE v.movement_type='production_consume' AND v.id NOT GLOB 'HLDI-*' ${historicalModuleFilter} ${defectMovementFilter}${active('m.id')}
      ${directModuleMaterials}
      UNION ALL SELECT s.product_name,s.item_name,s.unit,s.quantity,s.work_date FROM assembly_consumption_sources s
      WHERE s.source_type='workflow' OR (NOT EXISTS(SELECT 1 FROM inventory_movements v WHERE v.reference_no=s.source_id
        AND v.movement_type='production_consume' AND v.item_name=s.item_name AND v.unit=s.unit)${active('s.source_id')})
      ) WHERE ${inPeriodSql('work_date')} GROUP BY product_name,item_name,unit`,args),
    query(`SELECT b.product_name AS productName,c.item_name AS itemName,c.unit,SUM(c.quantity) AS quantity FROM packaging_consumptions c JOIN packaging_batches b ON b.id=c.packaging_batch_id WHERE ${inPeriodSql('b.packaging_date')} GROUP BY b.product_name,c.item_name,c.unit`,args),
    query(`SELECT COUNT(*) AS total FROM assembly_consumptions a WHERE NOT EXISTS(SELECT 1 FROM assembly_consumption_sources s WHERE s.id=a.id)`),
    query(`SELECT COUNT(*) AS total FROM cleanroom_material_requests WHERE ${openStateSql('cleanroom')} AND ${inPeriodSql('needed_date')}`,args),
    query(`SELECT COUNT(*) AS total FROM injection_material_requests WHERE status NOT IN ('consumed','returned','cancelled','rejected') AND ${inPeriodSql('request_date')}`,args),
    query('SELECT COUNT(*) AS total FROM inventory_items WHERE min_qty>0 AND current_qty<=min_qty'),
    query(`SELECT COUNT(*) AS total FROM purchase_requests WHERE ${openStateSql('purchase')}`),
    query(`SELECT COUNT(*) AS total FROM stapler_output_sources WHERE remaining_quantity>0 AND ${inPeriodSql('work_date')}${active('stapler_output_sources.id')}`,args),
    operationDetails?query(`SELECT v.id,v.reference_no,v.movement_type,v.item_id,v.warehouse_id,v.unit,v.quantity,v.lot_number FROM inventory_movements v JOIN module_records m ON m.id=v.reference_no WHERE ${inPeriodSql('m.work_date')}`,args):Promise.resolve([]),
    cartonStages?query(`SELECT COUNT(*) AS total FROM packaging_carton_stages s JOIN packaging_batches b ON b.id=s.packaging_batch_id WHERE s.completed_at='' AND ${inPeriodSql('b.packaging_date')}`,args):Promise.resolve([{total:0}])
  ]);
  const sum=(rows,key)=>rows.reduce((n,row)=>n+Number(row[key]||0),0);
  const names=[...new Set([...plans,...workflows,...modules,...packaging,...quality].map(r=>r.productName).filter(Boolean))];
  const defects=modules.map(m=>({module:m,...forcepsDefect(m.operationDetails,m.id,defectMovements)})).filter(d=>d.present);
  const rows=names.map(productName=>{
    const productionRecords=workflows.filter(r=>r.productName===productName && r.formType==='production');
    const injections=workflows.filter(r=>r.productName===productName && r.formType==='injection');
    const batches=packaging.filter(r=>r.productName===productName);
    const releases=quality.filter(r=>r.productName===productName);
    const target=sum(plans.filter(r=>r.productName===productName),'targetCount');
    const production=sum(productionRecords,'acceptedCount')+sum(productionRecords,'repairedCount');
    const modulePackaging=releases.filter(r=>['module_stapler_packaging','packaging_stapler'].includes(r.sourceType));
    const finalReceipts=releases.filter(r=>['packaging','module_stapler_packaging','packaging_stapler'].includes(r.sourceType)&&r.status==='received');
    const moduleRows=modules.filter(r=>r.productName===productName);
    const recordCounts={plans:plans.filter(r=>r.productName===productName).length,production:productionRecords.length,injection:injections.length,
      packaging:batches.length+modulePackaging.length,packagingScrap:batches.length,finalReceived:finalReceipts.length,modules:moduleRows.length,
      materialEntries:assembly.filter(r=>r.productName===productName).length+packMaterials.filter(r=>r.productName===productName).length+injections.filter(r=>Number(r.materialKg)>0).length};
    return {productName,target,production,productionScrap:sum(productionRecords,'scrapCount'),moduleHealthy:sum(moduleRows,'healthyCount'),modulePartScrap:sum(moduleRows,'scrapCount'),forcepsProductDefects:sum(defects.filter(d=>d.valid&&d.module.productName===productName).map(d=>({count:d.receipt.count})),'count'),
      injectionAccepted:sum(injections,'acceptedCount'),injectionScrap:sum(injections,'scrapCount'),
      packed:sum(batches,'packedQty')+sum(releases.filter(r=>r.sourceType==='module_stapler_packaging'||r.sourceType==='packaging_stapler'),'quantity'),
      packagingScrap:sum(batches,'scrapQty'),finalReceived:sum(releases.filter(r=>['packaging','module_stapler_packaging','packaging_stapler'].includes(r.sourceType)&&r.status==='received'),'quantity'),
      remaining:Math.max(0,target-production),achievement:target?Math.round(production/target*1000)/10:0,recordCounts};
  });
  const materials=[...assembly.map(r=>({...r,quantity:Number(r.quantity),source:'مونتاژ'})),...packMaterials.map(r=>({...r,quantity:Number(r.quantity),source:'بسته‌بندی'}))];
  for(const r of workflows.filter(r=>r.formType==='injection'&&Number(r.materialKg)>0)){
    const found=materials.find(m=>m.source==='تزریق'&&m.productName===r.productName&&m.itemName===r.materialName);
    if(found)found.quantity+=Number(r.materialKg);else materials.push({productName:r.productName,itemName:r.materialName||'ماده ثبت‌نشده',unit:'kg',quantity:Number(r.materialKg),source:'تزریق'});
  }
  const blockers={pendingReceipt:quality.filter(r=>releaseCanReceive(r.status)).length+Number(openCarton[0]?.total||0),pendingQc:quality.filter(r=>['pending_qc','qc_approved'].includes(r.status)).length,openNcr:sum(quality,'openNcr'),openCleanroom:Number(openCleanroom[0]?.total||0),openInjection:Number(openInjection[0]?.total||0),unresolvedSources:Number(unresolved[0]?.total||0),pendingOutput:Number(pendingOutput[0]?.total||0)};
  return {planMonth,period,evidenceVersion:1,recordCounts:{production:workflows.filter(r=>r.formType==='production').length,injection:workflows.filter(r=>r.formType==='injection').length,
    packaging:packaging.length+quality.filter(r=>['module_stapler_packaging','packaging_stapler'].includes(r.sourceType)).length,
    finalReceived:quality.filter(r=>['packaging','module_stapler_packaging','packaging_stapler'].includes(r.sourceType)&&r.status==='received').length},planStates:plans.map(p=>({id:p.id,status:p.status})),rows,materials,
    totals:{target:sum(rows,'target'),production:sum(rows,'production'),packed:sum(rows,'packed'),finalReceived:sum(rows,'finalReceived'),scrap:sum(rows,'productionScrap')+sum(rows,'injectionScrap')+sum(rows,'packagingScrap'),moduleHealthy:sum(rows,'moduleHealthy'),modulePartScrap:sum(rows,'modulePartScrap'),forcepsProductDefects:sum(rows,'forcepsProductDefects')},
    blockers,warnings:{lowStock:Number(lowStock[0]?.total||0),openPurchases:Number(openPurchases[0]?.total||0),invalidForcepsDefectReceipts:defects.filter(d=>!d.valid).length},readyToClose:rows.length>0&&![blockers.pendingReceipt,blockers.openCleanroom,blockers.openInjection,blockers.unresolvedSources,blockers.pendingOutput].some(Boolean)};
}
