/** @type {Record<string, string>} */
export const goodsPurchaseStatusNames = {
  pending: 'منتظر تأیید خرید',
  under_review: 'در حال بررسی خرید',
  approved: 'خرید تأیید شده',
  rejected: 'خرید رد شده',
  cancelled: 'خرید لغو شده',
  purchasing: 'در حال خرید',
  awaiting_confirmation: 'منتظر تأیید خرید',
  purchased: 'منتظر دریافت انبار',
  partially_received: 'بخشی به انبار رسید',
  received: 'خرید به انبار رسید',
};

/** @param {{approvalStatus?: string, quantity: number, delivered: number, purchaseStatus?: string | null}} row */
export function goodsRequestStatusLabel(row) {
  if (row.approvalStatus === 'pending') return 'در انتظار تأیید مدیر کارخانه';
  if (row.approvalStatus === 'rejected') return 'رد شده توسط مدیر کارخانه';
  if (row.delivered === row.quantity) return 'تحویل کامل';
  return goodsPurchaseStatusNames[row.purchaseStatus || ''] || 'در انتظار انبار';
}
