-- JK4 publisher migration. Use only with the matching role-based code.
-- Manager and warehouse role names follow the owner decision.
-- Existing warehouse relationships are independent of display roles.

-- صاحب سیستم on the auditor role
INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-system-owner-auditor', 'ممیز جامع سامانه', 'admin:system-owner', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='admin:system-owner');

INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-flow-report-auditor', 'ممیز جامع سامانه', 'reports:flow', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='ممیز جامع سامانه' AND view_id='reports:flow');

-- The factory manager can see the flow overview through reports:view.
-- Export and reservation details remain separately authorized.
INSERT INTO role_permissions
 (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
SELECT 'RPERM-jk4-flow-report-factory-manager', 'مدیر کارخانه', 'reports:flow', 1, 0, 0, 0, 'system-jk4', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_title='مدیر کارخانه' AND view_id='reports:flow');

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


-- Preserve the effective injection grants previously supplied by account defaults.
UPDATE role_permissions
   SET can_view=1, can_record=1, can_edit=0, can_approve=0,
       updated_by_user_id='system-jk4', updated_at=CURRENT_TIMESTAMP
 WHERE role_title=(SELECT role_title FROM factory_users WHERE id='usr-vahedi' AND is_active=1)
   AND view_id='injection-plan';

UPDATE role_permissions
   SET can_edit=0, updated_by_user_id='system-jk4', updated_at=CURRENT_TIMESTAMP
 WHERE role_title='سرپرست تزریق' AND view_id='injection-plan' AND can_edit=1;

WITH restored_injection_stages(role_title,view_id) AS (VALUES
 ('ممیز جامع سامانه','injection-plan:shortage'),
 ('مسئول انبار کلین‌روم','injection-plan:manual'),
 ('مسئول انبار کلین‌روم','injection-plan:shortage')
)
INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT 'RPERM-jk4-injection-restore-'||row_number() OVER (ORDER BY role_title,view_id),role_title,view_id,1,0,0,0,'system-jk4'
FROM restored_injection_stages AS grant_row
WHERE NOT EXISTS(SELECT 1 FROM role_permissions AS p WHERE p.role_title=grant_row.role_title AND p.view_id=grant_row.view_id);

-- There is no account assignment to this role. The capability identifies the role
-- for its narrow exceptions, separately from the owner's operational bypass.
WITH factory_manager_read(view_id) AS (VALUES
 ('dashboard'),('ppc'),('module'),('plan'),('plan:monthly'),('work-orders'),
 ('production-dossier'),('progress'),('injection-plan'),('qc-inspections'),
 ('nonconformities'),('bom'),('master-definitions'),('material-needs'),
 ('warehouse'),('inventory-counts'),('cleanroom-requests'),('packaging'),
 ('sterile-dispatch'),('transfer'),('forms'),('reports'),('monthly-closing'),
 ('consumption-variance'),('lot-traceability'),('performance'),('system-alerts')
), factory_manager_access(view_id,can_record,can_approve) AS (
 SELECT view_id,0,0 FROM factory_manager_read
 UNION ALL SELECT 'factory-manager',0,0
 UNION ALL SELECT 'purchase',0,1
 UNION ALL SELECT 'purchase:decision',0,0
 UNION ALL SELECT 'leave',1,1
 UNION ALL SELECT 'leave:manage-all',0,0
 UNION ALL SELECT 'daily-reports',0,0
 UNION ALL SELECT 'daily-reports:receive-all',0,0
)
INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT 'RPERM-jk4-manager-'||view_id,'مدیر کارخانه',view_id,1,can_record,0,can_approve,'system-jk4'
FROM factory_manager_access AS grant_row
WHERE NOT EXISTS(SELECT 1 FROM role_permissions AS p WHERE p.role_title='مدیر کارخانه' AND p.view_id=grant_row.view_id);

-- Move existing grants and access revision to the confirmed titles. A conflicting
-- existing role or a shared source role is a precondition failure, not a merge.
CREATE TEMP TABLE jk4_warehouse_role_changes(user_id TEXT PRIMARY KEY, old_role TEXT NOT NULL UNIQUE, new_role TEXT NOT NULL UNIQUE, custody_scope TEXT NOT NULL);
INSERT INTO jk4_warehouse_role_changes(user_id,old_role,new_role,custody_scope)
SELECT u.id,change.column2,change.column3,change.column4
FROM factory_users AS u
JOIN (VALUES
 ('usr-vahedi','مسئول انبار کلین‌روم','انباردار کلین‌روم','warehouse:custody-cleanroom'),
 ('usr-danesh','مسئول واحد بسته‌بندی','انباردار بسته‌بندی','packaging:physical-custody'),
 ('usr-ghavamzadeh','سرپرست انبارها','انباردار کل','warehouse:custody-materials')
) AS change ON change.column1=u.id
WHERE u.is_active=1;

