import {isAuthenticityBomLine,retiredAuthenticityBomMessage} from './bom-authenticity-policy.mjs';
import {bomReadiness} from './definition-readiness.mjs';
import {safeBomAmount} from './bom-amount.mjs';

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

// Freeze the catalogue/policy inputs used by the archive readiness check in
// the same transaction as publication. Draft revision versions cover line edits.
const archiveInputsSql=`SELECT json_group_array(json_object(
  'id',id,'catalogItemId',catalog_item_id,'itemCode',item_code,'itemName',item_name,'section',section,
  'quantity',quantity,'unit',unit,'notes',notes,'el009LinePolicy',policy,
  'activeCatalogId',active_id,'code',code,'catalogName',catalog_name,'baseUnit',base_unit)) AS snapshot
  FROM (SELECT l.*,p.policy,i.id AS active_id,i.code,i.name AS catalog_name,i.base_unit FROM bom_lines l
    LEFT JOIN inventory_catalog i ON i.id=l.catalog_item_id AND i.is_active=1
    LEFT JOIN el009_line_policy p ON p.line_id=l.id WHERE l.bom_revision_id=? ORDER BY l.id)`;

export async function publishBomAmendment(db,actor,{revisionId,expectedVersion,archiveStatus}){
  if(typeof revisionId!=='string'||!revisionId||!Number.isSafeInteger(expectedVersion)||expectedVersion<0)throw Error('BOM_AMENDMENT_INVALID');
  const draft=await db.prepare(`SELECT a.source_revision_id AS sourceRevisionId,a.change_reason AS reason,a.content_version AS version,
    a.published_at AS publishedAt,s.product_id AS productId,s.status AS sourceStatus,t.status AS targetStatus,
    p.code AS productCode,(SELECT COUNT(*) FROM bom_revisions r WHERE r.product_id=p.id AND r.status='active') AS activeCount
    FROM bom_revision_amendments a JOIN bom_revisions s ON s.id=a.source_revision_id
    JOIN bom_revisions t ON t.id=a.revision_id AND t.product_id=s.product_id JOIN products p ON p.id=s.product_id
    WHERE a.revision_id=?`).bind(revisionId).first();
  if(!draft||draft.version!==expectedVersion)throw Error('BOM_AMENDMENT_STALE');
  if(draft.publishedAt)return;
  if(!['active','available','archived'].includes(draft.sourceStatus)||draft.targetStatus!=='draft')throw Error('BOM_AMENDMENT_STALE');
  const {productId,sourceRevisionId,sourceStatus,reason}=draft;
  const archived=sourceStatus==='archived';
  const publishedStatus=archived?(draft.activeCount?'available':'active'):sourceStatus;
  if(archived&&(archiveStatus!==publishedStatus||draft.activeCount>1))throw Error('BOM_AMENDMENT_STALE');
  const {snapshot}=await db.prepare(archiveInputsSql).bind(revisionId).first();
  const allLines=JSON.parse(snapshot);
  if(allLines.some(row=>isAuthenticityBomLine({...row,catalogCode:row.code})))
    throw Error('BOM_ARCHIVE_NOT_READY:'+retiredAuthenticityBomMessage+' ردیف را از همین پیش‌نویس بردارید.');
  // Archived copies need a full readiness review. A planned edit must also
  // resolve uncertain label quantities before it becomes an operational BOM.
  const lines=archived?allLines:allLines.filter(row=>[row.itemCode,row.code].some(code=>String(code).toUpperCase()==='EL009'));
  const catalog=lines.filter(row=>row.activeCatalogId).map(row=>({id:row.activeCatalogId,code:row.code,baseUnit:row.baseUnit}));
  if(!allLines.length)throw Error('BOM_ARCHIVE_NOT_READY:حداقل یک قلم برای انتشار وارد کنید.');
  const issues=bomReadiness(lines,catalog,{productCode:draft.productCode});
  if(issues.length)throw Error('BOM_ARCHIVE_NOT_READY:'+issues[0].itemName+' — '+issues[0].reasons.join(' '));
  const invalid=lines.find(row=>!(safeBomAmount({...row,productCode:draft.productCode},catalog).amount>0));
  if(invalid)throw Error('BOM_ARCHIVE_NOT_READY:'+invalid.itemName+' — مقدار مصرف باید بزرگ‌تر از صفر باشد.');
  const catalogGuard=db.prepare(`SELECT CASE WHEN (${archiveInputsSql})=? AND EXISTS(SELECT 1 FROM products WHERE id=? AND code=?) THEN 1 ELSE json('BOM_REVISION_CONFLICT') END`).bind(revisionId,snapshot,productId,draft.productCode);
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
        AND (SELECT COUNT(*) FROM bom_revisions WHERE product_id=p.id AND status='active')=?
        AND EXISTS(SELECT 1 FROM bom_lines WHERE bom_revision_id=t.id)
        AND NOT EXISTS(SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=t.id)
    ) THEN 1 ELSE json('BOM_REVISION_CONFLICT') END`).bind(revisionId,sourceRevisionId,productId,sourceStatus,expectedVersion,archived?draft.activeCount:1),
    catalogGuard,
    ...(!archived?[db.prepare("UPDATE bom_revisions SET status='archived' WHERE id=?").bind(sourceRevisionId)]:[]),
    db.prepare('UPDATE bom_revisions SET status=? WHERE id=?').bind(publishedStatus,revisionId),
    ...(archived&&publishedStatus==='active'?[db.prepare("UPDATE products SET bom_status='ready' WHERE id=?").bind(productId)]:[]),
    ...remainder,
    db.prepare('UPDATE bom_revision_amendments SET published_at=CURRENT_TIMESTAMP WHERE revision_id=?').bind(revisionId),
    db.prepare('INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(?)').bind(revisionId),
    db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
      VALUES(?,'catalog','publish-planned-bom-edit','bom_revision',?,'اصلاح BOM و اعمال بر باقیمانده برنامه ثبت شد',?,?,?,?)`)
      .bind('AUD-'+crypto.randomUUID(),revisionId,JSON.stringify({productId,sourceRevisionId,sourceStatus}),
        JSON.stringify({productId,revisionId,expectedVersion,status:publishedStatus,reason}),actor.id,actor.displayName),
  ]);
}
