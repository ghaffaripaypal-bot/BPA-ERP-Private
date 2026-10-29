CREATE TABLE IF NOT EXISTS access_migration_markers(id TEXT PRIMARY KEY NOT NULL);
CREATE TABLE IF NOT EXISTS user_permission_overrides (
 user_id TEXT NOT NULL REFERENCES factory_users(id), view_id TEXT NOT NULL,
 can_view INTEGER NOT NULL CHECK(can_view IN (0,1)), can_record INTEGER NOT NULL CHECK(can_record IN (0,1)),
 can_edit INTEGER NOT NULL CHECK(can_edit IN (0,1)), can_approve INTEGER NOT NULL CHECK(can_approve IN (0,1)),
 updated_by_user_id TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,view_id)
);
CREATE TABLE IF NOT EXISTS access_subject_versions (
 subject_type TEXT NOT NULL CHECK(subject_type IN ('user','role')), subject_id TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(subject_type,subject_id)
);
-- Account-specific restrictions requested by the owner. No operational records change.
INSERT OR IGNORE INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT id,scope,0,0,0,0,'usr-milad-zamani' FROM factory_users CROSS JOIN (
 SELECT 'module' AS scope UNION ALL SELECT 'warehouse:stock' UNION ALL SELECT 'warehouse:in'
 UNION ALL SELECT 'warehouse:out' UNION ALL SELECT 'warehouse:injection' UNION ALL SELECT 'packaging:authenticity'
) WHERE id='usr-danesh' AND NOT EXISTS(SELECT 1 FROM access_migration_markers WHERE id='0072-danesh');
INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
SELECT 'AUD-access-danesh-0072','access','restrict_user_sections','user','usr-danesh',
 'محدودکردن ثبت آمار ماژول، موجودی، ورود، خروج، درخواست مواد تزریق و چاپ اصالت حساب دانش',
 '{}','{"scopes":["module","warehouse:stock","warehouse:in","warehouse:out","warehouse:injection","packaging:authenticity"]}',
 'usr-milad-zamani','میلاد زمانی' WHERE EXISTS(SELECT 1 FROM factory_users WHERE id='usr-danesh')
 ON CONFLICT(id) DO NOTHING;
INSERT OR IGNORE INTO access_migration_markers(id) VALUES('0072-danesh');
