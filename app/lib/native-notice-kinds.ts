export const nativeNoticeKinds = {
  'daily-submission': 'گزارش‌های روزانهٔ تازه',
  'daily-discussion': 'بررسی یا پاسخ گزارش روزانه',
  'direct-message': 'پیام مستقیم',
  'group-mention': 'منشن من در گروه',
  'daily-overdue': 'جمع‌بندی گزارش‌های ثبت‌نشده',
  'purchase-delay': 'تأخیر مراحل خرید',
  'assigned-discrepancy': 'عدم انطباق یا مغایرت ارجاع‌شده',
  'task-followup': 'سررسید یا پیام وظایف من'
} as const;

export type NativeNoticeKind = keyof typeof nativeNoticeKinds;
export const nativeNoticeKindIds = Object.keys(nativeNoticeKinds) as NativeNoticeKind[];

const nativeNoticeViews = ['tasks', 'leave', 'purchase', 'injection-plan', 'daily-reports', 'chat', 'nonconformities'] as const;
type NativeNoticeView = typeof nativeNoticeViews[number];

export function nativeNoticeDestination(value: unknown, origin: string) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value, origin);
    const view = url.searchParams.get('view') as NativeNoticeView | null;
    if (url.origin !== origin || url.pathname !== '/' || !view || !nativeNoticeViews.includes(view)) return null;
    return { view, path: url.pathname + url.search };
  } catch {
    return null;
  }
}
