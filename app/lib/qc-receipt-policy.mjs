// Activation is deliberately absent here. Production boot inserts the singleton
// once; GET, ordinary writes and process restarts never extend its expiry.
export const QC_GRACE_POLICY_ID='finished-products-7-days';
export const QC_GRACE_SOURCES_SQL="'production','packaging','packaging_stapler','module_stapler_packaging'";
export const QC_GRACE_ACTIVE_SQL=`EXISTS(SELECT 1 FROM qc_receipt_policies p WHERE p.id='${QC_GRACE_POLICY_ID}' AND datetime(p.starts_at)<=datetime('now') AND datetime(p.expires_at)>datetime('now'))`;
export function effectiveQcStatusSql(alias='q',hasQcStatus=true){
 const stored=hasQcStatus?`${alias}.qc_status`:"''";
 return `CASE WHEN ${alias}.status IN ('qc_rejected','rejected','quarantine','quarantined','hold') THEN ${alias}.status WHEN ${stored}<>'' THEN ${stored} WHEN ${alias}.status='received' THEN 'unknown' ELSE ${alias}.status END`;
}
export function pendingQcSql(alias='q',hasQcStatus=true){
 const stored=hasQcStatus?`${alias}.qc_status`:"''";
 return `((${alias}.status='pending_qc' AND ${stored} IN ('','pending_qc')) OR (${alias}.status='received' AND ${stored}='pending_qc'))`;
}
/** Read-only capability detection for pre-migration viewers. @param {D1Database} d1 */
export async function hasQcStatusColumn(d1){return (await d1.prepare('PRAGMA table_info(quality_releases)').all()).results.some(row=>row.name==='qc_status');}
// Owner policy: QC is informational. Only the physical document lifecycle gates a receipt.
export const OPEN_RELEASE_STATUSES=['pending_qc','qc_approved','qc_rejected','rejected','quarantine','quarantined','hold'];
export function releaseCanReceive(status){return OPEN_RELEASE_STATUSES.includes(status);}
export function qcReceiptAllowedSql(alias='q'){
 return `${alias}.status IN ('pending_qc','qc_approved','qc_rejected','rejected','quarantine','quarantined','hold')`;
}
// Physical lineage, independent of QC: a represented batch must not be credited
// again through its original document or another NCR followup.
export function physicalReceiptLineageAvailableSql(alias='q'){
 return `NOT EXISTS(SELECT 1 FROM quality_nonconformities lineage_n
 JOIN quality_releases lineage_child ON lineage_child.id=lineage_n.followup_release_id
 WHERE lineage_n.source_release_id=COALESCE((SELECT parent_n.source_release_id FROM quality_nonconformities parent_n
 WHERE parent_n.id=${alias}.source_record_id AND parent_n.followup_release_id=${alias}.id),${alias}.id)
 AND lineage_child.id<>${alias}.id AND lineage_child.status='received')`;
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
/** Compatibility call sites contain only QC checks; adjacent physical stock,
 * reservation, identity, authorization and idempotency guards remain authoritative.
 * No schema activation, QC mutation, implicit pass or grace expiry is involved.
 * @param {D1Database} d1 @param {string} itemName @param {string} lotNumber
 * @returns {Promise<D1PreparedStatement>}
 */
export async function qcStockMovementGuard(d1,itemName,lotNumber){return d1.prepare('SELECT 1 AS qc_informational');}
/** @param {D1Database} d1 @param {string} itemName @param {string} lotNumber */
export async function qcPendingTransferGuard(d1,itemName,lotNumber){return d1.prepare('SELECT 1 AS qc_informational');}
export function qcMovementErrorResponse(error){
 if(error instanceof Error&&/malformed JSON/i.test(error.message))return Response.json({error:'وضعیت سند یا موجودی هم‌زمان تغییر کرده است؛ تازه‌سازی کنید. عملیات تکراری ثبت نشد.'},{status:409});
 return null;
}
