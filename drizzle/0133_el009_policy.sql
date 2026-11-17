-- Applied atomically once during the owner-approved code cutover. Existing
-- order projections keep their previously used theoretical interpretation.
CREATE TABLE IF NOT EXISTS el009_policy_cutover (
 id TEXT PRIMARY KEY CHECK(id='owner-500-v1'),
 applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 applied_by TEXT NOT NULL DEFAULT 'system:owner-approved-cutover',
 reason TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS el009_order_policy (
 order_id TEXT PRIMARY KEY,
 policy TEXT NOT NULL CHECK(policy IN ('legacy-v1','owner-500-v1')),
 pinned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 pinned_by TEXT NOT NULL DEFAULT 'system:owner-approved-cutover',
 reason TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS el009_line_policy (
 line_id TEXT PRIMARY KEY,
 policy TEXT NOT NULL CHECK(policy IN ('legacy-v1','owner-500-v1')),
 pinned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO el009_line_policy(line_id,policy)
 SELECT id,'legacy-v1' FROM bom_lines
 WHERE NOT EXISTS(SELECT 1 FROM el009_policy_cutover WHERE id='owner-500-v1')
 ON CONFLICT(line_id) DO NOTHING;
INSERT INTO el009_order_policy(order_id,policy,reason)
 SELECT id,'legacy-v1','مبنای نظری ابلاغ پیش از اعمال سیاست ۵۰۰تایی' FROM production_orders
 WHERE NOT EXISTS(SELECT 1 FROM el009_policy_cutover WHERE id='owner-500-v1')
 ON CONFLICT(order_id) DO NOTHING;
INSERT INTO el009_policy_cutover(id,reason)
 VALUES('owner-500-v1','تصمیم مالک: هر رول EL009 شامل ۵۰۰ لیبل') ON CONFLICT(id) DO NOTHING;
CREATE TRIGGER IF NOT EXISTS el009_policy_pin_new_order AFTER INSERT ON production_orders BEGIN
 INSERT INTO el009_order_policy(order_id,policy,reason) VALUES(NEW.id,'owner-500-v1','دستور جدید پس از اعمال سیاست ۵۰۰تایی');
END;
CREATE TRIGGER IF NOT EXISTS el009_policy_pin_new_line AFTER INSERT ON bom_lines BEGIN
 INSERT INTO el009_line_policy(line_id,policy) VALUES(NEW.id,'owner-500-v1');
END;
CREATE TRIGGER IF NOT EXISTS el009_policy_remove_deleted_line AFTER DELETE ON bom_lines BEGIN
 DELETE FROM el009_line_policy WHERE line_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS el009_line_policy_no_update BEFORE UPDATE ON el009_line_policy BEGIN
 SELECT RAISE(ABORT,'EL009_LINE_POLICY_IMMUTABLE');
END;
CREATE TRIGGER IF NOT EXISTS el009_policy_no_update BEFORE UPDATE ON el009_order_policy BEGIN
 SELECT RAISE(ABORT,'EL009_POLICY_IMMUTABLE');
END;
CREATE TRIGGER IF NOT EXISTS el009_policy_no_delete BEFORE DELETE ON el009_order_policy BEGIN
 SELECT RAISE(ABORT,'EL009_POLICY_IMMUTABLE');
END;
