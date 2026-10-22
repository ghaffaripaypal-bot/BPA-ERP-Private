// Activation is deliberately absent here. Production boot inserts the singleton
// once; GET, ordinary writes and process restarts never extend its expiry.
export const QC_GRACE_POLICY_ID='finished-products-7-days';
export const QC_GRACE_SOURCES_SQL="'production','packaging','packaging_stapler','module_stapler_packaging'";
export const QC_GRACE_ACTIVE_SQL=`EXISTS(SELECT 1 FROM qc_receipt_policies p WHERE p.id='${QC_GRACE_POLICY_ID}' AND datetime(p.starts_at)<=datetime('now') AND datetime(p.expires_at)>datetime('now'))`;
export function effectiveQcStatusSql(alias='q',hasQcStatus=true){
 const stored=hasQcStatus?`${alias}.qc_status`:"''";
 return `CASE WHEN ${alias}.status IN ('qc_rejected','rejected','quarantine','quarantined','hold') THEN ${alias}.status WHEN ${stored}<>'' THEN ${stored} WHEN ${alias}.status='received' THEN 'qc_approved' ELSE ${alias}.status END`;
}
export function pendingQcSql(alias='q',hasQcStatus=true){
 const stored=hasQcStatus?`${alias}.qc_status`:"''";
 return `((${alias}.status='pending_qc' AND ${stored} IN ('','pending_qc')) OR (${alias}.status='received' AND ${stored}='pending_qc'))`;
}
/** Read-only capability detection for pre-migration viewers. @param {D1Database} d1 */
export async function hasQcStatusColumn(d1){return (await d1.prepare('PRAGMA table_info(quality_releases)').all()).results.some(row=>row.name==='qc_status');}
export function qcReceiptAllowedSql(alias='q'){
 return `((${alias}.status='qc_approved' AND (${alias}.qc_status='' OR ${alias}.qc_status='qc_approved') OR (${alias}.status='pending_qc' AND (${alias}.qc_status='' OR ${alias}.qc_status='pending_qc') AND ${alias}.source_type IN (${QC_GRACE_SOURCES_SQL}) AND ${QC_GRACE_ACTIVE_SQL}
   AND NOT EXISTS(SELECT 1 FROM quality_nonconformities followup WHERE followup.followup_release_id=${alias}.id OR followup.id=${alias}.source_record_id)))
   AND NOT EXISTS(SELECT 1 FROM quality_nonconformities n WHERE n.product_name=${alias}.item_name AND n.lot_number=${alias}.lot_number AND n.status NOT IN ('closed_released','closed_disposed')
     AND NOT (${alias}.source_type='ncr_disposal' AND n.id=${alias}.source_record_id AND n.followup_release_id=${alias}.id)))`;
}
/** Schema preparation never inserts an activation row. @param {D1Database} d1 */
export async function ensureQcReceiptSchema(d1){
 await d1.prepare(`CREATE TABLE IF NOT EXISTS qc_receipt_policies(id TEXT PRIMARY KEY NOT NULL,starts_at TEXT NOT NULL,expires_at TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`).run();
 const columns=await d1.prepare('PRAGMA table_info(quality_releases)').all();
 if(!columns.results.some(row=>row.name==='qc_status')){
  try{await d1.prepare("ALTER TABLE quality_releases ADD COLUMN qc_status TEXT NOT NULL DEFAULT ''").run();}
  catch(error){const retry=await d1.prepare('PRAGMA table_info(quality_releases)').all();if(!retry.results.some(row=>row.name==='qc_status'))throw error;}
 }
}
/** @param {D1Database} d1 */
export async function readQcGracePolicy(d1){
 try{
  const row=await d1.prepare(`SELECT starts_at as startsAt,expires_at as expiresAt,CASE WHEN datetime(starts_at)<=datetime('now') AND datetime(expires_at)>datetime('now') THEN 1 ELSE 0 END as active FROM qc_receipt_policies WHERE id=?`).bind(QC_GRACE_POLICY_ID).first();
  return {active:Boolean(row?.active),startsAt:row?.startsAt||null,expiresAt:row?.expiresAt||null};
 }catch(error){
  if(/no such table:\s*(?:main\.)?qc_receipt_policies\b/i.test(String(error)))return {active:false,startsAt:null,expiresAt:null};
  throw error;
 }
}
/** Exact product and source Lot are quality identities even after a transfer.
 * Any rejected/quarantined/unrecognized QC state blocks the remaining stock.
 * Legacy received releases retain their established approved interpretation.
 * @param {D1Database} d1 @param {string} itemName @param {string} lotNumber
 * @returns {Promise<D1PreparedStatement>}
 */
export async function qcStockMovementGuard(d1,itemName,lotNumber){
 await ensureQcReceiptSchema(d1);
 return d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM quality_releases q WHERE q.item_name=? AND q.lot_number=? AND
   (${effectiveQcStatusSql('q')})<>'qc_approved' AND NOT ((${effectiveQcStatusSql('q')})='pending_qc' AND q.status IN ('pending_qc','received') AND q.source_type IN (${QC_GRACE_SOURCES_SQL}) AND ${QC_GRACE_ACTIVE_SQL}))
   AND NOT EXISTS(SELECT 1 FROM warehouse_transfers t WHERE t.item_name=? AND t.lot_number=? AND
     (t.qc_status IN ('rejected','quarantine','quarantined','hold') OR (t.status='received' AND t.qc_status='pending' AND NOT ${QC_GRACE_ACTIVE_SQL})))
   AND NOT EXISTS(SELECT 1 FROM quality_nonconformities n WHERE n.product_name=? AND n.lot_number=? AND n.status NOT IN ('closed_released','closed_disposed'))
   THEN 1 ELSE json('QC_MOVEMENT_BLOCKED') END`).bind(itemName,lotNumber,itemName,lotNumber,itemName,lotNumber);
}
/** A transfer's own pending gate may only use the grace for a known finished
 * product release; raw/injection transfers remain under their normal QC gate.
 * @param {D1Database} d1 @param {string} itemName @param {string} lotNumber
 * @returns {Promise<D1PreparedStatement>}
 */
export async function qcPendingTransferGuard(d1,itemName,lotNumber){
 await ensureQcReceiptSchema(d1);
 return d1.prepare(`SELECT CASE WHEN ${QC_GRACE_ACTIVE_SQL} AND EXISTS(SELECT 1 FROM quality_releases q WHERE q.item_name=? AND q.lot_number=? AND q.source_type IN (${QC_GRACE_SOURCES_SQL}) AND (${effectiveQcStatusSql('q')}) IN ('pending_qc','qc_approved') AND q.status IN ('pending_qc','qc_approved','received')) THEN 1 ELSE json('QC_MOVEMENT_BLOCKED') END`).bind(itemName,lotNumber);
}
export function qcMovementErrorResponse(error){
 if(error instanceof Error&&/QC_MOVEMENT_BLOCKED|malformed JSON/i.test(error.message))return Response.json({error:'کیفیت یا موجودی این محصول و Lot اجازه گردش نمی‌دهد؛ بچ مردود یا قرنطینه است، مهلت انتظار QC پایان یافته یا وضعیت هم‌زمان تغییر کرده است.'},{status:409});
 return null;
}
