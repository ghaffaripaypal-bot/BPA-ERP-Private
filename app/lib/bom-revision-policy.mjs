// Usage includes allocations, even when no actual production has begun. Historical
// revisions are edited only by making a new revision; archival status may change.
export const BOM_OWNER_ID='usr-milad-zamani';
export function revisionUsedSql(id){
 return `EXISTS(SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=${id})`;
}
export async function revisionIsUsed(db,id){return Boolean(await db.prepare(`SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=? LIMIT 1`).bind(id).first());}
export async function assertEditableBomRevision(db,id){
 const revision=await db.prepare(`SELECT r.*,p.is_active AS product_active FROM bom_revisions r JOIN products p ON p.id=r.product_id WHERE r.id=?`).bind(id).first();
 if(!revision)throw Error('BOM_REVISION_MISSING');
 if(await revisionIsUsed(db,id))throw Error('BOM_REVISION_USED');
 const administrativeDraft=revision.status==='draft'&&!revision.product_active&&await db.prepare('SELECT 1 FROM bom_revision_amendments WHERE revision_id=? AND published_at IS NULL').bind(id).first();
 if((!revision.product_active&&!administrativeDraft)||!['active','available','draft'].includes(revision.status))throw Error('BOM_REVISION_INACTIVE');
 const active=await db.prepare("SELECT COUNT(*) AS total FROM bom_revisions WHERE product_id=? AND status='active'").bind(revision.product_id).first();
 if(revision.status!=='draft'&&Number(active?.total)!==1)throw Error('BOM_REVISION_AMBIGUOUS');
 return revision;
}
// Never ignore cancelled/returned records: their history still fixes the BOM.
export function orderUnstartedSql(alias='o'){
 return `${alias}.status='released' AND ${alias}.completed_date='' AND ${alias}.closed_at=''
 AND NOT EXISTS(SELECT 1 FROM workflow_records w WHERE w.work_order_code IN (${alias}.order_code,${alias}.id))
 AND NOT EXISTS(SELECT 1 FROM module_records m WHERE m.work_order IN (${alias}.order_code,${alias}.id))
 AND NOT EXISTS(SELECT 1 FROM cleanroom_material_requests c WHERE c.production_order_id=${alias}.id)
 AND NOT EXISTS(SELECT 1 FROM assembly_consumptions a WHERE a.production_order_id=${alias}.id)
 AND NOT EXISTS(SELECT 1 FROM stock_reservations s WHERE s.source_id IN (${alias}.id,${alias}.order_code) AND (s.source_type<>'production_order' OR s.fulfilled_qty<>0))
 AND NOT EXISTS(SELECT 1 FROM inventory_movements i WHERE i.reference_no IN (${alias}.id,${alias}.order_code))`;
}
