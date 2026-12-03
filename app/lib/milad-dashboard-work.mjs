import { hrReviewerSql, ownerAccountId } from './factory-hr-approval.mjs';
import { isUserSupervisorOfSql } from './hr-position-tree.mjs';
import { injectionExecutorUserId, injectionWorkflowScopes } from './injection-workflow-policy.mjs';
import { purchaseApprovalAudienceAllows, purchaseApprovalPendingStatuses } from './purchase-approval-audience.mjs';
import { personalTaskSummary, personalUnreadMentions, taskContext } from './task-store.mjs';
import { isFactoryManager, isSystemOwner } from './system-access.mjs';
import { loadWorkbench } from './workbench-data.mjs';
import { workbenchDisplayDate, workbenchTarget } from './workbench-navigation.mjs';

const empty = { count: null, items: [] };
const href = (view, parameters) => '/?' + new URLSearchParams({ view, ...parameters });

async function purchaseDecisions(db, user, can) {
  if (!await purchaseApprovalAudienceAllows(user, can)) return null;
  const { results } = await db.prepare(
    `SELECT id, request_no AS requestNo, subject, COUNT(*) OVER() AS total
    FROM purchase_requests WHERE status IN (?,?)
    ORDER BY created_at, id LIMIT 6`
  ).bind(...purchaseApprovalPendingStatuses).all();
  return {
    count: Number(results[0]?.total || 0),
    items: results.map(row => ({
      id: row.id, label: row.subject || row.requestNo, detail: 'خرید · ' + row.requestNo, href: href('purchase', { request: row.id }),
    })),
  };
}

async function hrDecisions(db, user, can) {
  if (!await can('leave')) return null;
  // Supervisor decisions use the effective reporting line. Without a personnel link,
  // HR also withholds the supervisor's own submissions to prevent self-review.
  const canApproveFinal = await can('leave', 'approve');
  const { results } = await db.prepare(
    `WITH actor AS (
      SELECT u.id, EXISTS(SELECT 1 FROM daily_report_penalty_links l WHERE l.user_id=u.id) AS linked
      FROM factory_users u WHERE u.id=? AND u.is_active=1
    ), requests AS (
      SELECT r.id, r.personnel_id, r.created_by_user_id, r.status, r.personnel_name AS name,
        r.leave_date AS workDate, r.created_at AS createdAt, 'leave' AS kind
      FROM personnel_leaves r WHERE r.status IN ('pending_supervisor','pending_manager')
      UNION ALL
      SELECT r.id, r.personnel_id, r.created_by_user_id, a.status, r.personnel_name AS name,
        r.work_date AS workDate, r.created_at AS createdAt, r.work_type AS kind
      FROM personnel_work_records r JOIN personnel_work_approvals a ON a.work_id=r.id
      WHERE a.status IN ('pending_supervisor','pending_manager') AND r.work_type IN ('overtime','mission')
    )
    SELECT r.id, r.name, r.kind, r.workDate, COUNT(*) OVER() AS total FROM requests r
    JOIN personnel person ON person.id=r.personnel_id AND person.is_active=1 CROSS JOIN actor
    WHERE CASE r.status WHEN 'pending_manager' THEN ? AND actor.id=(${hrReviewerSql('r.personnel_id')})
      ELSE (actor.linked OR r.created_by_user_id<>actor.id) AND ${isUserSupervisorOfSql('actor.id','r.personnel_id')} END
    ORDER BY r.createdAt, r.id LIMIT 6`
  ).bind(user.id, Number(canApproveFinal)).all();
  const labels = { leave: 'مرخصی', overtime: 'اضافه‌کاری', mission: 'مأموریت' };
  return {
    count: Number(results[0]?.total || 0),
    items: results.map(row => ({
      id: row.id, label: labels[row.kind] + ' · ' + row.name, detail: workbenchDisplayDate(row.workDate),
      href: href('leave', { task: row.id, section: row.kind === 'leave' ? 'leaves' : 'work' }),
    })),
  };
}

async function injectionDecisions(db, user, can) {
  if (!await can('injection-plan')) return null;
  const permissions = new Map();
  await Promise.all(['injection-plan', ...Object.values(injectionWorkflowScopes)].flatMap(scope =>
    ['view', 'record', 'approve'].map(async action => permissions.set(scope + ':' + action, await can(scope, action)))
  ));
  const open = await loadWorkbench(db, user, (scope, action = 'view') => permissions.get(scope + ':' + action) === true, {
    part: 'tasks', executorId: await injectionExecutorUserId(db),
  });
  const review = open.groups.find(group => group.id === 'injection-approve');
  return review ? {
    count: review.total,
    items: review.tasks.map(row => ({
      id: row.id, label: row.label, detail: 'تأیید برنامهٔ تزریق · ' + row.detail, href: workbenchTarget(row),
    })),
  } : null;
}

export async function loadMiladDashboardWork(db, user, can) {
  if (user.id !== ownerAccountId) throw Error('PERSONAL_DASHBOARD_DENIED');
  const [canViewTasks, canViewChat, purchase, hr, injection] = await Promise.all([
    can('dashboard:tasks'), can('chat'), purchaseDecisions(db, user, can), hrDecisions(db, user, can), injectionDecisions(db, user, can),
  ]);
  const context = canViewTasks ? await taskContext(db, user, { oversight: isSystemOwner(user) || isFactoryManager(user) }) : null;
  const [taskSummary, unread] = await Promise.all([
    context ? personalTaskSummary(db, context) : null,
    context || canViewChat ? personalUnreadMentions(db, user, context, canViewChat) : null,
  ]);
  const sources = [purchase, hr, injection].filter(Boolean);
  return {
    tasks: taskSummary ? {
      count: taskSummary.total, overdue: taskSummary.overdue,
      items: taskSummary.rows.map(row => ({
        id: row.id, label: row.title, detail: row.dueDate ? 'مهلت ' + workbenchDisplayDate(row.dueDate) : '',
        href: href('tasks', { taskId: row.id }),
      })),
    } : { ...empty, overdue: null },
    mentions: unread ? {
      count: unread.total,
      items: unread.rows.map(row => ({
        id: row.id, label: row.actorName + ' شما را منشن کرد', detail: row.excerpt,
        href: row.source === 'chat'
          ? href('chat', { conversationId: row.conversationId, messageId: row.messageId })
          : href('tasks', { taskId: row.taskId, reportId: row.reportId }),
      })),
    } : empty,
    decisions: sources.length ? {
      count: sources.reduce((sum, source) => sum + source.count, 0),
      items: sources.flatMap(source => source.items).slice(0, 8),
    } : empty,
    projects: taskSummary ? { count: taskSummary.projects } : null,
  };
}
