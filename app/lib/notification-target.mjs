const purchasePrefixes = [
  "purchase-approve-",
  "purchase-buy-",
  "purchase-receive-",
  "purchase-rejected-",
];

export function purchaseRecordIdFromNotificationKey(dedupeKey, userId) {
  const key = String(dedupeKey ?? "");
  if (key.startsWith("purchase-receipt-discrepancy:")) {
    const parts = key.split(":");
    const [, requestId, receiptId, recipient] = parts;
    return parts.length === 4 && requestId && receiptId && userId && recipient === userId ? requestId : "";
  }
  const suffix = `-${String(userId ?? "")}`;
  if (!userId || !key.endsWith(suffix)) return "";
  const prefix = purchasePrefixes.find(candidate => key.startsWith(candidate));
  if (!prefix) return "";
  return key.slice(prefix.length, -suffix.length);
}

const transferPrefixes = ["transfer-requested-", "transfer-dispatched-", "transfer-rejected-", "transfer-quality-"];

export function transferRecordIdFromNotificationKey(dedupeKey, userId) {
  const key = String(dedupeKey ?? "");
  const suffix = `-${String(userId ?? "")}`;
  if (!userId || !key.endsWith(suffix)) return "";
  const prefix = transferPrefixes.find(candidate => key.startsWith(candidate));
  return prefix ? key.slice(prefix.length, -suffix.length) : "";
}

export function cleanroomRequestIdFromNotificationKey(dedupeKey) {
  const key = String(dedupeKey ?? "");
  return key.startsWith("cleanroom-request:") ? key.slice("cleanroom-request:".length) : "";
}

const releasePrefixes = ["quality-review-", "quality-receive-", "quality-rejected-"];

export function qualityReleaseIdFromNotificationKey(dedupeKey, userId) {
  const key = String(dedupeKey ?? "");
  const suffix = `-${String(userId ?? "")}`;
  if (!userId || !key.endsWith(suffix)) return "";
  const prefix = releasePrefixes.find(candidate => key.startsWith(candidate));
  return prefix ? key.slice(prefix.length, -suffix.length) : "";
}

export function assignmentRecordIdFromNotificationKey(dedupeKey,userId) {
  const key=String(dedupeKey||''),suffix=`:${String(userId||'')}`;
  if(!userId||!key.endsWith(suffix))return '';
  if(key.startsWith('production-order:'))return key.slice('production-order:'.length,-suffix.length);
  if(key.startsWith('daily-report:'))return key.slice('daily-report:'.length,-suffix.length);
  if(key.startsWith('ncr-assigned:'))return key.slice('ncr-assigned:'.length,-suffix.length);
  if(key.startsWith('chat-room:'))return key.split(':')[1]||'';
  if(key.startsWith('injection-material:'))return key.split(':')[2]||'';
  if(key.startsWith('injection:'))return key.split(':')[2]||'';
  if(/^task-(assigned|done|escalation):/.test(key))return key.split(':')[1]||'';
  // task-mention:<source>:<conversation for chat | task for reports>:<item>:<user>
  if(key.startsWith('task-mention:'))return key.split(':')[2]||'';
  return '';
}

export function monthlyPlanRecordIdFromNotificationKey(dedupeKey, userId) {
  if (userId !== 'usr-abdoli') return '';
  const match = /^monthly-plan:([^:]+):usr-abdoli$/.exec(String(dedupeKey || ''));
  return match?.[1] || '';
}

export function hrReviewNotificationTarget(dedupeKey, userId) {
  const key = String(dedupeKey ?? '');
  const amendment = /^hr-amendment:(leave|overtime):([^:]+):[^:]+:([^:]+)$/.exec(key);
  if(amendment) return userId && amendment[3] === userId
    ? {id:amendment[2],section:amendment[1] === 'overtime' ? 'work' : 'leaves'} : null;
  const match = /^(leave|work)-(?:review|final):([^:]+):([^:]+)$/.exec(key);
  if (!userId || !match || match[3] !== userId) return null;
  return { id: match[2], section: match[1] === 'work' ? 'work' : 'leaves' };
}
