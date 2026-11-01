-- Owner 2026-10-27: QC outcomes are informational. Preserve every physical guard.
-- Refuse an unknown/custom trigger instead of silently dropping its conditions.
SELECT CASE WHEN (SELECT sql COLLATE BINARY FROM sqlite_schema WHERE type='trigger' AND name='component_processing_event_guard') IN ('CREATE TRIGGER component_processing_event_guard BEFORE INSERT ON component_processing_events BEGIN
 SELECT CASE WHEN NEW.expected_version!=(SELECT COUNT(*) FROM component_processing_events WHERE release_id=NEW.release_id AND stage=NEW.stage)
 OR NEW.stage_capacity<(SELECT COALESCE(SUM(good+scrap),0) FROM component_processing_events WHERE release_id=NEW.release_id AND stage=NEW.stage)+NEW.good+NEW.scrap
 OR NOT EXISTS(SELECT 1 FROM component_processing_batches b JOIN quality_releases q ON q.id=b.release_id
 WHERE b.release_id=NEW.release_id AND q.status NOT IN (''received'',''qc_rejected'',''cancelled'') AND q.quantity=b.source_quantity AND q.item_name=b.item_name AND q.unit=b.unit AND q.lot_number=b.lot_number)
 THEN RAISE(ABORT,''PROCESSING_CONFLICT'') END;
END','CREATE TRIGGER component_processing_event_guard BEFORE INSERT ON component_processing_events BEGIN
 SELECT CASE WHEN NEW.expected_version!=(SELECT COUNT(*) FROM component_processing_events WHERE release_id=NEW.release_id AND stage=NEW.stage)
 OR NEW.stage_capacity<(SELECT COALESCE(SUM(good+scrap),0) FROM component_processing_events WHERE release_id=NEW.release_id AND stage=NEW.stage)+NEW.good+NEW.scrap
 OR NOT EXISTS(SELECT 1 FROM component_processing_batches b JOIN quality_releases q ON q.id=b.release_id
 WHERE b.release_id=NEW.release_id AND q.status IN (''pending_qc'',''qc_approved'',''qc_rejected'',''rejected'',''quarantine'',''quarantined'',''hold'') AND q.quantity=b.source_quantity AND q.item_name=b.item_name AND q.unit=b.unit AND q.lot_number=b.lot_number)
 THEN RAISE(ABORT,''PROCESSING_CONFLICT'') END;
END') THEN 1 ELSE json('QC_INFORMATIONAL_TRIGGER_DEFINITION_MISMATCH') END;
DROP TRIGGER IF EXISTS component_processing_event_guard;
CREATE TRIGGER IF NOT EXISTS component_processing_event_guard BEFORE INSERT ON component_processing_events BEGIN
 SELECT CASE WHEN NEW.expected_version!=(SELECT COUNT(*) FROM component_processing_events WHERE release_id=NEW.release_id AND stage=NEW.stage)
 OR NEW.stage_capacity<(SELECT COALESCE(SUM(good+scrap),0) FROM component_processing_events WHERE release_id=NEW.release_id AND stage=NEW.stage)+NEW.good+NEW.scrap
 OR NOT EXISTS(SELECT 1 FROM component_processing_batches b JOIN quality_releases q ON q.id=b.release_id
 WHERE b.release_id=NEW.release_id AND q.status IN ('pending_qc','qc_approved','qc_rejected','rejected','quarantine','quarantined','hold') AND q.quantity=b.source_quantity AND q.item_name=b.item_name AND q.unit=b.unit AND q.lot_number=b.lot_number)
 THEN RAISE(ABORT,'PROCESSING_CONFLICT') END;
END;
