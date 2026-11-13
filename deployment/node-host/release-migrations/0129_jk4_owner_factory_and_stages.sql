-- jk4 (0129): role permissions and roles that replace remaining account-id
-- and title-regex gates. Publisher only. NOT registered in
-- release-migrations.mjs. NOT applied on live.
--
-- Provisional names — pending owner approval. Keep in sync with
-- app/lib/jk4-access-names.mjs (the single easy-to-change constants module).
--
--   permission  admin:system-owner          label «صاحب سیستم»
--               grant: isSystemOwner / isQaOwner powers
--               role: «ممیز جامع سامانه»  (current holder: usr-milad-zamani)
--
--   permission  factory-manager             label «مدیریت کارخانه»
--               grant: former isProductionManager powers
--               NEW role: «مدیر کارخانه»  (no users assigned)
--               ALSO granted to the auditor role so milad keeps today's
--               isProductionManager powers (role-based, not a user id).
--               purchase.canApprove = 0 for this role
--
--   NEW role    «انباردار کلین‌روم و تزریق»   (not assigned in this file; later slice)
--   NEW role    «انباردار مواد و محصول»       (not assigned in this file; later slice)
--   NEW role    «انباردار بسته‌بندی»          (not assigned in this file; later slice)
--
-- Code and 0128+0129 must publish together. Without these INSERTs, removing
-- account-id injections would drop milad's صاحب سیستم, flow report, daily
-- log, and daily-reports approval. Injection stages that used to be injected
-- by user id are granted here on the unique current roles (and on
-- «مدیر کارخانه» for former production-manager stages).

-- صاحب سیستم on the auditor role
INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-system-owner-auditor', 'ممیز جامع سامانه', 'admin:system-owner', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='admin:system-owner');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-flow-report-auditor', 'ممیز جامع سامانه', 'reports:flow', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='reports:flow');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-daily-log-auditor', 'ممیز جامع سامانه', 'admin:daily-log', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='admin:daily-log');

-- daily-reports.canApprove follows the role flag; grant to ممیز, zero unused «تاسیسات»
INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-daily-reports-auditor', 'ممیز جامع سامانه', 'daily-reports', 1, 1, 0, 1, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='daily-reports');

UPDATE role_permissions
   SET can_approve=1, updated_by_user_id='system-jk4', updated_at=CURRENT_TIMESTAMP
 WHERE role_title='ممیز جامع سامانه' AND view_id='daily-reports' AND can_approve=0;

UPDATE role_permissions
   SET can_approve=0, updated_by_user_id='system-jk4', updated_at=CURRENT_TIMESTAMP
 WHERE role_title='تاسیسات' AND view_id='daily-reports' AND can_approve=1;


-- factory-manager on the auditor role preserves today's isProductionManager access
INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-factory-manager-auditor', 'ممیز جامع سامانه', 'factory-manager', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='factory-manager');

-- Former manager-only injection stages also on the auditor role so access is unchanged
INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-manual-auditor', 'ممیز جامع سامانه', 'injection-plan:manual', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='injection-plan:manual');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-manage-auditor', 'ممیز جامع سامانه', 'injection-plan:manage-others', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='injection-plan:manage-others');


-- NEW role «مدیر کارخانه»: production-manager permission, no purchase approval, no users
INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-factory-manager', 'مدیر کارخانه', 'factory-manager', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='مدیر کارخانه' AND view_id='factory-manager');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-factory-purchase', 'مدیر کارخانه', 'purchase', 1, 1, 1, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='مدیر کارخانه' AND view_id='purchase');

-- Injection stages (legacy account map retired in auth.ts)
-- manual: current cleanroom keeper role (vahedi) + مدیر کارخانه (former manager power; milad loses this)
INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-manual-cleanroom', 'مسئول انبار کلین‌روم', 'injection-plan:manual', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='مسئول انبار کلین‌روم' AND view_id='injection-plan:manual');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-manual-factory', 'مدیر کارخانه', 'injection-plan:manual', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='مدیر کارخانه' AND view_id='injection-plan:manual');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-manage-factory', 'مدیر کارخانه', 'injection-plan:manage-others', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='مدیر کارخانه' AND view_id='injection-plan:manage-others');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-shortage-planner', 'مسئول برنامه‌ریزی', 'injection-plan:shortage', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='مسئول برنامه‌ریزی' AND view_id='injection-plan:shortage');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-review-supervisor', 'سرپرست تولید', 'injection-plan:review', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='سرپرست تولید' AND view_id='injection-plan:review');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-review-shortage-supervisor', 'سرپرست تولید', 'injection-plan:review-shortage', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='سرپرست تولید' AND view_id='injection-plan:review-shortage');

-- QA owner injection stages stay on ممیز (decision 1), execute also on سرپرست تزریق (decision 7)
INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-review-auditor', 'ممیز جامع سامانه', 'injection-plan:review', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='injection-plan:review');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-execute-auditor', 'ممیز جامع سامانه', 'injection-plan:execute', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='injection-plan:execute');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-inj-execute-injection', 'سرپرست تزریق', 'injection-plan:execute', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='سرپرست تزریق' AND view_id='injection-plan:execute');

INSERT INTO access_subject_versions(subject_type,subject_id,revision)
VALUES
 ('role','ممیز جامع سامانه',1),
 ('role','مدیر کارخانه',1),
 ('role','مسئول انبار کلین‌روم',1),
 ('role','مسئول برنامه‌ریزی',1),
 ('role','سرپرست تولید',1),
 ('role','سرپرست تزریق',1),
 ('role','تاسیسات',1)
ON CONFLICT(subject_type,subject_id) DO UPDATE SET revision=revision+1;
