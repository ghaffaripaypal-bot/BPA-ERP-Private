import {permissionAllows} from './access-policy.mjs';
import {dailyReportReceiveAllScope} from './jk4-access-names.mjs';
import {DAILY_REPORT_COPY_RECIPIENT, DAILY_REPORT_RECIPIENT, dailyReportCopyReceipt} from './daily-work-report.mjs';

export const canReceiveAllDailyReports = user => Boolean(user && permissionAllows(user,dailyReportReceiveAllScope,'view'));

export function dailyReportInboxAccess(user) {
 const manager=user.id===DAILY_REPORT_RECIPIENT;
 const copyRecipient=user.id===DAILY_REPORT_COPY_RECIPIENT;
 const receiveAll=!manager&&canReceiveAllDailyReports(user);
 const where=`status='submitted' AND ${receiveAll?'recipient_user_id=? AND user_id<>?':copyRecipient?dailyReportCopyReceipt:'recipient_user_id=?'}`;
 return { manager, copyRecipient, receiveAll, allowed: manager||copyRecipient||receiveAll,
  where, args: receiveAll?[DAILY_REPORT_RECIPIENT,user.id]:[user.id] };
}

// Evaluated in the submission transaction against the recipient's current grants.
export const receivingDailyReportsSql = `COALESCE(
  (SELECT o.can_view FROM user_permission_overrides o WHERE o.user_id=u.id AND o.view_id='${dailyReportReceiveAllScope}'),
  (SELECT p.can_view FROM role_permissions p WHERE p.role_title=u.role_title AND p.view_id='${dailyReportReceiveAllScope}'),
  0)=1 AND NOT EXISTS(
    SELECT 1 FROM user_permission_overrides o WHERE o.user_id=u.id AND o.view_id='daily-reports' AND o.can_view<>1
  )`;
