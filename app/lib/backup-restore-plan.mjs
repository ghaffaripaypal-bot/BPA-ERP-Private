import {preparePurchaseCoverageBackup} from './purchase-coverage-backup.mjs';
import {prepareAssemblyModuleBackup,assemblyModuleImmutableKeys} from './assembly-module-backup.mjs';
import {prepareBankReconciliationBackup} from './bank-reconciliation-backup.mjs';
import {purchaseStageTables,preparePurchaseStageReminderSnapshot} from './purchase-stage-backup.mjs';
import {prepareFinanceCounterpartyBackup} from './finance-counterparty-backup.mjs';
import {prepareHrFinanceBackup,manualAttendanceBackupTables} from './hr-finance-backup.mjs';
import {purchaseCustodyTables,purchaseCustodyGroup,validatePurchaseCustodySnapshot} from './purchase-cleanroom-backup.mjs';
import {purchaseReceiptState,purchaseReceiptOriginalLines,purchaseReceiptLotExemptionAuditId,purchaseReceiptLotExemptionEvidence} from './purchase-receipts.mjs';
import {prepareInjectionOutputBackup,injectionOutputRestoreKeys,injectionOutputRestoreStaging} from './injection-output-backup.mjs';
import {prepareForcepsDefectBackup} from './forceps-defect-backup.mjs';
import {prepareInjectionMaterialBackup} from './injection-material-fifo-backup.mjs';
import {inventoryConsolidationAction,inventoryConsolidationStatusView} from './inventory-catalog-consolidation.mjs';
export class BackupValidationError extends Error {}
const invalid = message => { throw new BackupValidationError(message); };
const hostArchiveRestore = 'مسیر پشتیبانی‌شده، بازیابی آرشیو کامل رمزگذاری‌شدهٔ میزبان است.';
const quote = name => { if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) invalid('نام جدول یا ستون معتبر نیست.'); return `"${name}"`; };
const equalNames = (a, b) => a.length === b.length && [...a].sort().every((name, i) => name === [...b].sort()[i]);

function validateSnapshot(snapshot, allowed) {
  if (!snapshot || snapshot.system !== 'BPA ERP' || snapshot.format !== 'bpa-backup-v1' || !snapshot.data || Array.isArray(snapshot.data) || !Array.isArray(snapshot.tables)) invalid('فایل، پشتیبان کامل BPA ERP نیست.');
  if (!equalNames(snapshot.tables, allowed) || !equalNames(Object.keys(snapshot.data), allowed)) invalid('جدول‌های فایل با ساختار فعلی یکسان نیستند؛ فایل ناقص یا متعلق به ساختار دیگری است و باید ابتدا تبدیل و بررسی شود.');
  let count = 0;
  for (const table of allowed) {
    if (!Array.isArray(snapshot.data[table])) invalid(`داده جدول ${table} معتبر نیست.`);
    count += snapshot.data[table].length;
  }
  if (count > 15000) invalid(`این نسخه از سقف ۱۵۰۰۰ رکورد بازیابی داخل برنامه بیشتر است. ${hostArchiveRestore}`);
  if (new TextEncoder().encode(JSON.stringify(snapshot.data)).length > 16 * 1024 * 1024) invalid(`حجم این نسخه از سقف ۱۶ مگابایت بازیابی داخل برنامه بیشتر است. ${hostArchiveRestore}`);
  return count;
}

function chunks(rows) {
  const result = []; let chunk = [], size = 2;
  for (const row of rows) {
    const json = JSON.stringify(row); const bytes = new TextEncoder().encode(json).length;
    if (bytes > 256 * 1024) invalid('یک رکورد بیش از سقف اندازه بازیابی داخل برنامه است.');
    if (size + bytes + 1 > 256 * 1024 && chunk.length) { result.push(`[${chunk.join(',')}]`); chunk = []; size = 2; }
    chunk.push(json); size += bytes + 1;
  }
  if (chunk.length || !result.length) result.push(`[${chunk.join(',')}]`);
  return result;
}

const projection = columns => columns.map(column => `json_extract(value, '$.${column}') AS ${quote(column)}`).join(',');
function sameRows(left, right, columns) {
  if (left.length !== right.length) return false;
  const counts = new Map(); const key = row => JSON.stringify(columns.map(column => row[column]));
  for (const row of left) counts.set(key(row), (counts.get(key(row)) || 0) + 1);
  for (const row of right) { const value = key(row); if (!counts.get(value)) return false; counts.set(value, counts.get(value) - 1); }
  return true;
}

const receiptTables=['purchase_receipts','purchase_receipt_lines'];
const physicalTables=['inventory_items','inventory_movements'];
const qcInvoiceTables=['qc_inspections','qc_manual_trace_forms'];
const sameRecords=(a,b)=>sameRows(a,b,[...new Set([...a,...b].flatMap(row=>Object.keys(row)))].sort());
const returnOriginTable='injection_return_stock_origins';
const operationalRecipesTable='assembly_flow_recipe_revisions';

async function guardUnmarkedConsolidationRestore(d1,{current,target,allowed,pairs,guards,reject}){
  if(!pairs.length||!['inventory_catalog','inventory_items'].some(table=>allowed.includes(table)))return;
  const ids=JSON.stringify([...new Set(pairs.flatMap(pair=>[pair.source_id,pair.target_id]))]);
  // A partial restore also depends on the unchanged side of these catalog links.
  const states=async(table,link,fields)=>{
    if(allowed.includes(table))return [current.data[table],target.data[table]];
    const projection=fields.flatMap(field=>[`'${field}'`,quote(field)]).join(',');
    const query=`SELECT json_group_array(json_object(${projection})) AS rows FROM
      (SELECT * FROM ${quote(table)} WHERE ${quote(link)} IN (SELECT value FROM json_each(?)) ORDER BY id)`;
    const {rows}=await d1.prepare(query).bind(ids).first();
    guards.push(d1.prepare(`SELECT CASE WHEN (${query})=? THEN 1 ELSE json('BACKUP_RESTORE_CONFLICT') END`).bind(ids,rows));
    const saved=JSON.parse(rows);
    return [saved,saved];
  };
  const [beforeCatalog,afterCatalog]=await states('inventory_catalog','id',['id','code','base_unit']);
  const [beforeStock,afterStock]=await states('inventory_items','catalog_item_id',['id','catalog_item_id','item_name','unit']);
  for(const pair of pairs){
    const source=pair.source_id,destination=pair.target_id;
    const priorStockIds=new Set(beforeStock.filter(row=>row.catalog_item_id===source).map(row=>row.id));
    const sourceWasPresent=beforeCatalog.some(row=>row.id===source);
    const sourceRemains=afterCatalog.some(row=>row.id===source);
    const detached=!sourceRemains&&((sourceWasPresent&&priorStockIds.size>0)
      ||afterStock.some(row=>row.catalog_item_id===source&&(sourceWasPresent||!priorStockIds.has(row.id))));
    const relinked=afterStock.some(row=>priorStockIds.has(row.id)&&row.catalog_item_id!==source);
    if(detached||relinked)reject();
    if(!afterCatalog.some(row=>row.id===source||row.code===pair.source_code)
      &&afterCatalog.some(row=>row.id===destination&&row.code===pair.target_code&&row.base_unit===pair.unit)
      &&afterStock.some(row=>row.catalog_item_id===destination&&row.unit===pair.unit&&row.item_name===pair.source_name))reject();
  }
}