SELECT CASE WHEN EXISTS(
 SELECT 1 FROM jk4_warehouse_role_changes AS change
 WHERE NOT EXISTS(SELECT 1 FROM factory_users u WHERE u.id=change.user_id AND u.role_title=change.old_role)
    OR NOT EXISTS(SELECT 1 FROM role_permissions p WHERE p.role_title=change.old_role)
    OR EXISTS(SELECT 1 FROM factory_users u WHERE u.role_title=change.old_role AND u.id<>change.user_id)
    OR EXISTS(SELECT 1 FROM role_permissions p WHERE p.role_title=change.new_role)
    OR EXISTS(SELECT 1 FROM access_operation_grants p WHERE p.subject_type='role' AND p.subject_id=change.new_role)
    OR EXISTS(SELECT 1 FROM access_subject_versions p WHERE p.subject_type='role' AND p.subject_id=change.new_role)
    OR EXISTS(SELECT 1 FROM factory_users u WHERE u.role_title=change.new_role)
) THEN json('JK4_WAREHOUSE_ROLE_PRECONDITION_FAILED') ELSE 1 END;

UPDATE role_permissions
 SET role_title=(SELECT new_role FROM jk4_warehouse_role_changes WHERE old_role=role_permissions.role_title)
 WHERE role_title IN (SELECT old_role FROM jk4_warehouse_role_changes);
UPDATE access_operation_grants
 SET subject_id=(SELECT new_role FROM jk4_warehouse_role_changes WHERE old_role=access_operation_grants.subject_id)
 WHERE subject_type='role' AND subject_id IN (SELECT old_role FROM jk4_warehouse_role_changes);
UPDATE access_subject_versions
 SET subject_id=(SELECT new_role FROM jk4_warehouse_role_changes WHERE old_role=access_subject_versions.subject_id),revision=revision+1
 WHERE subject_type='role' AND subject_id IN (SELECT old_role FROM jk4_warehouse_role_changes);

INSERT OR IGNORE INTO access_subject_versions(subject_type,subject_id,revision)
SELECT 'role',new_role,1 FROM jk4_warehouse_role_changes;

INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT 'RPERM-jk4-custody-'||user_id,new_role,custody_scope,1,1,0,0,'system-jk4'
FROM jk4_warehouse_role_changes;

-- Preserve the former general keeper's settings authority; route checks still
-- require the parent operation and the specific warehouse's grants.
INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT 'RPERM-jk4-warehouse-settings',new_role,'warehouse:manage-settings',1,1,1,0,'system-jk4'
FROM jk4_warehouse_role_changes WHERE custody_scope='warehouse:custody-materials';

-- Restore visibility of the five previously visible warehouses outside the nine
-- stored grants. This scope does not authorize inventory or settings writes.
INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT 'RPERM-jk4-warehouse-network-read',new_role,'warehouse:existing-network-read',1,0,0,0,'system-jk4'
FROM jk4_warehouse_role_changes WHERE custody_scope='warehouse:custody-materials';

-- Preserve the verified prior manual in/out/return path for active PACKING.
INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT 'RPERM-jk4-packing-legacy-movement',new_role,'warehouse:packing-legacy-movement',1,1,0,0,'system-jk4'
FROM jk4_warehouse_role_changes WHERE custody_scope='warehouse:custody-materials';

-- Preserve the verified peer-grant path in active PACKING and WH-PACK.
-- Role, exact active warehouses and protected targets are fenced in the route.
INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT 'RPERM-jk4-packing-access-admin',new_role,'warehouse:packing-access-admin',1,0,1,0,'system-jk4'
FROM jk4_warehouse_role_changes WHERE custody_scope='warehouse:custody-materials';

-- Keep the former keeper's report view and central mapping write. The mapping
-- grant only applies to the dedicated, audited identity-mapping action.
UPDATE role_permissions SET can_view=1,updated_by_user_id='system-jk4',updated_at=CURRENT_TIMESTAMP
WHERE view_id='consumption-variance' AND role_title IN (
 SELECT new_role FROM jk4_warehouse_role_changes WHERE custody_scope='warehouse:custody-materials'
);

INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT 'RPERM-jk4-catalog-identity-edit',new_role,'warehouse:catalog-identity-legacy-edit',1,0,1,0,'system-jk4'
FROM jk4_warehouse_role_changes WHERE custody_scope='warehouse:custody-materials';

INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT 'RPERM-jk4-warehouse-historical-operations',new_role,'warehouse:historical-operations',1,1,1,1,'system-jk4'
FROM jk4_warehouse_role_changes WHERE custody_scope='warehouse:custody-materials';

UPDATE factory_users
 SET role_title=(SELECT new_role FROM jk4_warehouse_role_changes WHERE user_id=factory_users.id)
 WHERE id IN (SELECT user_id FROM jk4_warehouse_role_changes);

INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
SELECT 'AUD-jk4-warehouse-role-'||user_id,'access','rename_warehouse_role','user',user_id,'تغییر نام نقش انبار در JK4',
       json_object('roleTitle',old_role),json_object('roleTitle',new_role),'system-jk4','مهاجرت JK4'
FROM jk4_warehouse_role_changes;
DROP TABLE jk4_warehouse_role_changes;
