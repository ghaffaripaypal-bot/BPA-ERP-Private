-- Publisher-only additive schema. No original finance row is rewritten or deleted.
CREATE TABLE IF NOT EXISTS finance_transaction_cancellations (
 transaction_id TEXT PRIMARY KEY NOT NULL,
 reason TEXT NOT NULL CHECK(length(trim(reason))>0),
 cancelled_by_user_id TEXT NOT NULL,
 cancelled_by_name TEXT NOT NULL,
 cancelled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 audit_event_id TEXT NOT NULL UNIQUE
);
-- Idempotency must not silently accept an unrelated or damaged existing table.
SELECT CASE WHEN
 (SELECT COUNT(*) FROM pragma_table_info('finance_transaction_cancellations'))=6
 AND (SELECT COUNT(*) FROM pragma_table_info('finance_transaction_cancellations') WHERE name IN ('transaction_id','reason','cancelled_by_user_id','cancelled_by_name','cancelled_at','audit_event_id') AND type='TEXT' AND "notnull"=1)=6
 AND EXISTS(SELECT 1 FROM pragma_table_info('finance_transaction_cancellations') WHERE name='transaction_id' AND pk=1)
 AND EXISTS(SELECT 1 FROM pragma_index_list('finance_transaction_cancellations') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='audit_event_id')
 THEN 1 ELSE json('FINANCE_CANCELLATION_SCHEMA_MISMATCH') END;
