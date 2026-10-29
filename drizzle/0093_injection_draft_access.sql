-- Explicitly authorized Abdoli draft scope. Publisher-only after verified backup.
-- Remove only the prior read-only override; retain later/custom access decisions.
UPDATE user_permission_overrides SET can_record=1,can_edit=1,updated_by_user_id='usr-milad-zamani',updated_at=CURRENT_TIMESTAMP
WHERE user_id='usr-abdoli' AND view_id='injection-plan' AND can_view=1 AND can_record=0 AND can_edit=0 AND can_approve=0
 AND EXISTS(SELECT 1 FROM factory_users WHERE id='usr-abdoli' AND is_active=1)
 AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id='migration-0093-abdoli-injection-draft');
INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
SELECT 'migration-0093-abdoli-injection-draft','access','injection_shortage_draft','user','usr-abdoli',
 'مجوز پیش‌نویس تزریق از کسری برای عبدلی؛ تأیید یزدان و اجرای عارف‌نیا حفظ شد',
 '{"canView":1,"canRecord":0,"canEdit":0,"canApprove":0}',
 '{"canView":1,"canRecord":1,"canEdit":1,"canApprove":0}',
 'usr-milad-zamani','مدیر' WHERE changes()>0;
INSERT INTO access_subject_versions(subject_type,subject_id,revision)
SELECT 'user','usr-abdoli',1 WHERE changes()>0
ON CONFLICT(subject_type,subject_id) DO UPDATE SET revision=revision+1;
