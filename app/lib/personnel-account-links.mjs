import {factoryManagerAccountId, factoryManagerPersonnelId} from './factory-hr-approval.mjs';

export const managerAssignmentSql = personnelSql => `SELECT COUNT(*)=1 AND MIN(a.personnel_id)=${personnelSql} AS ok
 FROM hr_position_assignments a JOIN hr_positions p ON p.id=a.position_id AND p.is_active=1 AND p.is_final_approver=1
 WHERE a.position_id='POS-FACTORY-MANAGER' AND a.ends_at=''`;

// A profile belongs to its uniquely linked beneficiary. The designated manager
// also has an independently confirmed assignment when neither side has a link.
export const personnelAccountLinksSql = `SELECT candidate.user_id AS accountId,candidate.personnel_id AS id FROM
 (SELECT user_id,MIN(personnel_id) AS personnel_id FROM daily_report_penalty_links GROUP BY user_id HAVING COUNT(*)=1) candidate
 WHERE NOT EXISTS(SELECT 1 FROM daily_report_penalty_links other
   WHERE other.personnel_id=candidate.personnel_id AND other.user_id<>candidate.user_id)
 UNION ALL SELECT u.id AS accountId,p.id FROM personnel p JOIN factory_users u ON u.id='${factoryManagerAccountId}' AND u.is_active=1
 WHERE p.id='${factoryManagerPersonnelId}' AND p.is_active=1 AND (SELECT ok FROM (${managerAssignmentSql(`'${factoryManagerPersonnelId}'`)}))
 AND NOT EXISTS(SELECT 1 FROM daily_report_penalty_links WHERE user_id=u.id OR personnel_id=p.id)`;
