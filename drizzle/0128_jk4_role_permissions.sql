-- jk4: grant role permissions that replace hardcoded account gates for
-- monthly parent plans and purchase workflow stages. Publisher only.
-- Effective access of the current unique-role holders is preserved.
-- Do not apply on live except as part of an approved production publish
-- together with the matching code change.

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-plan-monthly-auditor', 'ممیز جامع سامانه', 'plan:monthly', 1, 1, 1, 1, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='plan:monthly');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-plan-monthly-planner', 'مسئول برنامه‌ریزی', 'plan:monthly', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='مسئول برنامه‌ریزی' AND view_id='plan:monthly');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-purchase-decision-auditor', 'ممیز جامع سامانه', 'purchase:decision', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='purchase:decision');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-purchase-buy-clerk', 'کارمند اداری', 'purchase:buy', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='کارمند اداری' AND view_id='purchase:buy');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-purchase-receive-warehouse', 'سرپرست انبارها', 'purchase:receive', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='سرپرست انبارها' AND view_id='purchase:receive');

-- Preserve today's effective purchase.canEdit=0 for the two accounts whose
-- role rows currently say canEdit=1 and whose code path zeroed it by user id.
UPDATE role_permissions
   SET can_edit=0, updated_by_user_id='system-jk4', updated_at=CURRENT_TIMESTAMP
 WHERE view_id='purchase'
   AND role_title IN ('کارمند اداری','سرپرست انبارها')
   AND can_edit=1;

-- Unused role «تاسیسات» has purchase.canApprove=1 and no current user.
-- Zero it so removing the account-id approve gate cannot later broaden.
UPDATE role_permissions
   SET can_approve=0, updated_by_user_id='system-jk4', updated_at=CURRENT_TIMESTAMP
 WHERE view_id='purchase'
   AND role_title='تاسیسات'
   AND can_approve=1;

INSERT INTO access_subject_versions(subject_type,subject_id,revision)
VALUES
 ('role','ممیز جامع سامانه',1),
 ('role','مسئول برنامه‌ریزی',1),
 ('role','کارمند اداری',1),
 ('role','سرپرست انبارها',1),
 ('role','تاسیسات',1)
ON CONFLICT(subject_type,subject_id) DO UPDATE SET revision=revision+1;