async function prepareInventoryConsolidationBackup(d1,target,current,allowed){
  const retained = new Map();
  const purchaseScope=['purchase_receipt_lines','purchase_receipts','purchase_requests'];
  const scope = ['inventory_catalog','inventory_items','inventory_movements','inventory_count_lines','inventory_counts',
    'production_consumption_lines','production_consumption_receipts','stock_reservations',...purchaseScope];
  if(!scope.some(table=>allowed.includes(table)))return {retained,guards:[]};
  const view=inventoryConsolidationStatusView;
  const available=await d1.prepare("SELECT 1 FROM sqlite_schema WHERE type='view' AND name=?").bind(view).first();
  if(!available)return {retained,guards:[]};
  const reject=()=>invalid(`بازیابی نباید شناسنامهٔ یکپارچه‌شده یا ردیف‌های مرتبط را بازنویسی کند. ${hostArchiveRestore}`);
  const receipts=(await d1.prepare(`SELECT * FROM ${view} ORDER BY source_id`).all()).results;
  const currentReceipts=JSON.stringify(receipts.map(row=>[row.source_id,row.audit_id,row.action,row.before_data,row.after_data]));
  const guards=[d1.prepare(`SELECT CASE WHEN (SELECT json_group_array(json_array(source_id,audit_id,action,before_data,after_data))
    FROM (SELECT source_id,audit_id,action,before_data,after_data FROM ${view} ORDER BY source_id))=?
    THEN 1 ELSE json('BACKUP_RESTORE_CONFLICT') END`).bind(currentReceipts)];
  const activeAction=`${inventoryConsolidationAction}:apply`;
  const pairs=receipts.filter(row=>row.action!==activeAction);
  await guardUnmarkedConsolidationRestore(d1,{current,target,allowed,pairs,guards,reject});
  const active=receipts.filter(row=>row.action===activeAction);
  if(!active.length)return {retained,guards};

  const lots=new Set(), catalogIds=new Set(), retiredCodes=new Set();
  for(const entry of active){
    let lotIds;
    try {lotIds=JSON.parse(entry.before_data).lotIds;} catch {reject();}
    if(!Array.isArray(lotIds)||!lotIds.length||!lotIds.every(id=>typeof id==='string'&&id))reject();
    for(const id of lotIds)lots.add(id);
    catalogIds.add(entry.source_id);catalogIds.add(entry.target_id);retiredCodes.add(entry.source_code);
  }
  const protect=(table,match)=> {
    if(!allowed.includes(table))return;
    if(!Array.isArray(current.data[table])||!Array.isArray(target.data[table]))reject();
    const live=current.data[table].filter(match);
    if(!sameRecords(live,target.data[table].filter(match)))reject();
    if(live.length)retained.set(table,new Set(live.map(row=>row.id)));
  };
  protect('inventory_catalog',row=>catalogIds.has(row?.id)||[row?.code,row?.barcode].some(value=>retiredCodes.has(String(value??'').trim().toUpperCase())));
  protect('inventory_items',row=>lots.has(row?.id));
  protect('inventory_movements',row=>lots.has(row?.item_id));
  protect('inventory_count_lines',row=>lots.has(row?.inventory_item_id));
  protect('stock_reservations',row=>active.some(pair=>pair.source_id===row?.catalog_item_id));
  if(purchaseScope.some(table=>allowed.includes(table))){
    const linked=(await d1.prepare(`SELECT id,receipt_id,request_id FROM purchase_receipt_lines
      WHERE inventory_item_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...lots])).all()).results;
    const receiptsToKeep=new Set(linked.map(row=>row.receipt_id)), requestsToKeep=new Set(linked.map(row=>row.request_id));
    protect('purchase_receipt_lines',row=>lots.has(row?.inventory_item_id)||receiptsToKeep.has(row?.receipt_id));
    protect('purchase_receipts',row=>receiptsToKeep.has(row?.id));
    protect('purchase_requests',row=>requestsToKeep.has(row?.id));
  }
  if(allowed.some(table=>table==='production_consumption_lines'||table==='production_consumption_receipts')){
    const linked=(await d1.prepare(`SELECT DISTINCT receipt_id FROM production_consumption_lines
      WHERE item_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...lots])).all()).results;
    const receiptsToKeep=new Set(linked.map(row=>row.receipt_id));
    protect('production_consumption_lines',row=>lots.has(row?.item_id)||receiptsToKeep.has(row?.receipt_id));
    protect('production_consumption_receipts',row=>receiptsToKeep.has(row?.id));
  }
  if(allowed.includes('inventory_counts')){
    const linked=(await d1.prepare(`SELECT DISTINCT count_id FROM inventory_count_lines
      WHERE inventory_item_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...lots])).all()).results;
    const countIds=new Set(linked.map(row=>row.count_id));
    protect('inventory_counts',row=>countIds.has(row?.id));
  }
  return {retained,guards};
}

function prepareOperationalRecipeBackup(target,current,allowed){
  if(!allowed.includes(operationalRecipesTable))return target;
  const reject=()=>invalid(`بازیابی نباید تعریف نسخه‌دار مصرف یا نسخهٔ متصل به ثبت ماژول را بازنویسی کند. ${hostArchiveRestore}`);
  const live=current?.data?.[operationalRecipesTable];
  if(!Array.isArray(live))reject();
  if(target?.data&&!Object.hasOwn(target.data,operationalRecipesTable)&&Array.isArray(target.tables)&&live.length===0)
    target={...target,tables:[...target.tables,operationalRecipesTable],data:{...target.data,[operationalRecipesTable]:[]}};
  const saved=target?.data?.[operationalRecipesTable];
  if(!Array.isArray(saved)||!sameRecords(live,saved))reject();
  if(live.length){
    for(const name of ['assembly_flow_versions','assembly_flow_entities','assembly_flow_inputs']){
      if(allowed.includes(name)&&(!Array.isArray(target.data[name])||!Array.isArray(current.data[name])||
        !sameRecords(target.data[name],current.data[name])))reject();
    }
  }
  if(allowed.includes('record_operation_details')){
    const pins=rows=>{
      if(!Array.isArray(rows))reject();
      return rows.flatMap(row=>{
        let details;
        try{details=JSON.parse(row.details_json);}catch{return [];}
        return details && Object.hasOwn(details,'assemblyRecipeStageKey')
          ? [{id:row.record_id,stage:details.assemblyRecipeStageKey,revision:details.assemblyRecipeRevisionId}]:[];
      });
    };
    if(!sameRecords(pins(target.data.record_operation_details),pins(current.data.record_operation_details)))reject();
  }
  return target;
}

async function prepareReturnOrigins(d1,target,current,allowed){
  const retainedItems=new Set(), live=current?.data?.[returnOriginTable];
  if(!allowed.includes(returnOriginTable))return {target,retainedItems};
  const reject=()=>invalid('پشتیبان نباید رسید برگشت بدون Lot، گردش فیزیکی یا تسویهٔ دفتری مرتبط را بازنویسی کند.');
  if(!Array.isArray(live))reject();
  if(target?.data&&!Object.hasOwn(target.data,returnOriginTable)&&Array.isArray(target.tables)&&live.length===0){
    target={...target,tables:[...target.tables,returnOriginTable],data:{...target.data,[returnOriginTable]:[]}};
  }
  const saved=target?.data?.[returnOriginTable];
  if(!Array.isArray(saved)||!sameRecords(live,saved))reject();
  if(!live.length)return {target,retainedItems};
  const receiptIds=new Set(live.map(row=>row.return_audit_id)),reportIds=new Set(),requestIds=new Set();
  for(const row of live)retainedItems.add(row.item_id);
  const {results:audit}=await d1.prepare(`SELECT DISTINCT a.id,a.entity_id,a.after_data FROM audit_events a
   JOIN injection_return_stock_origins o ON o.return_audit_id=a.id WHERE a.action='confirm_report_return'`).all();
  if(audit.length!==receiptIds.size)reject();
  for(const receipt of audit){
    const detail=JSON.parse(receipt.after_data);
    if(detail.physicalLotStatus!=='unknown'||!Array.isArray(detail.settlements))reject();
    reportIds.add(receipt.entity_id);
    for(const line of detail.settlements)requestIds.add(line.requestId);
  }
  for(const row of current.data.injection_material_requests||[]){
    if(retainedItems.has(row.material_item_id)||retainedItems.has(row.color_item_id))requestIds.add(row.id);
  }
  for(const row of current.data.injection_softener_deliveries||[]){
    if(retainedItems.has(row.stock_item_id))requestIds.add(row.request_id);
  }
  for(const row of current.data.workflow_records||[]){
    if(requestIds.has(row.injection_material_request_id))reportIds.add(row.id);
  }
  const checks={
    inventory_items:row=>retainedItems.has(row.id),
    inventory_movements:row=>retainedItems.has(row.item_id)||receiptIds.has(row.reference_no),
    injection_material_requests:row=>requestIds.has(row.id)||retainedItems.has(row.material_item_id),
    injection_softener_deliveries:row=>requestIds.has(row.request_id)||retainedItems.has(row.stock_item_id),
    workflow_records:row=>reportIds.has(row.id)||requestIds.has(row.injection_material_request_id),
    record_operation_details:row=>reportIds.has(row.record_id),
    operation_requests:row=>reportIds.has(row.entity_id),
  };
  for(const [name,match] of Object.entries(checks)){
    if(!allowed.includes(name))continue;
    if(!Array.isArray(target.data[name])||!Array.isArray(current.data[name])||
      !sameRecords(current.data[name].filter(match),target.data[name].filter(match)))reject();
  }
  return {target,retainedItems};
}
async function prepareInjectionSettlementRestore(d1,target,current,allowed){
  // The event ledger stays in the server's protected audit table during a JSON restore.
  const relevant=['injection_material_requests','inventory_items','inventory_movements','workflow_records','record_operation_details','operation_requests'];
  const retained=new Map(),guards=[];
  if(!relevant.some(name=>allowed.includes(name))||
    !await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='audit_events'").first())return {retained,guards};
  const source="FROM audit_events WHERE entity_type='injection_material_request' AND action IN ('settle_late_return','settle-undelivered')";
  const {results}=await d1.prepare(`SELECT entity_id AS requestId,action,after_data ${source}`).all();
  guards.push(d1.prepare(`SELECT CASE WHEN (SELECT COUNT(*) ${source})=? THEN 1 ELSE json('BACKUP_RESTORE_CONFLICT') END`).bind(results.length));
  if(!results.length)return {retained,guards};
  const ids=new Map(relevant.map(name=>[name,new Set()]));
  const reject=()=>invalid('پشتیبان نباید سند، موجودی یا گردش مرتبط با تسویهٔ مواد تزریق را بازنویسی کند.');
  for(const entry of results){
    ids.get('injection_material_requests').add(entry.requestId);
    ids.get('operation_requests').add(entry.requestId);
    if(entry.action==='settle-undelivered')continue;
    let detail;
    try{detail=JSON.parse(entry.after_data);}catch{reject();}
    if(!detail?.movementId||!detail.stockId)reject();
    ids.get('inventory_items').add(detail.stockId);
    ids.get('inventory_movements').add(detail.movementId);
    if(detail.reportId){
      ids.get('workflow_records').add(detail.reportId);
      ids.get('record_operation_details').add(detail.reportId);
      ids.get('operation_requests').add(detail.reportId);
    }
    const original=current.data.injection_material_requests?.find(row=>row.id===entry.requestId);
    for(const move of current.data.inventory_movements||[]){
      if(move.reference_no===original?.request_no&&move.item_id===detail.stockId&&move.movement_type==='out'){
        ids.get('inventory_movements').add(move.id);
      }
    }
  }
  for(const [name,keys] of ids){
    if(!keys.size||!allowed.includes(name))continue;
    const field=name==='record_operation_details'?'record_id':name==='operation_requests'?'entity_id':'id';
    const before=current.data[name],after=target?.data?.[name];
    if(!Array.isArray(before)||!Array.isArray(after)||
      !sameRecords(before.filter(row=>keys.has(row[field])),after.filter(row=>keys.has(row[field]))))reject();
    if(field==='id')retained.set(name,keys);
  }
  return {retained,guards};
}

function validateReceiptSnapshot(data,lotExemptions){
  const fail=()=>invalid('دفتر رسید خرید و موجودی و گردش‌های همان پشتیبان یکسان نیستند.');
  const requests=new Map(data.purchase_requests.map(row=>[row.id,row]));
  if(data.purchase_receipts.some(row=>!requests.has(row.request_id))||data.purchase_receipt_lines.some(row=>!requests.has(row.request_id)))fail();
  const movements=new Map(data.inventory_movements.map(row=>[row.id,row])),stock=new Map(data.inventory_items.map(row=>[row.id,row]));
  const usedMovements=new Set();
  for(const request of data.purchase_requests){
    const headers=data.purchase_receipts.filter(row=>row.request_id===request.id),lines=data.purchase_receipt_lines.filter(row=>row.request_id===request.id);
    if(![0,1].includes(request.receipt_tracking_version))fail();
    if(request.receipt_tracking_version===0){if(headers.length||lines.length||request.status==='partially_received')fail();let items;try{items=JSON.parse(request.items)}catch{ /* best-effort: failure is intentionally ignored */ }if(Array.isArray(items)&&items.some(item=>item&&['actualPurchaseVersion','purchasedQuantity','purchasedOrderQuantities','purchasedUnallocatedQuantity'].some(key=>Object.hasOwn(item,key))))try{purchaseReceiptOriginalLines(request.items);purchaseReceiptState(request,headers,lines)}catch{fail();}continue;}
    let originals;try{purchaseReceiptState(request,headers,lines);originals=purchaseReceiptOriginalLines(request.items);}catch{fail();}
    if((request.status==='received'&&!request.received_at)||(request.status==='partially_received'&&request.received_at))fail();
    for(const header of headers)if(!header.id||!header.receipt_no||!header.operation_key||!header.received_by_user_id||!header.received_by_name||!header.received_at||!header.movement_date)fail();
    for(const line of lines){
      const header=headers.find(row=>row.id===line.receipt_id),original=originals.find(row=>row.lineId===line.request_line_id),movement=movements.get(line.movement_id),item=stock.get(line.inventory_item_id);
      if(!header||!original||!movement||!item||usedMovements.has(line.movement_id)||line.quantity_text!==String(line.quantity)||line.supplier_name!==(original.supplierName||request.supplier_name||''))fail();
      const custody=data.purchase_cleanroom_custody?.find(c=>c.receipt_line_id===line.id);
      if(!line.lot_number){
        if(line.lot_number!==''||custody||(original.warehouseId||request.warehouse_id)!==line.warehouse_id)fail();
        const expected=purchaseReceiptLotExemptionEvidence({lineId:line.id,requestLineId:line.request_line_id,receiptId:line.receipt_id,
          requestId:line.request_id,warehouseId:line.warehouse_id,inventoryItemId:line.inventory_item_id,movementId:line.movement_id,quantityText:line.quantity_text});
        let saved;try{saved=JSON.parse(lotExemptions.get(line.id)?.after_data||'null');}catch{fail();}
        if(!saved||!sameRecords([saved],[expected]))fail();
      }
      usedMovements.add(line.movement_id);
      if(movement.item_id!==line.inventory_item_id||movement.movement_type!=='in'||movement.quantity!==line.quantity||movement.movement_date!==header.movement_date||movement.reference_no!==request.request_no)fail();
      for(const [field,lineField] of [['warehouse_id','warehouse_id'],['unit','unit'],['supplier','supplier_name'],['lot_number','lot_number']]){const value=field==='warehouse_id'&&custody?custody.source_warehouse_id:line[lineField];if(movement[field]!==value||item[field]!==value)fail();}
      if(movement.item_name!==line.item_name||!line.catalog_item_id&&item.item_name!==line.item_name)fail();
      // A legacy name-based original can reuse an existing canonical stock row.
      // Canonical originals always keep their exact catalog identity.
      if(line.catalog_item_id&&item.catalog_item_id!==line.catalog_item_id)fail();
    }
  }
}

/** Produce a single transaction plan. The caller adds token consumption and audit in the same batch. */
export async function prepareBackupRestore(d1, target, current, allowed) {
  // Snapshots from before the optional invoice fields may omit their columns.
  for(const table of ['inventory_movements',...qcInvoiceTables]){
    const rows=target?.data?.[table];
    if(allowed.includes(table)&&Array.isArray(rows)&&rows.length&&rows.every(row=>row&&!Object.hasOwn(row,'invoice_no'))){
      const columns=(await d1.prepare(`PRAGMA table_info(${table})`).all()).results;
      if(columns.some(column=>column.name==='invoice_no'))
        target={...target,data:{...target.data,[table]:rows.map(row=>({...row,invoice_no:''}))}};
    }
  }
  target=prepareOperationalRecipeBackup(target,current,allowed);
  for (const table of ['payroll_overtime_sources','warehouse_catalog_assignments','injection_softener_deliveries',
    'personnel_supervision_overrides','goods_requests','goods_request_purchases','goods_request_deliveries']) {
    if (allowed.includes(table) && Array.isArray(target?.tables) && target.data &&
        !target.tables.includes(table) && !Object.hasOwn(target.data,table) &&
        Array.isArray(current?.data?.[table]) && current.data[table].length===0) {
      target={...target,tables:[...target.tables,table],data:{...target.data,[table]:[]}};
    }
  }
  const origins=await prepareReturnOrigins(d1,target,current,allowed);
  target=origins.target;
  target=await prepareInjectionMaterialBackup(d1,target,current,allowed,invalid);
  // Older snapshots predate the optional softener field. Preserve the
  // unknown state without silently erasing any value recorded since then.
  if(allowed.includes('injection_material_requests')&&Array.isArray(target?.data?.injection_material_requests)&&Array.isArray(current?.data?.injection_material_requests)){
    const rows=target.data.injection_material_requests,missing=rows.filter(row=>row&&typeof row==='object'&&!Object.hasOwn(row,'softener_weight_grams'));
    if(!rows.length&&current.data.injection_material_requests.some(row=>row?.softener_weight_grams!=null))invalid('بازیابی خالی، مقادیر ثبت‌شدهٔ نرم‌کننده را پوشش نمی‌دهد؛ تطبیق پشتیبان لازم است.');
    if(missing.length){
      if(missing.length!==rows.length||current.data.injection_material_requests.some(row=>row?.softener_weight_grams!=null))invalid('بازیابی نسخهٔ قدیمی، مقادیر ثبت‌شدهٔ نرم‌کننده را پوشش نمی‌دهد؛ تطبیق پشتیبان لازم است.');
      target={...target,data:{...target.data,injection_material_requests:rows.map(row=>({...row,softener_weight_grams:null}))}};
    }
  }
  target=await prepareForcepsDefectBackup(d1,target,current,allowed,invalid);
  target=await prepareAssemblyModuleBackup(d1,target,current,allowed,invalid);
  target=await prepareFinanceCounterpartyBackup(d1,target,allowed,invalid);
  target=await prepareBankReconciliationBackup(d1,target,allowed,invalid);
  target=await preparePurchaseStageReminderSnapshot(d1,target,current,allowed,invalid);
  const custodyInstalled=await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('purchase_cleanroom_custody','purchase_cleanroom_handoffs','purchase_cleanroom_counts')").all();
  const selectedCustody=purchaseCustodyTables.filter(name=>allowed.includes(name));
  if(selectedCustody.length&&(selectedCustody.length!==3||custodyInstalled.results.length!==3||!purchaseCustodyGroup.every(name=>allowed.includes(name))))invalid('بازیابی تحویل خرید کلین‌روم باید دفتر خرید، هر سه دفتر تحویل و شمارش، حواله‌ها، موجودی و گردش همان نسخه را شامل شود.');
  const liveCustody={};
  if(custodyInstalled.results.length===3)for(const name of purchaseCustodyTables)liveCustody[name]=(await d1.prepare(`SELECT * FROM ${quote(name)}`).all()).results;
  if(selectedCustody.length===3&&target?.data&&Array.isArray(target.tables)&&purchaseCustodyTables.every(name=>!Object.hasOwn(target.data,name))&&['purchase_requests','warehouse_transfers','inventory_items','inventory_movements'].every(name=>Array.isArray(target.data[name]))){target={...target,tables:[...target.tables,...purchaseCustodyTables],data:{...target.data,...Object.fromEntries(purchaseCustodyTables.map(name=>[name,[]]))}};}
  const purchaseTables=['purchase_requests','purchase_request_sources','purchase_shortage_claims'];
  const selectedPurchase=purchaseTables.filter(name=>allowed.includes(name));
  const selectedReceipt=receiptTables.filter(name=>allowed.includes(name));
  const targetHeaders=target?.data?.purchase_receipts;
  if(selectedReceipt.includes('purchase_receipts')&&Array.isArray(targetHeaders)&&targetHeaders.length&&targetHeaders.every(row=>row&&!Object.hasOwn(row,'invoice_no'))){
    const columns=(await d1.prepare('PRAGMA table_info(purchase_receipts)').all()).results;
    if(columns.some(column=>column.name==='invoice_no'))
      target={...target,data:{...target.data,purchase_receipts:targetHeaders.map(row=>({...row,invoice_no:''}))}};
  }
  const targetLines=target?.data?.purchase_receipt_lines;
  if(selectedReceipt.includes('purchase_receipt_lines')&&Array.isArray(targetLines)&&targetLines.length&&targetLines.every(row=>row&&!Object.hasOwn(row,'overage_quantity_text'))){
    const columns=(await d1.prepare('PRAGMA table_info(purchase_receipt_lines)').all()).results;
    if(columns.some(column=>column.name==='overage_quantity_text'))
      target={...target,data:{...target.data,purchase_receipt_lines:targetLines.map(row=>({...row,overage_quantity_text:'0'}))}};
  }
  const physicalSelected=physicalTables.some(name=>allowed.includes(name));
  const receiptSchema=(selectedPurchase.length||selectedReceipt.length||physicalSelected)?await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('purchase_receipts','purchase_receipt_lines')").all():{results:[]};
  const hasReceiptSchema=receiptSchema.results.length>0;
  if(selectedReceipt.length||selectedPurchase.length&&hasReceiptSchema){
    if(selectedReceipt.length!==2||selectedPurchase.length!==3||receiptSchema.results.length!==2)invalid('بازیابی درخواست خرید، منشأ، ادعاها و دفتر رسید باید یکپارچه باشد.');
  }
  if(selectedReceipt.length===2&&target?.data&&Array.isArray(target.tables)&&
    receiptTables.every(name=>!Object.hasOwn(target.data,name))&&Array.isArray(target.data.purchase_requests)&&
    target.data.purchase_requests.every(row=>row&&!Object.hasOwn(row,'receipt_tracking_version'))&&physicalTables.every(name=>allowed.includes(name)&&Array.isArray(target.data[name]))){
    // Only the genuine pre102 shape may gain marker0 and empty receipt sidecars.
    target={...target,tables:[...target.tables,...receiptTables],data:{...target.data,purchase_requests:target.data.purchase_requests.map(row=>({...row,receipt_tracking_version:0})),purchase_receipts:[],purchase_receipt_lines:[]}};
  }
  if(selectedPurchase.length && selectedPurchase.length!==purchaseTables.length){
    const existing=await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('purchase_request_sources','purchase_shortage_claims')").all();
    if(selectedPurchase.some(name=>name!=='purchase_requests')||existing.results.length)invalid('بازیابی درخواست خرید و منشأ و ادعاهای کسری باید یکپارچه باشد.');
  }
  const legacyFinanceMissing=allowed.includes('finance_transaction_cancellations') && target?.data && !Object.hasOwn(target.data,'finance_transaction_cancellations') && Object.hasOwn(target.data,'finance_transactions');
  // The two additive purchase tables are one legacy difference: never retain
  // live claims when replacing originals from a pre-source backup.
  if(selectedPurchase.length===purchaseTables.length && target?.data && Array.isArray(target.tables) &&
    !Object.hasOwn(target.data,'purchase_request_sources') && !Object.hasOwn(target.data,'purchase_shortage_claims') &&
    equalNames(target.tables,allowed.filter(name=>!purchaseTables.slice(1).includes(name)&&!(legacyFinanceMissing&&name==='finance_transaction_cancellations'))) && equalNames(Object.keys(target.data),target.tables)){
    target={...target,tables:[...target.tables,...purchaseTables.slice(1)],data:{...target.data,purchase_request_sources:[],purchase_shortage_claims:[]}};
  }
  const cancellationTable='finance_transaction_cancellations',transactionsTable='finance_transactions';
  if(allowed.includes(transactionsTable)&&!allowed.includes(cancellationTable)){
    const sidecar=await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='finance_transaction_cancellations'").all();
    if(sidecar.results.length)invalid('بازیابی گردش باید سابقهٔ ابطال همان نسخه را نیز شامل شود.');
  }
  if(allowed.includes(cancellationTable)&&!allowed.includes(transactionsTable))invalid('بازیابی سابقهٔ ابطال بدون گردش‌های همان نسخه مجاز نیست.');
  // Exactly one additive legacy difference is accepted. Never carry live cancellations
  // across replacement originals; unrelated partial plans leave this table untouched.
  if(allowed.includes(cancellationTable)&&target?.data&&Array.isArray(target.tables)&&
    !Object.hasOwn(target.data,cancellationTable)&&Object.hasOwn(target.data,transactionsTable)&&
    equalNames(target.tables,allowed.filter(name=>name!==cancellationTable))&&equalNames(Object.keys(target.data),target.tables)){
    target={...target,tables:[...target.tables,cancellationTable],data:{...target.data,[cancellationTable]:[]}};
  }
  if(!selectedCustody.length&&liveCustody.purchase_cleanroom_custody?.length){
    const handoffs=liveCustody.purchase_cleanroom_handoffs,counts=liveCustody.purchase_cleanroom_counts;
    const linkedLines=(await d1.prepare('SELECT id,request_id,receipt_id,inventory_item_id,movement_id FROM purchase_receipt_lines WHERE id IN (SELECT receipt_line_id FROM purchase_cleanroom_custody)').all()).results;
    const liveHolds=(await d1.prepare("SELECT id FROM stock_reservations WHERE source_type='purchase_cleanroom'").all()).results;
    const protectedIds={stock_reservations:new Set(liveHolds.map(r=>r.id)),purchase_requests:new Set(linkedLines.map(l=>l.request_id)),purchase_receipts:new Set(linkedLines.map(l=>l.receipt_id)),purchase_receipt_lines:new Set(linkedLines.map(l=>l.id)),warehouse_transfers:new Set(handoffs.map(h=>h.transfer_id)),inventory_items:new Set([...linkedLines.map(l=>l.inventory_item_id),...counts.map(c=>c.inventory_item_id)]),inventory_movements:new Set([...linkedLines.map(l=>l.movement_id),...handoffs.map(h=>h.dispatch_movement_id),...counts.map(c=>c.movement_id)])};
    for(const [name,ids] of Object.entries(protectedIds))if(allowed.includes(name)&&Array.isArray(target?.data?.[name])&&Array.isArray(current?.data?.[name])&&!sameRecords(target.data[name].filter(r=>ids.has(r.id)),current.data[name].filter(r=>ids.has(r.id))))invalid('بازیابی رکورد متصل به تحویل خرید بدون دفتر تحویل و شمارش همان نسخه مجاز نیست.');
  }
  target=await preparePurchaseCoverageBackup(d1,target,allowed,invalid);
  target=await prepareHrFinanceBackup(d1,target,current,allowed,invalid);
  target=await prepareInjectionOutputBackup(d1,target,current,allowed,invalid);
  const recordCount = validateSnapshot(target, allowed); validateSnapshot(current, allowed);
  if(allowed.includes(cancellationTable)){
    const ids=new Set(target.data[transactionsTable].map(row=>row.id));
    if(target.data[cancellationTable].some(row=>!ids.has(row.transaction_id)))invalid('سابقهٔ ابطال به گردش موجود در همین پشتیبان متصل نیست.');
  }
  if(selectedPurchase.length===purchaseTables.length){
    const requestIds=new Set(target.data.purchase_requests.map(row=>row?.id));
    const sourceIds=new Set(target.data.purchase_request_sources.map(row=>row?.request_id));
    const claimedIds=new Set(target.data.purchase_shortage_claims.map(row=>row?.request_id));
    const linkedMetadata=value=>value && typeof value==='object' &&
      (value.sourceType==='production_shortage'||value.source_type==='production_shortage'||
        (Array.isArray(value.workOrderIds)&&value.workOrderIds.length>0));
    for(const row of target.data.purchase_requests){
      let items;try{items=JSON.parse(row?.items);}catch{invalid('اقلام درخواست خرید در پشتیبان قابل خواندن نیستند.');}
      if(!Array.isArray(items))invalid('اقلام درخواست خرید در پشتیبان باید آرایه باشند.');
      const linked=linkedMetadata(row)||linkedMetadata(items)||(Array.isArray(items)&&items.some(linkedMetadata));
      if(linked&&(!sourceIds.has(row?.id)||!claimedIds.has(row?.id)))invalid('درخواست خرید دارای منشأ کسری بدون منشأ و ادعاهای همان پشتیبان معتبر نیست.');
    }
    if(target.data.purchase_request_sources.some(row=>!claimedIds.has(row?.request_id)))invalid('منشأ خرید بدون ادعای کسری همان پشتیبان معتبر نیست.');
    for(const source of target.data.purchase_request_sources){
      const request=target.data.purchase_requests.find(row=>row?.id===source?.request_id);
      if(!request)continue; // The orphan check below reports missing originals.
      const fail=()=>invalid('اقلام و ادعاهای کسری خرید در همین پشتیبان یکسان نیستند.');
      let items;try{items=JSON.parse(request.items);}catch{fail();}
      if(source.source_type!=='production_shortage'||!Array.isArray(items)||!items.length)fail();
      const active=['pending','under_review','approved','purchasing','awaiting_confirmation','purchased','partially_received'].includes(request.status)?1:['rejected','received','cancelled'].includes(request.status)?0:null;
      if(active===null)fail();
      const claims=target.data.purchase_shortage_claims.filter(row=>row?.request_id===request.id),expected=new Set();
      for(const item of items){
        if(item?.sourceType!=='production_shortage'||!item.lineId||!item.catalogItemId||!item.unit||!Array.isArray(item.workOrderIds)||!item.workOrderIds.length||new Set(item.workOrderIds).size!==item.workOrderIds.length||!Number.isInteger(item.readRevision)||!(item.expectedShortage>0))fail();
        let shortage=0;
        for(const orderId of item.workOrderIds){
          if(typeof orderId!=='string'||!orderId)fail();
          const key=JSON.stringify([item.lineId,orderId]);if(expected.has(key))fail();expected.add(key);
          const matches=claims.filter(row=>row.line_id===item.lineId&&row.order_id===orderId);
          if(matches.length!==1)fail();const claim=matches[0];
          if(claim.catalog_item_id!==item.catalogItemId||claim.unit!==item.unit||claim.active!==active||claim.read_revision!==item.readRevision||!claim.bom_revision_id||!Number.isFinite(claim.expected_shortage)||claim.expected_shortage<=0)fail();
          shortage+=claim.expected_shortage;
        }
        if(!Number.isFinite(item.expectedShortage)||Math.abs(shortage-item.expectedShortage)>1e-7)fail();
      }
      if(claims.length!==expected.size)fail();
    }
    if(target.data.purchase_request_sources.some(row=>!requestIds.has(row?.request_id)) ||
      target.data.purchase_shortage_claims.some(row=>!sourceIds.has(row?.request_id)))invalid('منشأ یا ادعای کسری خرید به درخواست موجود در همین پشتیبان متصل نیست.');
  }
  const tables = new Map();
  for (const name of allowed) {
    const info = await d1.prepare(`PRAGMA table_info(${quote(name)})`).all();
    const columns = info.results.map(row => row.name);
    if (!columns.length) invalid(`ساختار جدول ${name} پیدا نشد.`);
    for (const snapshot of [target, current]) for (const row of snapshot.data[name]) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || !equalNames(Object.keys(row), columns)) invalid(`ستون‌های یک رکورد در ${name} با ساختار فعلی یکسان نیستند؛ بازیابی متوقف شد.`);
      for (const column of info.results) {
        const value = row[column.name];
        if (name==='inventory_movements'&&column.name==='invoice_no'&&(typeof value!=='string'||value&&row.movement_type!=='in'))
          invalid('شماره فاکتور/قبض گردش ورودی در پشتیبان معتبر نیست.');
        if (qcInvoiceTables.includes(name)&&column.name==='invoice_no'&&typeof value!=='string')
          invalid('شماره فاکتور/قبض کنترل کیفیت در پشتیبان معتبر نیست.');
        if (value !== null && !['string','number'].includes(typeof value)) invalid(`نوع مقدار در ${name}.${column.name} معتبر نیست.`);
        if ((typeof value === 'number' && !Number.isFinite(value)) || (value === null && column.notnull)) invalid(`مقدار الزامی یا عدد در ${name}.${column.name} معتبر نیست.`);
      }
    }
    const foreignKeys = await d1.prepare(`PRAGMA foreign_key_list(${quote(name)})`).all();
    tables.set(name, { columns, dependencies: [...new Set(foreignKeys.results.map(row => row.table))].filter(table => table !== name && allowed.includes(table)) });
  }
  if(selectedCustody.length===3){tables.get('purchase_cleanroom_custody').dependencies.push('stock_reservations');tables.get('stock_reservations').dependencies.push('inventory_items');}
  if(tables.has(cancellationTable))tables.get(cancellationTable).dependencies.push(transactionsTable);
  if(selectedPurchase.length===purchaseTables.length){
    tables.get('purchase_request_sources').dependencies.push('purchase_requests');
    tables.get('purchase_shortage_claims').dependencies.push('purchase_request_sources');
  }
  const lotExemptions=new Map();
  if(selectedReceipt.length===2){
    const logical=['purchase_requests',...receiptTables];
    const tracked=[...target.data.purchase_requests,...current.data.purchase_requests].some(row=>row.receipt_tracking_version===1)||target.data.purchase_receipts.length||current.data.purchase_receipts.length;
    if(tracked&&logical.some(name=>!sameRecords(target.data[name],current.data[name]))&&!physicalTables.every(name=>allowed.includes(name)))invalid('بازیابی خرید دارای رسید بدون موجودی و گردش همان نسخه مجاز نیست.');
    const data={...target.data};
    for(const name of physicalTables)if(!allowed.includes(name))data[name]=(await d1.prepare(`SELECT * FROM ${quote(name)}`).all()).results;
    if(custodyInstalled.results.length===3){for(const name of purchaseCustodyTables)if(!allowed.includes(name))data[name]=liveCustody[name];if(!allowed.includes('warehouse_transfers'))data.warehouse_transfers=(await d1.prepare('SELECT * FROM warehouse_transfers').all()).results;if(!allowed.includes('stock_reservations'))data.stock_reservations=(await d1.prepare('SELECT * FROM stock_reservations').all()).results;}
    const blankLotIds=data.purchase_receipt_lines.filter(line=>line?.lot_number==='').map(line=>purchaseReceiptLotExemptionAuditId(line.id));
    if(blankLotIds.length){
      const installed=await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='audit_events'").first();
      if(installed){
        const {results}=await d1.prepare(`SELECT id,entity_id,after_data FROM audit_events WHERE area='purchase' AND action='receipt_lot_exemption'
          AND entity_type='purchase_receipt_line' AND id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(blankLotIds)).all();
        for(const proof of results)if(proof.id===purchaseReceiptLotExemptionAuditId(proof.entity_id))lotExemptions.set(proof.entity_id,proof);
      }
    }
    validateReceiptSnapshot(data,lotExemptions);
    validatePurchaseCustodySnapshot(data,invalid);
  }else if(physicalSelected&&hasReceiptSchema){
    // A partial inventory restore may change unrelated rows, but may never
    // detach or rewind the physical evidence of an excluded purchase receipt.
    const lines=(await d1.prepare('SELECT inventory_item_id,movement_id FROM purchase_receipt_lines').all()).results;
    for(const name of physicalTables.filter(name=>allowed.includes(name))){
      const ids=new Set(lines.map(row=>row[name==='inventory_items'?'inventory_item_id':'movement_id']));
      if(!sameRecords(target.data[name].filter(row=>ids.has(row.id)),current.data[name].filter(row=>ids.has(row.id))))invalid('بازیابی موجودی یا گردش متصل به رسید خرید باید دفتر رسید همان نسخه را نیز شامل شود.');
    }
  }
  const order = [], visiting = new Set(), visited = new Set();
  const visit = name => {
    if (visited.has(name)) return;
    if (visiting.has(name)) invalid('وابستگی حلقوی جداول به مسیر بازیابی تخصصی نیاز دارد.');
    visiting.add(name); tables.get(name).dependencies.forEach(visit); visiting.delete(name); visited.add(name); order.push(name);
  };
  allowed.forEach(visit);
  const consolidation=await prepareInventoryConsolidationBackup(d1,target,current,allowed);
  const settlements=await prepareInjectionSettlementRestore(d1,target,current,allowed);
  const retainedById=consolidation.retained;
  for(const [name,ids] of settlements.retained){
    retainedById.set(name,new Set([...(retainedById.get(name)??[]),...ids]));
  }
  const retainedLots=new Set([...origins.retainedItems,...(retainedById.get('inventory_items')??[])]);
  if(retainedLots.size)retainedById.set('inventory_items',retainedLots);
  const changed = new Set(allowed.filter(name => !sameRows(target.data[name], current.data[name], tables.get(name).columns)));
  // Child rows must be removed first when a changed parent is replaced (RESTRICT/CASCADE).
  let expanded = true;
  while (expanded) { expanded = false; for (const name of order) if (!changed.has(name) && tables.get(name).dependencies.some(parent => changed.has(parent))) { changed.add(name); expanded = true; } }
  const guards = [...consolidation.guards,...settlements.guards], inserts = [],stagedProcessingReleases=injectionOutputRestoreStaging(target,current);
  for (const name of order) {
    const { columns } = tables.get(name); const fields = columns.map(quote).join(',');
    const currentChunks = chunks(current.data[name]);
    guards.push(d1.prepare(`WITH saved AS (${currentChunks.map(() => `SELECT ${projection(columns)} FROM json_each(?)`).join(' UNION ALL ')})
      SELECT CASE WHEN (SELECT COUNT(*) FROM ${quote(name)}) = (SELECT COUNT(*) FROM saved)
        AND NOT EXISTS (SELECT ${fields} FROM ${quote(name)} EXCEPT SELECT ${fields} FROM saved)
        AND NOT EXISTS (SELECT ${fields} FROM saved EXCEPT SELECT ${fields} FROM ${quote(name)})
      THEN 1 ELSE json('BACKUP_RESTORE_CONFLICT') END`).bind(...currentChunks));
    // HR preflight requires every retained immutable original/decision to be
    // identical in target. Append only missing IDs; never ignore invalid new rows.
    const retainedKey=name===returnOriginTable?'item_id':retainedById.has(name)?'id':
      assemblyModuleImmutableKeys[name]||injectionOutputRestoreKeys[name]||(manualAttendanceBackupTables.includes(name)?'id':null);
    const retainedIds=retainedById.get(name)??(retainedKey?new Set(current.data[name].map(row=>row[retainedKey])):null);
    let restoredRows=retainedIds?target.data[name].filter(row=>!retainedIds.has(row[retainedKey])):target.data[name];
    // Keep the validated snapshot intact. A closed batch with newly restored
    // immutable processing events is open only inside this atomic insert plan.
    if(name==='quality_releases')restoredRows=restoredRows.map(row=>stagedProcessingReleases.has(row.id)?{...row,status:'pending_qc'}:row);
    if(name==='component_processing_events')restoredRows=[...restoredRows].sort((a,b)=>String(a.release_id).localeCompare(String(b.release_id))||(['wash','print','laser'].indexOf(a.stage)-['wash','print','laser'].indexOf(b.stage))||a.expected_version-b.expected_version);
    if (changed.has(name) && restoredRows.length) for (const part of chunks(restoredRows)) inserts.push(d1.prepare(`INSERT ${purchaseStageTables.includes(name)?'OR IGNORE ':''}INTO ${quote(name)} (${fields}) SELECT ${projection(columns)} FROM json_each(?)`).bind(part));
  }
  const statements = [
    ...guards,
    ...(lotExemptions.size?[d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM json_each(?) saved WHERE NOT EXISTS(
      SELECT 1 FROM audit_events a WHERE a.id=json_extract(saved.value,'$.id') AND a.entity_id=json_extract(saved.value,'$.entity_id')
      AND a.after_data=json_extract(saved.value,'$.after_data') AND a.area='purchase' AND a.action='receipt_lot_exemption'
      AND a.entity_type='purchase_receipt_line')) THEN 1 ELSE json('BACKUP_RESTORE_CONFLICT') END`)
      .bind(JSON.stringify([...lotExemptions.values()]))]:[]),
    d1.prepare('PRAGMA defer_foreign_keys = ON'),
    ...[...order].reverse().filter(name => changed.has(name)&&name!==returnOriginTable&&!purchaseStageTables.includes(name)&&!manualAttendanceBackupTables.includes(name)&&!Object.hasOwn(injectionOutputRestoreKeys,name)&&!Object.hasOwn(assemblyModuleImmutableKeys,name)).map(name => {
      const retained=retainedById.get(name);
      return retained?.size
        ?d1.prepare(`DELETE FROM ${quote(name)} WHERE id NOT IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...retained]))
        :d1.prepare(`DELETE FROM ${quote(name)}`);
    }),
    ...inserts,
    ...[...stagedProcessingReleases].map(([id,status])=>d1.prepare('UPDATE quality_releases SET status=? WHERE id=?').bind(status,id)),
    d1.prepare("SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM pragma_foreign_key_check) THEN 1 ELSE json('BACKUP_RESTORE_FOREIGN_KEY_CONFLICT') END"),
  ];
  if (statements.length > 750) invalid('تعداد عملیات این فایل از سقف بازیابی داخل برنامه بیشتر است.');
  return { statements, recordCount, tableCount: order.length };
}
