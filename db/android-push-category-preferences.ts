import { ownerAccountId } from '../app/lib/factory-hr-approval.mjs';
import { notificationTimestamp } from '../app/lib/notification-time.mjs';
import { nativeNoticeKindIds, type NativeNoticeKind } from '../app/lib/native-notice-kinds';

export async function nativeCategoryChoices(db: D1Database, userId: string) {
  const rows = await db.prepare(`SELECT category,enabled,enabled_since AS enabledSince
    FROM android_push_category_preferences WHERE user_id=?`)
    .bind(userId).all<{category:NativeNoticeKind;enabled:number;enabledSince:string}>();
  const byKind = new Map(rows.results.map(row => [row.category, row]));
  let rollout = null;
  if (userId === ownerAccountId && byKind.size < nativeNoticeKindIds.length &&
      await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='host_schema_updates'").first()) {
    const installed = await db.prepare("SELECT applied_at AS stamp FROM host_schema_updates WHERE id='0155-android-push-category-preferences'").first<{stamp:string}>();
    rollout = notificationTimestamp(installed?.stamp);
  }
  return Object.fromEntries(nativeNoticeKindIds.map(kind => {
    const saved = byKind.get(kind);
    const started = saved ? (saved.enabled ? notificationTimestamp(saved.enabledSince) : null) : rollout;
    return [kind, started];
  })) as Record<NativeNoticeKind, number | null>;
}

export async function saveNativeCategoryChoices(db: D1Database, userId: string, choices: unknown) {
  if (!choices || typeof choices !== 'object' || Array.isArray(choices)) return false;
  const entries = choices as Partial<Record<NativeNoticeKind, unknown>>;
  if (Object.keys(entries).length !== nativeNoticeKindIds.length || nativeNoticeKindIds.some(kind => typeof entries[kind] !== 'boolean')) return false;

  const previous = await nativeCategoryChoices(db, userId);
  await db.batch(nativeNoticeKindIds.map(kind => {
    const enabled = entries[kind] === true;
    const unchangedSince = previous[kind];
    const value = enabled && unchangedSince !== null ? new Date(unchangedSince).toISOString() : null;
    return db.prepare(`INSERT INTO android_push_category_preferences(user_id,category,enabled,enabled_since)
      VALUES(?,?,?,COALESCE(?,CURRENT_TIMESTAMP))
      ON CONFLICT(user_id,category) DO UPDATE SET enabled_since=CASE
        WHEN excluded.enabled=1 AND android_push_category_preferences.enabled=1 THEN android_push_category_preferences.enabled_since
        ELSE excluded.enabled_since END,enabled=excluded.enabled`).bind(userId, kind, Number(enabled), value);
  }));
  return true;
}

export async function nativeCategoryPreferences(db: D1Database, userId: string) {
  const choices = await nativeCategoryChoices(db, userId);
  return Object.fromEntries(nativeNoticeKindIds.map(kind => [kind, choices[kind] !== null]));
}
