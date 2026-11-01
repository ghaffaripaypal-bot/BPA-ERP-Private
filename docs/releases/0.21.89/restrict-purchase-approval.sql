-- Authorized by Milad: purchase approval belongs only to the fixed Zamani account.
INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
SELECT 'AUDIT-PURCHASE-POLICY-02189','purchase','restrict-approval','role_permissions','purchase','محدودسازی تأیید خرید به زمانی بنا به درخواست میلاد',
 json_group_array(json_object('roleTitle',role_title,'canApprove',can_approve)),
 '{"ownerId":"usr-milad-zamani","buyerId":"usr-saghian","receiverId":"usr-ghavamzadeh","enforcement":"fixed-account UI and API"}',
 'system-codex','Codex به درخواست میلاد زمانی'
FROM role_permissions WHERE view_id='purchase';
UPDATE role_permissions SET can_approve=0 WHERE view_id='purchase' AND can_approve<>0
 AND role_title<>(SELECT role_title FROM factory_users WHERE id='usr-milad-zamani' AND is_active=1);
