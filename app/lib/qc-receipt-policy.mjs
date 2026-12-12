// Activation is deliberately absent here. Production boot inserts the singleton
// once; GET, ordinary writes and process restarts never extend its expiry.
export const QC_GRACE_POLICY_ID='finished-products-7-days';
export const QC_GRACE_SOURCES_SQL="'production','packaging','packaging_stapler','module_stapler_packaging'";
// Owner approval on 1405/08/14: exactly20Tehran calendar days, never reboot-relative.
export const QC_OWNER_EXTENSION=Object.freeze({startsAt:'2026-11-04T20:30:00.000Z',expiresAt:'2026-11-24T20:30:00.000Z'});
export const QC_GRACE_ACTIVE_SQL=`((datetime('now')>=datetime('${QC_OWNER_EXTENSION.startsAt}') AND datetime('now')<datetime('${QC_OWNER_EXTENSION.expiresAt}')) OR EXISTS(SELECT 1 FROM qc_receipt_policies p WHERE p.id='${QC_GRACE_POLICY_ID}' AND datetime(p.starts_at)<=datetime('now') AND datetime(p.expires_at)>datetime('now')))`;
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
// The active pointer is cleared after a partial pass, but the child's source survives.
export function ncrChildLinkSql(ncr,child){
 return `(${child}.source_record_id=${ncr}.id OR ${child}.id=${ncr}.followup_release_id)`;
}
// A current handoff is physical, independent of QC. An older handoff is a
// distinct portion only when a final pass actually reduced the case balance.
function distinctPortionSql(n,child){
 return `(${n}.followup_release_id=${child}.id OR (${child}.source_type<>'ncr_disposal' AND EXISTS(
   SELECT 1 FROM qc_inspections accepted WHERE accepted.source_release_id=${child}.id
    AND accepted.finalized_release=1 AND accepted.result='pass' AND accepted.received_qty=${child}.quantity)))`;
}
export function physicalReceiptLineageAvailableSql(q='q'){
 // A received portion excludes the whole original, even after the pointer moves.
 return `(NOT EXISTS(SELECT 1 FROM quality_nonconformities root_n
   CROSS JOIN quality_releases credited ON ${ncrChildLinkSql('root_n','credited')}
   WHERE root_n.source_release_id=${q}.id AND credited.status='received')
 AND (${q}.source_type<>'ncr_disposal' OR EXISTS(SELECT 1 FROM quality_nonconformities disposal
   WHERE disposal.id=${q}.source_record_id AND disposal.followup_release_id=${q}.id))
 AND NOT EXISTS(SELECT 1 FROM quality_nonconformities owner
   LEFT JOIN quality_releases parent ON parent.id=owner.source_release_id
   WHERE ${ncrChildLinkSql('owner',q)} AND (
     owner.id<>${q}.source_record_id OR NOT ${distinctPortionSql('owner',q)}
     OR typeof(${q}.quantity) NOT IN ('integer','real') OR ${q}.quantity<=0
     OR (${q}.source_type='ncr_disposal' AND ${q}.quantity<>owner.rejected_qty)
     OR owner.product_name<>${q}.item_name OR owner.unit<>${q}.unit OR owner.lot_number<>${q}.lot_number
     OR (owner.source_release_id<>'' AND (
       parent.id IS NULL OR (parent.status<>'received' AND NOT ${qcReceiptAllowedSql('parent')}) OR parent.unit<>${q}.unit
       OR parent.item_name<>${q}.item_name OR parent.lot_number<>${q}.lot_number
       OR (parent.status='received' AND ${q}.source_type='ncr_disposal')
       OR (${q}.source_type<>'ncr_disposal' AND parent.target_warehouse_id<>${q}.target_warehouse_id)
       OR EXISTS(SELECT 1 FROM quality_nonconformities sibling_n
         CROSS JOIN quality_releases sibling ON ${ncrChildLinkSql('sibling_n','sibling')}
         WHERE sibling_n.source_release_id=owner.source_release_id AND sibling.id<>${q}.id
           AND sibling.status='received' AND (sibling_n.id<>owner.id OR NOT ${distinctPortionSql('owner','sibling')}))
       OR ${q}.quantity+(SELECT COALESCE(SUM(part.quantity),0) FROM quality_releases part
         WHERE part.source_record_id=owner.id AND part.id<>${q}.id AND part.status='received')
         > MIN(parent.quantity, COALESCE((SELECT MIN(failed.rejected_qty) FROM qc_inspections failed
           WHERE failed.source_release_id=parent.id AND failed.result='fail'), parent.quantity))
     ))
   )))`;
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
export async function readQcGracePolicy(d1,now=new Date()){
 const instant=now.getTime(),extensionActive=instant>=Date.parse(QC_OWNER_EXTENSION.startsAt)&&instant<Date.parse(QC_OWNER_EXTENSION.expiresAt);
 const extension={active:true,...QC_OWNER_EXTENSION};
 try{
  const row=await d1.prepare(`SELECT starts_at as startsAt,expires_at as expiresAt FROM qc_receipt_policies WHERE id=?`).bind(QC_GRACE_POLICY_ID).first();
  if(extensionActive)return extension;
  const timestamp=value=>Date.parse(typeof value==='string'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)?value.replace(' ','T')+'Z':value);
  return {active:Boolean(row&&timestamp(row.startsAt)<=instant&&timestamp(row.expiresAt)>instant),startsAt:row?.startsAt||null,expiresAt:row?.expiresAt||null};
 }catch(error){
  if(/no such table:\s*(?:main\.)?qc_receipt_policies\b/i.test(String(error)))return extensionActive?extension:{active:false,startsAt:null,expiresAt:null};
  throw error;
 }
}
/** Compatibility call sites contain only QC checks; adjacent physical stock,
 * reservation, identity, authorization and idempotency guards remain authoritative.
 * No schema activation, QC mutation, implicit pass or grace expiry is involved.
 * @param {D1Database} d1 @param {string} itemName @param {string} lotNumber
 * @returns {Promise<D1PreparedStatement>}
 */
export async function qcStockMovementGuard(d1,_itemName,_lotNumber){return d1.prepare('SELECT 1 AS qc_informational');}
/** @param {D1Database} d1 @param {string} itemName @param {string} lotNumber */
export async function qcPendingTransferGuard(d1,_itemName,_lotNumber){return d1.prepare('SELECT 1 AS qc_informational');}
export function qcMovementErrorResponse(error){
 if(error instanceof Error&&/malformed JSON/i.test(error.message))return Response.json({error:'وضعیت سند یا موجودی هم‌زمان تغییر کرده است؛ تازه‌سازی کنید. عملیات تکراری ثبت نشد.'},{status:409});
 return null;
}
