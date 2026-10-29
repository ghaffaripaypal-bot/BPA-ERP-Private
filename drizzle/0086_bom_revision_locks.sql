-- Preserve all actual BOM rows; this migration installs guards only.
CREATE TABLE IF NOT EXISTS bom_revision_locks (bom_revision_id TEXT PRIMARY KEY NOT NULL,first_used_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS bom_revision_usage AS
SELECT bom_revision_id FROM production_plans WHERE bom_revision_id<>''
UNION SELECT bom_revision_id FROM production_orders WHERE bom_revision_id<>''
UNION SELECT bom_revision_id FROM workflow_records WHERE bom_revision_id<>''
UNION SELECT bom_revision_id FROM cleanroom_material_requests WHERE bom_revision_id<>''
UNION SELECT bom_revision_id FROM packaging_batches WHERE bom_revision_id<>''
UNION SELECT l.bom_revision_id FROM packaging_consumptions c JOIN bom_lines l ON l.id=c.bom_line_id
UNION SELECT bom_revision_id FROM bom_revision_locks;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_lines_used_insert BEFORE INSERT ON bom_lines WHEN EXISTS(SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=NEW.bom_revision_id) BEGIN SELECT RAISE(ABORT,'BOM_REVISION_USED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_lines_used_update BEFORE UPDATE ON bom_lines WHEN EXISTS(SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=OLD.bom_revision_id) OR EXISTS(SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=NEW.bom_revision_id) BEGIN SELECT RAISE(ABORT,'BOM_REVISION_USED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_lines_used_delete BEFORE DELETE ON bom_lines WHEN EXISTS(SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=OLD.bom_revision_id) BEGIN SELECT RAISE(ABORT,'BOM_REVISION_USED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_revisions_used_delete BEFORE DELETE ON bom_revisions WHEN EXISTS(SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=OLD.id) BEGIN SELECT RAISE(ABORT,'BOM_REVISION_USED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_revisions_used_update BEFORE UPDATE OF id,product_id,revision_no,bom_name,source_name,notes ON bom_revisions WHEN EXISTS(SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=OLD.id) BEGIN SELECT RAISE(ABORT,'BOM_REVISION_USED'); END;

--> statement-breakpoint
INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) SELECT bom_revision_id FROM bom_revision_usage;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_production_plans_insert AFTER INSERT ON production_plans WHEN NEW.bom_revision_id<>'' BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(NEW.bom_revision_id); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_production_plans_update AFTER UPDATE OF bom_revision_id ON production_plans WHEN NEW.bom_revision_id<>'' BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(NEW.bom_revision_id); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_production_orders_insert AFTER INSERT ON production_orders WHEN NEW.bom_revision_id<>'' BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(NEW.bom_revision_id); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_production_orders_update AFTER UPDATE OF bom_revision_id ON production_orders WHEN NEW.bom_revision_id<>'' BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(NEW.bom_revision_id); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_workflow_records_insert AFTER INSERT ON workflow_records WHEN NEW.bom_revision_id<>'' BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(NEW.bom_revision_id); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_workflow_records_update AFTER UPDATE OF bom_revision_id ON workflow_records WHEN NEW.bom_revision_id<>'' BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(NEW.bom_revision_id); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_cleanroom_material_requests_insert AFTER INSERT ON cleanroom_material_requests WHEN NEW.bom_revision_id<>'' BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(NEW.bom_revision_id); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_cleanroom_material_requests_update AFTER UPDATE OF bom_revision_id ON cleanroom_material_requests WHEN NEW.bom_revision_id<>'' BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(NEW.bom_revision_id); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_packaging_batches_insert AFTER INSERT ON packaging_batches WHEN NEW.bom_revision_id<>'' BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(NEW.bom_revision_id); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_packaging_batches_update AFTER UPDATE OF bom_revision_id ON packaging_batches WHEN NEW.bom_revision_id<>'' BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) VALUES(NEW.bom_revision_id); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_packaging_consumptions_insert AFTER INSERT ON packaging_consumptions BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) SELECT bom_revision_id FROM bom_lines WHERE id=NEW.bom_line_id; END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_usage_packaging_consumptions_update AFTER UPDATE OF bom_line_id ON packaging_consumptions BEGIN INSERT OR IGNORE INTO bom_revision_locks(bom_revision_id) SELECT bom_revision_id FROM bom_lines WHERE id=NEW.bom_line_id; END;
