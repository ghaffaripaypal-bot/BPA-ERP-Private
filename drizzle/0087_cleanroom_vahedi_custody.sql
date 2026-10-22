-- Apply only inside the release transaction after a verified fresh backup.
-- Bounded custody correction and personal transfer receipt approval only.
UPDATE warehouses
SET keeper_user_id='usr-vahedi',
    keeper_name=(SELECT display_name FROM factory_users WHERE id='usr-vahedi' AND is_active=1)
WHERE code='WH-CLEAN' AND is_active=1 AND keeper_user_id='usr-ghavamzadeh'
  AND EXISTS(SELECT 1 FROM factory_users WHERE id='usr-vahedi' AND is_active=1)
  AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id='migration-0087-cleanroom-custody');

INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
SELECT 'migration-0087-cleanroom-custody','warehouse','keeper_reassigned','warehouse',id,
  'اصلاح مسئول انبار کلین‌روم طبق تصمیم مدیر: دریافت، ورود، خروج و ثبت با واحدی',
  json_object('keeperUserId','usr-ghavamzadeh'),
  json_object('keeperUserId',keeper_user_id,'keeperName',keeper_name,'warehouseCode',code),
  'usr-milad-zamani','میلاد زمانی'
FROM warehouses WHERE code='WH-CLEAN' AND keeper_user_id='usr-vahedi' AND changes()>0;

-- Snapshot only the target's existing override. The role itself is unchanged.
INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
SELECT 'migration-0087-cleanroom-transfer-approve','access','cleanroom_transfer_receipt','user','usr-vahedi',
  'تأیید دریافت حواله برای مسئول انبار کلین‌روم طبق تصمیم مدیر',
  COALESCE((SELECT json_object('canView',can_view,'canRecord',can_record,'canEdit',can_edit,'canApprove',can_approve)
    FROM user_permission_overrides WHERE user_id='usr-vahedi' AND view_id='transfer'),'{}'),
  '{}','usr-milad-zamani','میلاد زمانی'
WHERE EXISTS(SELECT 1 FROM warehouses w JOIN factory_users u ON u.id=w.keeper_user_id
  WHERE w.code='WH-CLEAN' AND w.is_active=1 AND u.id='usr-vahedi' AND u.is_active=1)
  AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id='migration-0087-cleanroom-transfer-approve');

-- changes() gates this chain to the just-created migration audit only.
INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT u.id,'transfer',1,COALESCE(o.can_record,r.can_record,0),COALESCE(o.can_edit,r.can_edit,0),1,'usr-milad-zamani'
FROM factory_users u
LEFT JOIN role_permissions r ON r.role_title=u.role_title AND r.view_id='transfer'
LEFT JOIN user_permission_overrides o ON o.user_id=u.id AND o.view_id='transfer'
WHERE u.id='usr-vahedi' AND u.is_active=1 AND changes()>0
ON CONFLICT(user_id,view_id) DO UPDATE SET can_view=1,can_approve=1,updated_by_user_id='usr-milad-zamani',updated_at=CURRENT_TIMESTAMP;

UPDATE audit_events SET after_data=(SELECT json_object('canView',can_view,'canRecord',can_record,'canEdit',can_edit,'canApprove',can_approve)
  FROM user_permission_overrides WHERE user_id='usr-vahedi' AND view_id='transfer')
WHERE id='migration-0087-cleanroom-transfer-approve' AND changes()>0;

INSERT INTO access_subject_versions(subject_type,subject_id,revision)
SELECT 'user','usr-vahedi',1 WHERE changes()>0
ON CONFLICT(subject_type,subject_id) DO UPDATE SET revision=revision+1;
