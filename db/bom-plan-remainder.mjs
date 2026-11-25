import {normalizeTextSql} from '../app/lib/production-period.mjs';

// All candidates are selected inside the publishing transaction. A submitted,
// completed or closed order between draft and publish is evaluated in its new state.
const openPlan = "p.status='active' AND NOT EXISTS(SELECT 1 FROM monthly_closings mc WHERE mc.status='closed' AND " +
  normalizeTextSql('mc.plan_month') + '=' + normalizeTextSql('p.plan_month') + ')';
const issued = "(SELECT COALESCE(SUM(po.target_count),0) FROM production_orders po WHERE po.plan_id=p.id AND po.status<>'cancelled')";
const produced = "(SELECT COALESCE(SUM(w.total_count),0) FROM workflow_records w WHERE w.form_type='production' AND w.result<>'cancelled' AND w.work_order_code IN (o.order_code,o.id))";

export async function prepareBomPlanRemainder(db,{sourceRevisionId,targetRevisionId,productId,actorId,actorName,reason}) {
  const source=await db.prepare("SELECT r.status,(SELECT COUNT(*) FROM bom_revisions a WHERE a.product_id=r.product_id AND a.status='active') AS activeCount FROM bom_revisions r WHERE r.product_id=? AND r.id=?").bind(productId,sourceRevisionId).first();
  if(!source||!['active','available','archived'].includes(source.status)||!actorId||!String(reason||'').trim()) throw Error('BOM_AMENDMENT_INVALID');
  const targetNo='(SELECT revision_no FROM bom_revisions WHERE id=?)';
  const columns='scope,entity_id,source_revision_id,target_revision_id,prior_binding_id,target_count,remaining_count,module_watermark,actor_id,actor_name,reason';
  return [
    db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM bom_revisions a JOIN bom_revisions b ON b.product_id=a.product_id WHERE a.id=? AND b.id=? AND a.product_id=? AND a.id<>b.id AND EXISTS(SELECT 1 FROM bom_lines WHERE bom_revision_id=b.id)) THEN 1 ELSE json('BOM_AMENDMENT_CONFLICT') END")
      .bind(sourceRevisionId,targetRevisionId,productId),
    db.prepare(`INSERT INTO bom_plan_cutovers(${columns})
      SELECT 'order',o.id,?,?,o.bom_revision_id,o.target_count,o.target_count-${produced},COALESCE((SELECT MAX(rowid) FROM module_records),0),?,?,?
      FROM production_orders o JOIN production_plans p ON p.id=o.plan_id
      WHERE ${openPlan} AND o.status='released' AND o.closed_at='' AND o.completed_date=''
        AND o.bom_revision_id=? AND o.bom_revision_no=(SELECT revision_no FROM bom_revisions WHERE id=o.bom_revision_id) AND (COALESCE(p.product_id,'')='' OR p.product_id=?)
        AND o.target_count>${produced}`)
      .bind(sourceRevisionId,targetRevisionId,actorId,actorName,reason,sourceRevisionId,productId),
    db.prepare(`INSERT INTO bom_plan_cutovers(${columns})
      SELECT 'plan',p.id,?,?,COALESCE(p.bom_revision_id,''),p.target_count,p.target_count-${issued},0,?,?,?
      FROM production_plans p WHERE ${openPlan} AND p.target_count>${issued}
        AND ((p.bom_revision_id=? AND (p.bom_revision_no=0 OR p.bom_revision_no=(SELECT revision_no FROM bom_revisions WHERE id=p.bom_revision_id)) AND (COALESCE(p.product_id,'')='' OR p.product_id=?))
          OR (p.product_id=? AND COALESCE(p.bom_revision_id,'')='' AND ?=1))
        AND NOT EXISTS(SELECT 1 FROM workflow_records w WHERE w.plan_id=p.id AND w.form_type='production' AND w.result<>'cancelled'
          AND NOT EXISTS(SELECT 1 FROM production_orders o WHERE o.plan_id=p.id AND o.status<>'cancelled' AND w.work_order_code IN(o.id,o.order_code)))`)
      .bind(sourceRevisionId,targetRevisionId,actorId,actorName,reason,sourceRevisionId,productId,productId,Number(source.status==='active' && Number(source.activeCount)===1)),
    ...[['order','production_orders'],['plan','production_plans']].map(([scope,table])=>db.prepare(`UPDATE ${table}
      SET bom_revision_id=?,bom_revision_no=${targetNo}
      WHERE EXISTS(SELECT 1 FROM bom_plan_cutovers c WHERE c.scope=? AND c.entity_id=${table}.id
        AND c.target_revision_id=? AND c.prior_binding_id=COALESCE(${table}.bom_revision_id,''))`).bind(targetRevisionId,targetRevisionId,scope,targetRevisionId))
  ];
}
