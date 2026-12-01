import { hasRolePermission, permissionsForUser, type AuthUser } from './auth';
import { getRuntimeD1 } from './runtime-schema';
import { notificationList } from '../app/api/notifications/route';
import { requireTask, taskContext } from '../app/lib/task-store.mjs';
import { hrReviewerSql, ownerAccountId } from '../app/lib/factory-hr-approval.mjs';
import { isSystemOwner } from '../app/lib/system-access.mjs';
import { isUserSupervisorOfSql } from '../app/lib/hr-position-tree.mjs';
import { routePushNotice } from './push-routing.mjs';
import { collectNativeWork, deliverNativeWork } from './android-push-store.mjs';
import { nativeCategoryChoices } from './android-push-category-preferences';
import { currentTaskReminderNotices, routeExtendedNativeNotice, type ExtendedNativeNotice } from './android-native-notice-routing';
import { notificationTimestamp } from '../app/lib/notification-time.mjs';
import type { NativeNoticeKind } from '../app/lib/native-notice-kinds';

type Notice = { key: string; category: 'action' | 'approval'; target: string } | ExtendedNativeNotice;
type NativePayload = { eventId: string; category: string; bindingId: string; kind?: NativeNoticeKind };

export function canUseNativeSelfTest(user: AuthUser) {
  return user.id === ownerAccountId && isSystemOwner(user);
}

export async function listNativePushCandidates(userId: string, { includeRead = false, selfTest = false } = {}): Promise<Notice[]> {
  const db = getRuntimeD1();
  const row = await db.prepare(`SELECT id,username,display_name AS displayName,role_title AS roleTitle,0 AS mustChangePin
    FROM factory_users WHERE id=? AND is_active=1`).bind(userId).first<AuthUser>();
  if (!row) return [];
  const user = { ...row, accessResolved: true, permissions: await permissionsForUser(row) };
  if (selfTest && !canUseNativeSelfTest(user)) return [];
  const readAllowed = includeRead || selfTest;
  const can = (scope: string, action = 'view') => hasRolePermission(user, scope, action as 'view' | 'record' | 'approve');
  const result = new Map<string, Notice>();
  const choices = readAllowed ? null : await nativeCategoryChoices(db, userId);
  const canSendCategory = (notice: ExtendedNativeNotice, createdAt: unknown) => {
    if (!choices) return true;
    const since = choices[notice.kind];
    const timestamp = notificationTimestamp(createdAt);
    return since !== null && timestamp !== null && timestamp >= since;
  };
  let context: ReturnType<typeof taskContext> | undefined;
  const taskCache = new Map<string, ReturnType<typeof requireTask>>();
  const getTask = async (id: string) => {
    context ??= taskContext(db, user);
    if (!taskCache.has(id)) taskCache.set(id, requireTask(db, await context, id));
    try { return await taskCache.get(id)!; }
    catch (error) { if ([403,404].includes(Number((error as {status?:number}).status))) return null; throw error; }
  };

  for (const notice of await notificationList(db, user)) {
    const key = String(notice.dedupeKey || notice.requestKey || '');
    if (!key || (!readAllowed && notice.isRead)) continue;
    const view = notice.targetView;
    const extension = await routeExtendedNativeNotice({ db, user, notice, key, can, getTask, includeRead: readAllowed });
    if (extension) {
      if (canSendCategory(extension, notice.createdAt)) result.set(key, extension);
      continue;
    }
    if (view === 'tasks') {
      const parts = key.split(':');
      if (parts[0] !== 'task-assigned' || parts.at(-1) !== userId || !parts[1] ||
          ![3, 4].includes(parts.length) || parts.length === 4 && !/^r\d+$/.test(parts[2]) ||
          !await can('dashboard:tasks')) continue;
      const assignment = await getTask(parts[1]);
      if (assignment?.access.assignee && !['done', 'cancelled', 'archived'].includes(assignment.task.status)) {
        result.set(key, { key, category: 'action', target: '/?' + new URLSearchParams({ view, taskId: parts[1] }) });
      }
    } else if (view === 'leave') {
      const parts = key.split(':');
      if (parts.length !== 3 || parts[2] !== userId || !/^(leave|work)-(review|final)$/.test(parts[0]) || !await can(view)) continue;
      const work = parts[0].startsWith('work-');
      const final = parts[0].endsWith('-final');
      if (final && !await can(view, 'approve')) continue;
      const status = final ? 'pending_manager' : 'pending_supervisor';
      const stage = work ? '(SELECT status FROM personnel_work_approvals a WHERE a.work_id=r.id)' : 'r.status';
      const reviewer = final ? 'actor.id=(' + hrReviewerSql('r.personnel_id') + ')' : isUserSupervisorOfSql('actor.id', 'r.personnel_id');
      const matching = await db.prepare(`SELECT r.id FROM ${work ? 'personnel_work_records' : 'personnel_leaves'} r
        JOIN factory_users actor ON actor.id=? AND actor.is_active=1
        WHERE r.id=? AND ${stage}=? AND ${reviewer}
        ${final ? '' : "AND (r.created_by_user_id<>actor.id OR EXISTS(SELECT 1 FROM daily_report_penalty_links l WHERE l.user_id=actor.id))"}`)
        .bind(userId, parts[1], status).first();
      if (matching) result.set(key, { key, category: 'approval',
        target: '/?' + new URLSearchParams({ view, task: parts[1], section: work ? 'work' : 'leaves' }) });
    } else if (view === 'purchase' || view === 'injection-plan') {
      const candidate = await routePushNotice(db, user, notice, can);
      if (candidate?.category === 'approval') result.set(key, { ...candidate, category: 'approval' });
    }
  }
  if ((!choices || choices['task-followup'] !== null) && await can('dashboard:tasks')) {
    for (const reminder of await currentTaskReminderNotices(db, userId, getTask)) {
      if (canSendCategory(reminder, reminder.createdAt)) result.set(reminder.key, reminder);
    }
  }
  const notices = [...result.values()];
  return selfTest ? notices.sort((left, right) => Number(right.category === 'approval') - Number(left.category === 'approval')) : notices;
}

export async function runNativePushCycle(db: D1Database, send: (token: string, data: NativePayload, ttl: number) => Promise<void>) {
  const enrolled = await db.prepare(`SELECT DISTINCT d.user_id AS userId FROM android_push_devices d
    JOIN app_sessions s ON s.id=d.session_id AND s.user_id=d.user_id AND s.revoked_at=''
    JOIN factory_users u ON u.id=d.user_id AND u.is_active=1`).all<{userId:string}>();
  const now = Date.now();
  for (const user of enrolled.results) {
    await collectNativeWork(db, user.userId, await listNativePushCandidates(user.userId), now);
  }
  await deliverNativeWork(db, { send, candidates: listNativePushCandidates, now });
}
