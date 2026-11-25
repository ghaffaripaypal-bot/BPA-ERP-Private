export async function targetsOpenBomAmendment(db,action,payload){
  const revisions=new Set(['update-revision','update-revision-label','delete-revision']);
  let lookup;
  let id;
  if(revisions.has(action)||action==='add-line'){
    lookup='revision_id=?';
    id=action==='add-line'?payload.bomRevisionId:payload.revisionId;
  }else if(action==='update-line'||action==='delete-line'){
    lookup='revision_id=(SELECT bom_revision_id FROM bom_lines WHERE id=?)';
    id=payload.lineId;
  }else return false;
  if(typeof id!=='string'||!id)return false;
  return Boolean(await db.prepare(`SELECT 1 FROM bom_revision_amendments WHERE published_at IS NULL AND ${lookup}`).bind(id).first());
}

export async function publishBomAmendment(db,actor,{revisionId,expectedVersion}){
  if(typeof revisionId!=='string'||!revisionId||!Number.isSafeInteger(expectedVersion)||expectedVersion<0)throw Error('BOM_AMENDMENT_INVALID');
  const draft=await db.prepare(`SELECT a.source_revision_id AS sourceRevisionId,a.change_reason AS reason,a.content_version AS version,
    a.published_at AS publishedAt,s.product_id AS productId,s.status AS sourceStatus,t.status AS targetStatus
    FROM bom_revision_amendments a JOIN bom_revisions s ON s.id=a.source_revision_id
    JOIN bom_revisions t ON t.id=a.revision_id AND t.product_id=s.product_id
    WHERE a.revision_id=?`).bind(revisionId).first();
  if(!draft||draft.version!==expectedVersion)throw Error('BOM_AMENDMENT_STALE');
  if(draft.publishedAt)return;
  if(!['active','available'].includes(draft.sourceStatus)||draft.targetStatus!=='draft')throw Error('BOM_AMENDMENT_STALE');
  const {productId,sourceRevisionId,sourceStatus,reason}=draft;
  const {prepareBomPlanRemainder}=await import('../../db/bom-plan-remainder.mjs');
  const remainder=await prepareBomPlanRemainder(db,{productId,sourceRevisionId,targetRevisionId:revisionId,reason,actorId:actor.id,actorName:actor.displayName});
  // The edit version includes line additions, deletions, changes and updates of
  // display labels. A stale tab cannot publish different content than it saw.
  await db.batch([
    db.prepare(`SELECT CASE WHEN EXISTS(
      SELECT 1 FROM bom_revision_amendments a JOIN bom_revisions s ON s.id=a.source_revision_id
      JOIN bom_revisions t ON t.id=a.revision_id AND t.product_id=s.product_id JOIN products p ON p.id=s.product_id
      WHERE a.revision_id=? AND s.id=? AND s.product_id=? AND s.status=? AND t.status='draft'
        AND p.is_active=1 AND a.published_at IS NULL AND a.content_version=?
        AND (SELECT COUNT(*) FROM bom_revisions WHERE product_id=p.id AND status='active')=1
        AND EXISTS(SELECT 1 FROM bom_lines WHERE bom_revision_id=t.id)
        AND NOT EXISTS(SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=t.id)
    ) THEN 1 ELSE json('BOM_REVISION_CONFLICT') END`).bind(revisionId,sourceRevisionId,productId,sourceStatus,expectedVersion),
    db.prepare("UPDATE bom_revisions SET status='archived' WHERE id=?").bind(sourceRevisionId),
    db.prepare('UPDATE bom_revisions SET status=? WHERE id=?').bind(sourceStatus,revisionId),
    ...remainder,
    db.prepare('UPDATE bom_revision_amendments SET published_at=CURRENT_TIMESTAMP WHERE revision_id=?').bind(revisionId),
    db.prepare('INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(?)').bind(revisionId),
    db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
      VALUES(?,'catalog','publish-planned-bom-edit','bom_revision',?,'اصلاح BOM و اعمال بر باقیمانده برنامه ثبت شد',?,?,?,?)`)
      .bind('AUD-'+crypto.randomUUID(),revisionId,JSON.stringify({productId,sourceRevisionId,sourceStatus}),
        JSON.stringify({productId,revisionId,expectedVersion,status:sourceStatus,reason}),actor.id,actor.displayName),
  ]);
}
