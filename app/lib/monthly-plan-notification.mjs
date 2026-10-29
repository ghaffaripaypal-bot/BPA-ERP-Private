export const monthlyPlanRecipientId = 'usr-abdoli';
export const monthlyPlanRecipientError = 'حساب فعال آقای عبدلی برای دریافت برنامهٔ ماهانه پیدا نشد؛ برنامه ثبت نشد.';

/** Persist the complete parent program and its single private handoff together. */
export async function createMonthlyPlanWithNotification(d1, statements, {planId, batchCode, planMonth}) {
  const active = await d1.prepare('SELECT id FROM factory_users WHERE id=? AND is_active=1')
    .bind(monthlyPlanRecipientId).first();
  if (!active) throw new Error(monthlyPlanRecipientError);
  const guard = d1.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM factory_users WHERE id=? AND is_active=1
  ) THEN 1 ELSE json('MONTHLY_PLAN_RECIPIENT_UNAVAILABLE') END`).bind(monthlyPlanRecipientId);
  const notification = d1.prepare(`INSERT INTO user_notifications
    (id,dedupe_key,user_id,title,detail,target_view) VALUES (?,?,?,?,?,'plan')`)
    .bind(`NOT-${crypto.randomUUID()}`, `monthly-plan:${planId}:${monthlyPlanRecipientId}`,
      monthlyPlanRecipientId, 'برنامهٔ ماهانه جدید برای صدور دستور تولید',
      `برنامهٔ ${batchCode} · ${planMonth} ثبت شد. تعدادها را بر اساس BOM تفکیک و دستورهای تولید را صادر کنید.`);
  try {
    await d1.batch([guard, ...statements, notification]);
  } catch (error) {
    if (error instanceof Error && /MONTHLY_PLAN_RECIPIENT_UNAVAILABLE|malformed JSON/i.test(error.message)) {
      const stillActive = await d1.prepare('SELECT id FROM factory_users WHERE id=? AND is_active=1')
        .bind(monthlyPlanRecipientId).first();
      if (!stillActive) throw new Error(monthlyPlanRecipientError);
    }
    throw error;
  }
}
