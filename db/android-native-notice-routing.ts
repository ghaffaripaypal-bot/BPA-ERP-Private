import { unreadMessageSql } from '../app/lib/chat-read-cursor.mjs';
import { DAILY_REPORT_RECIPIENT, tehranDay, parseReportDate } from '../app/lib/daily-work-report.mjs';
import { approvedReportLeaveAvailable, approvedReportLeaveSql, penaltyJalaliDate } from '../app/lib/daily-report-penalties.mjs';
import { purchaseStageAllowsAsync } from '../app/lib/purchase-stage-access.mjs';
import { purchaseStageReminderTarget } from './purchase-stage-reminders.mjs';
import type { AuthUser } from './auth';
import type { NativeNoticeKind } from '../app/lib/native-notice-kinds';

export type ExtendedNativeNotice = { key: string; category: 'action'; kind: NativeNoticeKind; target: string };
type SourceNotice = { targetView?: unknown; targetRecordId?: unknown; createdAt?: unknown };
type Allowed = (scope: string, action?: string) => Promise<boolean>;
type GetTask = (id: string) => Promise<{ task: { status:string }; access: { assignee:boolean } } | null>;

export async function routeExtendedNativeNotice({ db, user, notice, key, can, getTask, includeRead }: {
  db: D1Database; user: AuthUser; notice: SourceNotice; key: string; can: Allowed; getTask: GetTask; includeRead: boolean;
}): Promise<ExtendedNativeNotice | null> {
  const parts = key.split(':');
  const view = String(notice.targetView || '');
  const native = (kind: NativeNoticeKind, params: Record<string,string> = {}): ExtendedNativeNotice => ({
    key, category:'action', kind, target: '/?' + new URLSearchParams({ view, ...params })
  });
  const one = (sql: string, ...args: string[]) => db.prepare(sql).bind(...args).first();
  const userId = user.id;

  if (view === 'daily-reports') {
    // notificationList already fences participation, report scope, and configured copy recipients.
    const id = String(notice.targetRecordId || '');
    if (parts[0] === 'daily-report' && parts.length === 3 && parts[2] === userId && id === parts[1]) {
      return native('daily-submission', { task: id });
    }
    if ((parts[0] === 'daily-report-message' || parts[0] === 'daily-report-review') && parts.length === 3 && id && id === parts[1]) {
      const messageId = parts[0] === 'daily-report-review' ? 'DRM-REVIEW-' + parts[2] : parts[2];
      const message = await one(`SELECT m.id FROM daily_report_messages m
        JOIN daily_work_reports r ON r.id=m.report_id AND r.status='submitted'
        JOIN daily_report_approvals a ON a.report_id=r.id
        WHERE m.id=? AND m.report_id=? AND (
          (r.recipient_user_id=? AND m.sender_user_id=r.user_id) OR (r.user_id=? AND m.sender_user_id=r.recipient_user_id))
        AND (?<>'daily-report-review' OR (r.user_id=? AND r.recipient_user_id=? AND EXISTS(
          SELECT 1 FROM daily_report_review_receipts receipt WHERE receipt.report_id=r.id AND receipt.request_id=?)))
        ${includeRead ? '' : 'AND NOT EXISTS(SELECT 1 FROM daily_report_message_reads x WHERE x.user_id=? AND x.message_id=m.id)'}`,
      messageId, id, userId, userId, parts[0], userId, DAILY_REPORT_RECIPIENT, parts[2], ...(includeRead ? [] : [userId]));
      return message ? native('daily-discussion', { task: id }) : null;
    }
    if (parts[0] === 'daily-report-breaches' && parts.length === 2 && userId === DAILY_REPORT_RECIPIENT &&
        parseReportDate(parts[1]) === parts[1]) {
      const date = parts[1];
      const canCheckLeave = await approvedReportLeaveAvailable(db);
      const eligible = await one(`SELECT b.id FROM daily_report_breaches b
        JOIN factory_users u ON u.id=b.user_id AND u.is_active=1
        JOIN daily_report_workdays w ON w.user_id=b.user_id AND w.report_date=b.report_date AND w.is_required=1
        LEFT JOIN daily_work_reports r ON r.user_id=b.user_id AND r.report_date=b.report_date
        WHERE b.report_date=? AND b.user_id<>? AND (r.id IS NULL OR r.status<>'submitted')
        ${canCheckLeave ? `AND NOT ${approvedReportLeaveSql('(SELECT personnel_id FROM daily_report_penalty_links WHERE user_id=b.user_id)', '?')}` : ''}
        LIMIT 1`, date, userId, ...(canCheckLeave ? [penaltyJalaliDate(date), penaltyJalaliDate(date)] : []));
      return eligible ? native('daily-overdue', { dailyReportTab:'missing', dailyReportDate:date }) : null;
    }
  }
  if (view === 'chat') {
    const mention = parts.length === 5 && parts[0] === 'task-mention' && parts[1] === 'chat';
    const roomNotice = parts.length === 4 && parts[0] === 'chat-room';
    if ((!mention && !roomNotice) || parts.at(-1) !== userId) return null;
    const conversationId = parts[mention ? 2 : 1], messageId = parts[mention ? 3 : 2];
    const conversation = await db.prepare(`SELECT c.type,
      CASE WHEN c.type='task' THEN (SELECT t.id FROM tasks t WHERE t.conversation_id=c.id LIMIT 1) END AS taskId
      FROM conversation_messages m JOIN conversations c ON c.id=m.conversation_id AND c.is_active=1
      JOIN conversation_members cm ON cm.conversation_id=c.id AND cm.user_id=?
      WHERE c.id=? AND m.id=? AND m.deleted_at='' AND m.sender_user_id<>? AND
      ${mention ? `c.type IN ('group','channel','task','project') AND EXISTS(SELECT 1 FROM task_mentions t WHERE t.user_id=cm.user_id
        AND t.source='chat' AND t.conversation_id=c.id AND t.message_id=m.id AND t.actor_user_id=m.sender_user_id)`
        : `(c.type='direct' OR (c.type='task' AND NOT EXISTS(SELECT 1 FROM task_mentions t WHERE t.user_id=cm.user_id
          AND t.source='chat' AND t.conversation_id=c.id AND t.message_id=m.id AND t.actor_user_id=m.sender_user_id)))`}
      ${includeRead ? '' : 'AND '+unreadMessageSql('m')}`).bind(userId, conversationId, messageId, userId)
      .first<{type:string;taskId:string|null}>();
    if (!conversation) return null;
    if (mention) return native('group-mention', { conversationId, messageId });
    if (conversation.type === 'direct') return native('direct-message', { conversationId, messageId });
    return conversation.taskId && await can('dashboard:tasks') && (await getTask(conversation.taskId))?.access.assignee
      ? native('task-followup', { conversationId, messageId }) : null;
  }
  if (view === 'purchase') {
    // The notification list already calls the exact guarded reminder producer's predicate.
    const reminder = purchaseStageReminderTarget(key, userId);
    if (reminder && notice.targetRecordId === reminder.purchaseRequestId) {
      return native('purchase-delay', { request: reminder.purchaseRequestId });
    }
    if (parts[0] === 'purchase-receipt-discrepancy' && parts.length === 4 && parts[3] === userId &&
        notice.targetRecordId === parts[1] && await purchaseStageAllowsAsync(user, 'buy', can)) {
      const receipt = await one(`SELECT p.id FROM purchase_requests p
        JOIN purchase_request_history h ON h.purchase_request_id=p.id
        WHERE p.id=? AND p.buyer_user_id=? AND p.status IN ('approved','purchasing','awaiting_confirmation','purchased','partially_received')
        AND CASE WHEN json_valid(h.after_data) THEN json_extract(h.after_data,'$.receiptDiscrepancyKey') END=?`, parts[1], userId, key);
      return receipt ? native('assigned-discrepancy', { request: parts[1] }) : null;
    }
  }
  if (view === 'nonconformities' && parts[0] === 'ncr-assigned' && parts.length === 3 &&
      parts[2] === userId && notice.targetRecordId === parts[1]) {
    const assigned = await one(`SELECT id FROM quality_nonconformities
      WHERE id=? AND status='rework_assigned' AND assigned_to_user_id=?`, parts[1], userId);
    return assigned ? native('assigned-discrepancy', { task: parts[1] }) : null;
  }
  if (view === 'tasks' && parts.at(-1) === userId && await can('dashboard:tasks')) {
    if (parts[0] === 'task-report-reply' && parts.length === 3) {
      const reply = await db.prepare(`SELECT child.task_id AS taskId FROM task_reports child
        JOIN task_report_replies link ON link.report_id=child.id AND link.task_id=child.task_id
        JOIN task_reports parent ON parent.id=link.parent_report_id AND parent.task_id=child.task_id
        WHERE child.id=? AND parent.author_user_id=? AND child.author_user_id<>?`).bind(parts[1],userId,userId).first<{taskId:string}>();
      if (reply && (await getTask(reply.taskId))?.access.assignee) return native('task-followup', { taskId:reply.taskId, reportId:parts[1] });
    } else if (parts[0] === 'task-mention' && parts[1] === 'task-report' && parts.length === 5 &&
        (await getTask(parts[2]))?.access.assignee) {
      const mention = await one(`SELECT m.id FROM task_mentions m JOIN task_reports r ON r.id=m.report_id AND r.task_id=m.task_id
        WHERE m.source='task-report' AND m.task_id=? AND m.report_id=? AND m.user_id=? AND m.actor_user_id<>?`,
      parts[2], parts[3], userId, userId);
      if (mention) return native('task-followup', { taskId:parts[2], reportId:parts[3] });
    }
  }
  return null;
}

export async function currentTaskReminderNotices(db: D1Database, userId: string, getTask: GetTask) {
  const rows = await db.prepare(`SELECT r.dedupe_key AS key,r.task_id AS taskId,r.created_at AS createdAt
    FROM task_reminders r JOIN tasks t ON t.id=r.task_id
    WHERE r.user_id=? AND r.kind IN ('due','overdue') AND r.status='open' AND t.status<>'done'
    AND t.due_date<>'' AND t.due_date<=? AND r.dedupe_key=r.kind||':'||r.task_id||':'||t.due_date||':'||r.user_id`)
    .bind(userId, tehranDay()).all<{key:string;taskId:string;createdAt:string}>();
  const result: (ExtendedNativeNotice & {createdAt:string})[] = [];
  for (const row of rows.results) {
    if (!(await getTask(row.taskId))?.access.assignee) continue;
    result.push({ key:row.key, category:'action', kind:'task-followup',
      target:'/?'+new URLSearchParams({view:'tasks',taskId:row.taskId}), createdAt:row.createdAt });
  }
  return result;
}
