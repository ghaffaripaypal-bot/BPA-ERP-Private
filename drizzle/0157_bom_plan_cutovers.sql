-- A revision amendment affects future demand on the same order. Keep a permanent
-- record of its former binding and the actual production counted at the boundary.
CREATE TABLE IF NOT EXISTS bom_plan_cutovers (
  scope TEXT NOT NULL CHECK (scope IN ('order','plan')),
  entity_id TEXT NOT NULL,
  source_revision_id TEXT NOT NULL REFERENCES bom_revisions(id),
  target_revision_id TEXT NOT NULL REFERENCES bom_revisions(id),
  prior_binding_id TEXT NOT NULL,
  target_count INTEGER NOT NULL,
  remaining_count INTEGER NOT NULL CHECK(remaining_count>0 AND remaining_count<=target_count),
  module_watermark INTEGER NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(scope,entity_id,target_revision_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_bom_cutover_target ON bom_plan_cutovers(target_revision_id,scope,entity_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_bom_cutover_history ON bom_plan_cutovers(scope,entity_id,source_revision_id);
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS bom_order_revision_segments AS
 SELECT o.id AS order_id,o.order_code,o.bom_revision_id AS revision_id,
   NOT EXISTS(SELECT 1 FROM bom_plan_cutovers c WHERE c.scope='order' AND c.entity_id=o.id) AS accepts_legacy,
   NOT EXISTS(SELECT 1 FROM bom_plan_cutovers c WHERE c.scope='order' AND c.entity_id=o.id) AS unchanged
 FROM production_orders o
 UNION ALL
 SELECT o.id,o.order_code,c.source_revision_id,
   NOT EXISTS(SELECT 1 FROM bom_plan_cutovers prior WHERE prior.scope='order' AND prior.entity_id=o.id AND prior.target_revision_id=c.source_revision_id),0
 FROM bom_plan_cutovers c JOIN production_orders o ON o.id=c.entity_id WHERE c.scope='order';
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS bom_order_segment_quantities AS
 SELECT s.*,
   COALESCE((SELECT SUM(w.total_count) FROM workflow_records w
     WHERE w.work_order_code IN(s.order_id,s.order_code) AND w.form_type='production' AND COALESCE(w.result,'')<>'cancelled'
       AND (s.unchanged OR w.bom_revision_id=s.revision_id OR (s.accepts_legacy AND COALESCE(w.bom_revision_id,'')=''))),0) AS processed,
   COALESCE((SELECT SUM(w.accepted_count+w.repaired_count) FROM workflow_records w
     WHERE w.work_order_code IN(s.order_id,s.order_code) AND w.form_type='production' AND COALESCE(w.result,'')<>'cancelled'
       AND (s.unchanged OR w.bom_revision_id=s.revision_id OR (s.accepts_legacy AND COALESCE(w.bom_revision_id,'')=''))),0) AS accepted,
   COALESCE((SELECT SUM(b.packed_qty) FROM packaging_batches b JOIN workflow_records w ON w.id=b.source_workflow_record_id
     WHERE w.work_order_code IN(s.order_id,s.order_code) AND COALESCE(w.result,'')<>'cancelled'
       AND (s.unchanged OR w.bom_revision_id=s.revision_id OR (s.accepts_legacy AND COALESCE(w.bom_revision_id,'')=''))),0) AS packed
 FROM bom_order_revision_segments s;
