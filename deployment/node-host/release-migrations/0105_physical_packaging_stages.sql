CREATE TABLE IF NOT EXISTS packaging_carton_stages (
 packaging_batch_id TEXT PRIMARY KEY NOT NULL REFERENCES packaging_batches(id),
 flow_version TEXT NOT NULL, recipe_json TEXT NOT NULL,
 declared_qty INTEGER NOT NULL CHECK(declared_qty>0),
 received_qty INTEGER CHECK(received_qty>=0 AND received_qty<=declared_qty),
 discrepancy_reason TEXT NOT NULL DEFAULT '',
 received_by_user_id TEXT NOT NULL DEFAULT '', received_by_name TEXT NOT NULL DEFAULT '',
 received_at TEXT NOT NULL DEFAULT '', completed_at TEXT NOT NULL DEFAULT '',
 completed_by_user_id TEXT NOT NULL DEFAULT '', completed_by_name TEXT NOT NULL DEFAULT '',
 completion_date TEXT NOT NULL DEFAULT '', carton_consumed_qty INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS packaging_carton_consumptions (
 id TEXT PRIMARY KEY NOT NULL, packaging_batch_id TEXT NOT NULL REFERENCES packaging_carton_stages(packaging_batch_id),
 bom_line_id TEXT NOT NULL,inventory_item_id TEXT NOT NULL,warehouse_id TEXT NOT NULL,
 item_name TEXT NOT NULL,lot_number TEXT NOT NULL,unit TEXT NOT NULL,quantity REAL NOT NULL CHECK(quantity>0),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Preserve the former effective authenticity visibility before opening the parent.
INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT u.id,'packaging:authenticity',CASE WHEN COALESCE(o.can_view,r.can_view,0)=1 AND COALESCE(a.can_view,o.can_view,r.can_view,0)=1 THEN 1 ELSE 0 END,0,0,0,'usr-milad-zamani'
FROM factory_users u LEFT JOIN user_permission_overrides o ON o.user_id=u.id AND o.view_id='packaging'
LEFT JOIN user_permission_overrides a ON a.user_id=u.id AND a.view_id='packaging:authenticity'
LEFT JOIN role_permissions r ON r.role_title=u.role_title AND r.view_id='packaging'
WHERE u.id='usr-ghavamzadeh' AND u.is_active=1
 AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id='migration-0105-packaging-ghavamzadeh')
ON CONFLICT(user_id,view_id) DO UPDATE SET can_view=excluded.can_view,updated_by_user_id='usr-milad-zamani',updated_at=CURRENT_TIMESTAMP;

INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
SELECT 'migration-0105-packaging-ghavamzadeh','access','physical_packaging_custody','user',u.id,
 'مجوز دریافت شمارش‌شده و تکمیل کارتن قوام‌زاده طبق تصمیم مدیر',
 COALESCE((SELECT json_object('canView',can_view,'canRecord',can_record,'canEdit',can_edit,'canApprove',can_approve) FROM user_permission_overrides WHERE user_id=u.id AND view_id='packaging'),'{}'),
 '{}','usr-milad-zamani','میلاد زمانی' FROM factory_users u
WHERE u.id='usr-ghavamzadeh' AND u.is_active=1
 AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id='migration-0105-packaging-ghavamzadeh');
INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT u.id,'packaging',1,1,COALESCE(o.can_edit,r.can_edit,0),COALESCE(o.can_approve,r.can_approve,0),'usr-milad-zamani'
FROM factory_users u LEFT JOIN user_permission_overrides o ON o.user_id=u.id AND o.view_id='packaging'
LEFT JOIN role_permissions r ON r.role_title=u.role_title AND r.view_id='packaging'
WHERE u.id='usr-ghavamzadeh' AND u.is_active=1 AND changes()>0
ON CONFLICT(user_id,view_id) DO UPDATE SET can_view=1,can_record=1,updated_by_user_id='usr-milad-zamani',updated_at=CURRENT_TIMESTAMP;
UPDATE audit_events SET after_data=(SELECT json_object('canView',can_view,'canRecord',can_record,'canEdit',can_edit,'canApprove',can_approve) FROM user_permission_overrides WHERE user_id='usr-ghavamzadeh' AND view_id='packaging')
WHERE id='migration-0105-packaging-ghavamzadeh' AND changes()>0;
INSERT INTO access_subject_versions(subject_type,subject_id,revision)
SELECT 'user','usr-ghavamzadeh',1 WHERE changes()>0
ON CONFLICT(subject_type,subject_id) DO UPDATE SET revision=revision+1;

INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
SELECT 'migration-0105-batches-ghavamzadeh','access','physical_packaging_custody','user',u.id,
 'مجوز دریافت شمارش‌شده و تکمیل کارتن قوام‌زاده طبق تصمیم مدیر',
 COALESCE((SELECT json_object('canView',can_view,'canRecord',can_record,'canEdit',can_edit,'canApprove',can_approve) FROM user_permission_overrides WHERE user_id=u.id AND view_id='packaging:batches'),'{}'),
 '{}','usr-milad-zamani','میلاد زمانی' FROM factory_users u
WHERE u.id='usr-ghavamzadeh' AND u.is_active=1
 AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id='migration-0105-batches-ghavamzadeh');
INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT u.id,'packaging:batches',1,1,COALESCE(o.can_edit,r.can_edit,0),COALESCE(o.can_approve,r.can_approve,0),'usr-milad-zamani'
FROM factory_users u LEFT JOIN user_permission_overrides o ON o.user_id=u.id AND o.view_id='packaging:batches'
LEFT JOIN role_permissions r ON r.role_title=u.role_title AND r.view_id='packaging:batches'
WHERE u.id='usr-ghavamzadeh' AND u.is_active=1 AND changes()>0
ON CONFLICT(user_id,view_id) DO UPDATE SET can_view=1,can_record=1,updated_by_user_id='usr-milad-zamani',updated_at=CURRENT_TIMESTAMP;
UPDATE audit_events SET after_data=(SELECT json_object('canView',can_view,'canRecord',can_record,'canEdit',can_edit,'canApprove',can_approve) FROM user_permission_overrides WHERE user_id='usr-ghavamzadeh' AND view_id='packaging:batches')
WHERE id='migration-0105-batches-ghavamzadeh' AND changes()>0;
INSERT INTO access_subject_versions(subject_type,subject_id,revision)
SELECT 'user','usr-ghavamzadeh',1 WHERE changes()>0
ON CONFLICT(subject_type,subject_id) DO UPDATE SET revision=revision+1;

-- Owner-approved physical custody only: do not move, recount or rewrite stock.
INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
SELECT 'migration-0105-danesh-pack-custody','warehouse','keeper_reassigned','warehouse',w.id,
 'مسئولیت انبار بسته‌بندی دانش طبق تصمیم مدیر؛ موجودی و سوابق بدون تغییر',
 json_object('warehouseCode',w.code,'keeperUserId',w.keeper_user_id,'keeperName',w.keeper_name),
 '{}','usr-milad-zamani','میلاد زمانی' FROM warehouses w
WHERE w.id='WHS-WH-PACK' AND w.code='WH-PACK' AND w.is_active=1 AND w.keeper_user_id='usr-ghavamzadeh'
 AND EXISTS(SELECT 1 FROM factory_users WHERE id='usr-danesh' AND is_active=1)
 AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id='migration-0105-danesh-pack-custody');
UPDATE warehouses SET keeper_user_id='usr-danesh',keeper_name=(SELECT display_name FROM factory_users WHERE id='usr-danesh' AND is_active=1)
WHERE id='WHS-WH-PACK' AND code='WH-PACK' AND is_active=1 AND keeper_user_id='usr-ghavamzadeh' AND changes()>0;
UPDATE audit_events SET after_data=(SELECT json_object('warehouseCode',code,'keeperUserId',keeper_user_id,'keeperName',keeper_name) FROM warehouses WHERE id='WHS-WH-PACK')
WHERE id='migration-0105-danesh-pack-custody' AND changes()>0;
