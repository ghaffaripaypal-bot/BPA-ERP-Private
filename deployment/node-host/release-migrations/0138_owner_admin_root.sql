-- Seed the system owner's `admin` root permission row when it is missing.
-- A database built from migrations alone (fresh install, restore of an empty
-- schema, test fixture) has the protected `admin:system-owner` scope from 0129
-- but no `admin` root row, so the owner could not open access administration.
-- Idempotent: an existing row (including a deliberately narrowed one) is never changed.
INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-owner-admin-root', 'ممیز جامع سامانه', 'admin', 1, 1, 1, 1, 'system-owner-root', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='admin')
  AND NOT EXISTS (SELECT 1 FROM role_permissions WHERE id='RPERM-owner-admin-root');
