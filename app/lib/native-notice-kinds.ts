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
