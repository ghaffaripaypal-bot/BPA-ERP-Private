import { ownerAccountId } from './factory-hr-approval.mjs';

/** Account preference shared by the inbox, sound events and Web Push revalidation. */
export function miladNotificationMuted(userId, notice) {
  if (userId !== ownerAccountId) return false;
  const key = String(notice.dedupeKey || notice.requestKey || notice.id || '');
  const title = String(notice.title || '').trim();
  if (notice.targetView === 'transfer') {
    return /^(?:quality-review-|quality-receive-|transfer-quality-)/.test(key)
      || ['بچ منتظر تأیید QC', 'بچ آماده دریافت فیزیکی', 'بچ QC شده آماده دریافت', 'بچ آماده تحویل', 'بچ آمادهٔ تحویل'].includes(title);
  }
  return ['injection-materials', 'warehouse'].includes(notice.targetView)
    && (/^injection-material:(?:requested|approved):/.test(key)
      || ['درخواست مواد تزریق منتظر تأیید', 'مواد تزریق منتظر تحویل'].includes(title));
}
