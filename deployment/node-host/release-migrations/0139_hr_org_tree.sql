CREATE TABLE IF NOT EXISTS hr_register_grants (
 personnel_id TEXT NOT NULL REFERENCES personnel(id),
 registrar_user_id TEXT NOT NULL REFERENCES factory_users(id),
 can_register_leave INTEGER NOT NULL DEFAULT 0,
 can_register_overtime INTEGER NOT NULL DEFAULT 0,
 updated_by_user_id TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (personnel_id, registrar_user_id)
);
CREATE INDEX IF NOT EXISTS idx_hr_register_grants_registrar ON hr_register_grants(registrar_user_id, personnel_id);

CREATE TABLE IF NOT EXISTS personnel_work_approvals (
 work_id TEXT PRIMARY KEY REFERENCES personnel_work_records(id),
 status TEXT NOT NULL DEFAULT 'pending_supervisor',
 supervisor_user_id TEXT NOT NULL DEFAULT '',
 supervisor_approved_at TEXT NOT NULL DEFAULT '',
 final_user_id TEXT NOT NULL DEFAULT '',
 final_reviewed_at TEXT NOT NULL DEFAULT '',
 rejection_reason TEXT NOT NULL DEFAULT ''
);

INSERT OR IGNORE INTO hr_register_grants(personnel_id,registrar_user_id,can_register_leave,can_register_overtime,updated_by_user_id)
SELECT p.id,u.id,0,1,'system-org-backfill'
FROM factory_users u
JOIN personnel p ON p.is_active=1 AND u.is_active=1
WHERE (u.id='usr-abdoli' AND p.id IN ('PER-HR-007','PER-HR-011','PER-HR-015'))
 OR (u.id='usr-karimi' AND p.id IN ('PER-HR-008','PER-SRC-045','PER-HR-011','PER-HR-015'));

INSERT INTO personnel_leave_supervisors(personnel_id,supervisor_user_id,updated_by_user_id)
SELECT p.id,'usr-abdoli','system-org-backfill'
FROM personnel p
WHERE p.is_active=1
 AND replace(replace(p.full_name,'‌',''),' ','') LIKE '%پهلوانزاده%'
 AND EXISTS(SELECT 1 FROM factory_users u WHERE u.id='usr-abdoli' AND u.is_active=1)
 AND (SELECT COUNT(*) FROM personnel x WHERE x.is_active=1 AND replace(replace(x.full_name,'‌',''),' ','') LIKE '%پهلوانزاده%')=1
 AND NOT EXISTS(SELECT 1 FROM personnel_leave_supervisors s WHERE s.personnel_id=p.id);

INSERT INTO hr_register_grants(personnel_id,registrar_user_id,can_register_leave,can_register_overtime,updated_by_user_id)
SELECT p.id,u.id,1,1,'system-org-backfill'
FROM personnel p
JOIN factory_users u ON u.is_active=1 AND u.id IN ('usr-abdoli','usr-karimi')
WHERE p.is_active=1
 AND replace(replace(p.full_name,'‌',''),' ','') LIKE '%پهلوانزاده%'
 AND (SELECT COUNT(*) FROM personnel x WHERE x.is_active=1 AND replace(replace(x.full_name,'‌',''),' ','') LIKE '%پهلوانزاده%')=1
ON CONFLICT(personnel_id,registrar_user_id) DO UPDATE SET
 can_register_leave=MAX(hr_register_grants.can_register_leave,excluded.can_register_leave),
 can_register_overtime=MAX(hr_register_grants.can_register_overtime,excluded.can_register_overtime),
 updated_by_user_id=excluded.updated_by_user_id,
 updated_at=CURRENT_TIMESTAMP
 WHERE hr_register_grants.updated_by_user_id='system-org-backfill';
