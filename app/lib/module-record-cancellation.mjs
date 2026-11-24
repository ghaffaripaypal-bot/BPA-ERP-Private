import { readModuleReceipt, reviseModuleExecution } from './assembly-module-execution.mjs';
import { readConsumption, reviseConsumptionStatements } from './production-optional-consumption.mjs';
import { ProductionRevisionError, stockAdjustment } from './production-revisions.mjs';
import { stockResultGuard } from './stock-transaction-guard.mjs';
import { dependentLockQcSql } from './stapler-lock-qc.mjs';
import { activeModuleRecordSql, moduleCreatorQuery } from './module-cancellation-state.mjs';
import { decodeModuleDetails, normalizeModuleText } from './module-context.mjs';
import { staplerIndicatorInput } from './stapler-indicator-policy.mjs';

const fail = (message, status=409) => { throw new ProductionRevisionError(message,status); };
const guard = (db, condition, ...args) => db.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE json('PRODUCTION_REVISION_CONFLICT') END`).bind(...args);
const dependencyMessage = 'این ثبت سند وابسته دارد؛ ابتدا ارسال، شستشو، بازرسی یا استفاده از خروجی را تعیین تکلیف کنید.';

async function assertNoDependency(db, sql, args, statements) {
  if (await db.prepare(sql).bind(...args).first()) fail(dependencyMessage);
  statements.push(guard(db,`NOT EXISTS (${sql})`,...args));
}

async function assertNoOutputCustody(db, itemId, recordId, statements) {
  await assertNoDependency(db,"SELECT 1 FROM warehouse_transfers WHERE item_id=? AND status NOT IN ('cancelled','rejected')",[itemId],statements);
  await assertNoDependency(db,`SELECT 1 FROM stock_reservations r JOIN inventory_items i ON i.warehouse_id=r.warehouse_id
    WHERE i.id=? AND r.status='active' AND r.quantity>r.fulfilled_qty
    AND (EXISTS(SELECT 1 FROM production_stock_allocations a WHERE a.reservation_id=r.id AND a.item_id=i.id)
      OR (NOT EXISTS(SELECT 1 FROM production_stock_allocations a WHERE a.reservation_id=r.id)
        AND (r.catalog_item_id=i.catalog_item_id AND i.catalog_item_id<>'' OR r.item_name=i.item_name)))`,[itemId],statements);
  await assertNoDependency(db,'SELECT 1 FROM assembly_module_washes WHERE item_id=?',[itemId],statements);
  await assertNoDependency(db,'SELECT 1 FROM inventory_movements WHERE item_id=? AND reference_no<>?',[itemId,recordId],statements);
}

async function guardPinnedStaplerIndicator(db,record,groups,approval,statements) {
  const reject=()=>fail('هویت یا سند برداشت اندیکاتور EO863 با ثبت اولیه تطابق ندارد؛ ابطال انجام نشد.');
  if(!approval||typeof approval.catalogId!=='string'||!approval.catalogId||
    typeof approval.warehouseId!=='string'||!approval.warehouseId||
    String(approval.code).toUpperCase()!==staplerIndicatorInput.code||approval.unit!==staplerIndicatorInput.unit) reject();

  // New routed/fallback debits carry the approved source string. Corrections
  // may also restore an earlier lot, so validate the refundable net by lot.
  let returnedQuantity=0;
  for(const {item,net,hasIndicatorDebit} of groups.values()){
    if(!hasIndicatorDebit||net===0)continue;
    if(net>0||item.catalog_item_id!==approval.catalogId||item.warehouse_id!==approval.warehouseId||item.unit!==approval.unit)reject();
    returnedQuantity-=net;
  }
  const indicatorName=staplerIndicatorInput.componentKey.slice('stapler:'.length);
  const indicatorWaste=decodeModuleDetails(record.scrap_details).waste
    .filter(row=>normalizeModuleText(row.part)===indicatorName).reduce((sum,row)=>sum+row.count,0);
  const expectedQuantity=record.total_count*staplerIndicatorInput.quantity+indicatorWaste;
  if(!Number.isSafeInteger(expectedQuantity)||expectedQuantity<=0||returnedQuantity!==expectedQuantity)reject();

  const catalogCheck='SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND base_unit=?';
  const identity=[approval.catalogId,approval.code,approval.unit];
  if(!await db.prepare(catalogCheck).bind(...identity).first())reject();
  statements.push(guard(db,'EXISTS('+catalogCheck+')',...identity));
}


async function reverseLegacyStock(db,user,record,statements,indicatorApproval) {
  const {results: movements} = await db.prepare(`SELECT m.id movementId,m.movement_type,m.quantity,m.warehouse_id movementWarehouse,
    m.unit movementUnit,m.item_name movementName,m.lot_number movementLot,m.notes movementNotes,i.*
    FROM inventory_movements m LEFT JOIN inventory_items i ON i.id=m.item_id WHERE m.reference_no=?`)
    .bind(record.id).all();
  const link=await db.prepare('SELECT version_id,entity_key FROM assembly_record_routes WHERE record_id=?').bind(record.id).first();
  const groups = new Map();
  for (const row of movements) {
    if (!row.id || !['production_consume','production_output'].includes(row.movement_type) || !Number.isFinite(row.quantity) ||
      row.warehouse_id!==row.movementWarehouse || row.unit!==row.movementUnit || row.item_name!==row.movementName ||
      row.lot_number!==row.movementLot || /^(HLDI|HLDR)-/.test(row.movementId)) {
      fail('سابقهٔ گردش این ثبت با سند اولیه تطابق قطعی ندارد؛ برگشت خودکار انجام نمی‌شود.');
    }
    const current=groups.get(row.id)||{item:row,net:0,hasOutput:false,hasIndicatorDebit:false};
    if(indicatorApproval!==undefined&&row.movement_type==='production_consume'&&row.quantity<0&&
      row.movementNotes?.includes(staplerIndicatorInput.source))current.hasIndicatorDebit=true;
    if(row.movement_type==="production_output")current.hasOutput=true;
    current.net+=row.quantity;
    groups.set(row.id,current);
  }
  if(indicatorApproval!==undefined)await guardPinnedStaplerIndicator(db,record,groups,indicatorApproval,statements);
  const notesFence=indicatorApproval!==undefined?" AND m.notes IS json_extract(saved.value,'$[8]')":'';
  const manifest=movements.map(row=>[row.movementId,row.movement_type,row.quantity,row.id,row.warehouse_id,row.unit,row.item_name,row.lot_number,
    ...(indicatorApproval!==undefined?[row.movementNotes]:[])]);
  statements.push(guard(db,`(SELECT COUNT(*) FROM inventory_movements WHERE reference_no=?)=?
    AND NOT EXISTS(SELECT 1 FROM json_each(?) saved WHERE NOT EXISTS(
      SELECT 1 FROM inventory_movements m WHERE m.id=json_extract(saved.value,'$[0]') AND m.reference_no=?
      AND m.movement_type=json_extract(saved.value,'$[1]') AND m.quantity=json_extract(saved.value,'$[2]')
      AND m.item_id=json_extract(saved.value,'$[3]') AND m.warehouse_id=json_extract(saved.value,'$[4]')
      AND m.unit=json_extract(saved.value,'$[5]') AND m.item_name=json_extract(saved.value,'$[6]') AND m.lot_number=json_extract(saved.value,'$[7]')${notesFence}))`,
    record.id,movements.length,JSON.stringify(manifest),record.id));
  for (const {item,net,hasOutput} of groups.values()) {
    if (Math.abs(net)<1e-10) continue;
    if (Math.abs(net)<0.0001) fail('مقدار قدیمی گردش قابل برگشت دقیق نیست.');
    if ((net>0)!==hasOutput) fail('گردش ورودی یا خروجی این ثبت جهت مشخص و قابل برگشت ندارد.');
    // A positive net is only reversible when the original, untouched output is still held in full.
    if (net>0) {
      if (Math.abs(Number(item.current_qty)-net)>1e-9) fail(dependencyMessage);
      if (link) {
        const provenance='SELECT 1 FROM assembly_flow_stock_entities WHERE item_id=? AND version_id=? AND entity_key=?';
        const source=[item.id,link.version_id,link.entity_key];
        if(item.id!=='ASMOUT-'+record.id||!await db.prepare(provenance).bind(...source).first())
          fail('منبع خروجی ماژول قابل تطبیق با نسخهٔ ثبت‌شده نیست.');
        statements.push(guard(db,'EXISTS('+provenance+')',...source));
      } else if(item.item_category!=='WIP استپلر 60P'||!item.lot_number.startsWith('STP-')||
        !item.lot_number.endsWith('-'+record.id.slice(-6))) fail('منبع خروجی قدیمی ماژول قابل اثبات نیست.');
      await assertNoOutputCustody(db,item.id,record.id,statements);
    }
    statements.push(guard(db,`EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND item_name=? AND unit=?
      AND lot_number=? AND catalog_item_id=? AND (?<=0 OR ABS(current_qty-?)<=0.000000001))`,
      item.id,item.warehouse_id,item.item_name,item.unit,item.lot_number,item.catalog_item_id,net,net));
    statements.push(stockResultGuard(db,item.id,item.warehouse_id,-net));
    statements.push(...stockAdjustment(db,user,item,-net,record.work_date,record.id,'سند جبرانی ابطال ثبت ماژول'));
  }
}

export async function cancelOwnModuleRegistration(db,user,input,commit) {
  const id=String(input.id??'').trim();
  if (!id||id.length>160) fail('شناسهٔ ثبت ماژول معتبر نیست.',400);
  const reason=typeof input.reason==='string'?input.reason.trim():'';
  if (reason.length<5||reason.length>1000) fail('علت ابطال را در ۵ تا ۱۰۰۰ نویسه وارد کنید.',400);
  const expectedRevision=input.expectedRevision;
  if (!Number.isSafeInteger(expectedRevision)||expectedRevision<0) fail('نسخهٔ سابقه معتبر نیست؛ فهرست را تازه کنید.');

  const creatorQuery=await moduleCreatorQuery(db);
  const ownerCheck=`(SELECT COUNT(DISTINCT userId) FROM (${creatorQuery}) WHERE recordId=?)=1 AND EXISTS(
    SELECT 1 FROM (${creatorQuery}) WHERE recordId=? AND userId=?)`;
  if (!await db.prepare(`SELECT 1 WHERE ${ownerCheck}`).bind(id,id,user.id).first())
    fail('فقط ثبت‌هایی که خودتان ارسال کرده‌اید و سند ثبت‌کننده دارند قابل ابطال‌اند.',403);
  const before=await db.prepare('SELECT * FROM module_records WHERE id=?').bind(id).first();
  if (!before) fail('سابقهٔ ثبت پیدا نشد.',404);
  const revisionCheck="(SELECT COUNT(*) FROM production_record_revisions WHERE source_type='module' AND source_id=?)=?";
  const stateCheck=`EXISTS(SELECT 1 FROM module_records m WHERE m.id=? AND ${activeModuleRecordSql('m.id')}) AND ${revisionCheck}`;
  if (!await db.prepare(`SELECT 1 WHERE ${stateCheck}`).bind(id,id,expectedRevision).first())
    fail('ثبت قبلاً ابطال شده یا تغییر کرده است؛ فهرست را تازه کنید.');

  const previous=await db.prepare('SELECT record_type,details_json FROM record_operation_details WHERE record_id=?').bind(id).first();
  let details={};
  if (previous) {
    try {details=JSON.parse(previous.details_json);} catch {fail('جزئیات این سند قابل خواندن نیست؛ ابطال خودکار متوقف شد.');}
    if (previous.record_type!=='module'||!details||typeof details!=='object'||Array.isArray(details)) fail('جزئیات سند معتبر نیست.');
  }
  if (details.forcepsDefect || details.operationalHolder) fail('گردش اختصاصی این فرم به برگشت مستند جداگانه نیاز دارد.');
  const activeWriter=`EXISTS(SELECT 1 FROM factory_users u
    LEFT JOIN role_permissions r ON r.role_title=u.role_title AND r.view_id='module'
    LEFT JOIN user_permission_overrides a ON a.user_id=u.id AND a.view_id='module'
    WHERE u.id=? AND u.is_active=1 AND COALESCE(a.can_view,r.can_view,0)=1
      AND COALESCE(a.can_record,r.can_record,0)=1)`;
  const statements=[
    guard(db,`${ownerCheck} AND ${activeWriter}`,id,id,user.id,user.id),
    guard(db,stateCheck,id,id,expectedRevision),
    guard(db,'(SELECT details_json FROM record_operation_details WHERE record_id=?) IS ?',id,previous?.details_json??null),
    // The existing close-period trigger must also fence an information-only cancellation.
    db.prepare('UPDATE module_records SET work_date=work_date WHERE id=?').bind(id),
  ];
  await assertNoDependency(db,dependentLockQcSql,[id],statements);
  await assertNoDependency(db,"SELECT 1 FROM qc_inspections WHERE trace_reference=?",['module-record:'+id],statements);
  await assertNoDependency(db,'SELECT 1 FROM assembly_ready_allocations WHERE module_id=?',[id],statements);
  await assertNoDependency(db,'SELECT 1 FROM stapler_output_sources WHERE id=? AND declared_quantity+legacy_quantity>0',[id],statements);
  await assertNoDependency(db,'SELECT 1 FROM workflow_module_outputs WHERE module_record_id=?',[id],statements);
  await assertNoDependency(db,'SELECT 1 FROM quality_releases WHERE source_record_id=?',[id],statements);
  // A production order consumption edge has custody-level semantics; keep it intact for reconciliation.
  const direct=await readModuleReceipt(db,id);
  for(const output of direct?.receipt.outputs??[])await assertNoOutputCustody(db,output.itemId,id,statements);
  const receiptReversal=await reviseModuleExecution(db,user,before,before,[],{cancel:true});
  if (receiptReversal) statements.push(...receiptReversal);
  else if (before.record_mode==='statistics_only') {
    const receipt=await readConsumption(db,id);
    if(receipt?.status!=='applied')await assertNoDependency(db,'SELECT 1 FROM inventory_movements WHERE reference_no=?',[id],statements);
    statements.push(...await reviseConsumptionStatements(db,user,{recordId:id,sourceType:'module',workDate:before.work_date},{cancel:true}));
  } else {
    await assertNoDependency(db,'SELECT 1 FROM assembly_consumptions WHERE workflow_record_id=? AND quantity<>0',[id],statements);
    await reverseLegacyStock(db,user,before,statements,details.staplerIndicatorApproval);
  }

  const cancellation={status:'cancelled',reason,by:user.displayName,at:new Date().toISOString()};
  statements.push(
    db.prepare(`INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'module',?)
      ON CONFLICT(record_id) DO UPDATE SET details_json=excluded.details_json`).bind(id,JSON.stringify({...details,moduleCancellation:cancellation})),
    db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
      VALUES(?,'production','cancel_record','module',?,?,?,?,?,?)`)
      .bind(crypto.randomUUID(),id,'ابطال ثبت ماژول عزیزی',JSON.stringify(before),JSON.stringify(cancellation),user.id,user.displayName),
  );
  await commit(statements,{id});
  return {id,cancellation};
}
