-- Durable at-most-once SMS claims. Attempts/results are append-only, including
-- interrupted or ambiguous sends; a scheduler replay must never resend them.
CREATE TABLE IF NOT EXISTS purchase_stage_reminder_claims (
 dedupe_key TEXT PRIMARY KEY NOT NULL,
 request_id TEXT NOT NULL REFERENCES purchase_requests(id),
 episode_id TEXT NOT NULL REFERENCES purchase_request_history(id),
 stage TEXT NOT NULL CHECK(stage IN ('buyer','manager','delivery')),
 recipient_user_id TEXT NOT NULL REFERENCES factory_users(id),
 cycle INTEGER NOT NULL CHECK(cycle>=1),
 attempted_at TEXT NOT NULL,
 UNIQUE(request_id,episode_id,stage,recipient_user_id,cycle)
);
CREATE TABLE IF NOT EXISTS purchase_stage_reminder_events (
 id TEXT PRIMARY KEY NOT NULL,
 claim_key TEXT NOT NULL DEFAULT '',
 request_id TEXT NOT NULL REFERENCES purchase_requests(id),
 status TEXT NOT NULL CHECK(status IN ('attempted','accepted','failed','ambiguous','skipped','unknown')),
 reason TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS purchase_stage_reminder_events_date ON purchase_stage_reminder_events(created_at,id);
CREATE TRIGGER IF NOT EXISTS purchase_stage_claims_immutable_update BEFORE UPDATE ON purchase_stage_reminder_claims BEGIN SELECT RAISE(ABORT,'purchase stage claim immutable'); END;
CREATE TRIGGER IF NOT EXISTS purchase_stage_claims_immutable_delete BEFORE DELETE ON purchase_stage_reminder_claims BEGIN SELECT RAISE(ABORT,'purchase stage claim immutable'); END;
CREATE TRIGGER IF NOT EXISTS purchase_stage_events_immutable_update BEFORE UPDATE ON purchase_stage_reminder_events BEGIN SELECT RAISE(ABORT,'purchase stage attempt immutable'); END;
CREATE TRIGGER IF NOT EXISTS purchase_stage_events_immutable_delete BEFORE DELETE ON purchase_stage_reminder_events BEGIN SELECT RAISE(ABORT,'purchase stage attempt immutable'); END;

-- A lookalike table must not silently defeat durable deduplication at publish.
SELECT CASE WHEN
 (SELECT COUNT(*) FROM pragma_table_info('purchase_stage_reminder_claims'))=7
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_stage_reminder_claims') WHERE "notnull"=1)=7
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_stage_reminder_claims') WHERE name='dedupe_key' AND pk=1 AND type='TEXT')
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_stage_reminder_claims') WHERE name='cycle' AND type='INTEGER')
 AND EXISTS(SELECT 1 FROM pragma_index_list('purchase_stage_reminder_claims') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='request_id,episode_id,stage,recipient_user_id,cycle')
 AND (SELECT COUNT(*) FROM pragma_foreign_key_list('purchase_stage_reminder_claims'))=3
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_stage_reminder_events'))=6
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_stage_reminder_events') WHERE "notnull"=1)=6
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_stage_reminder_events') WHERE name='id' AND pk=1 AND type='TEXT')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('purchase_stage_reminder_events') WHERE "table"='purchase_requests' AND "from"='request_id')
 THEN 1 ELSE abs(-9223372036854775808) END AS purchase_stage_schema_guard;
