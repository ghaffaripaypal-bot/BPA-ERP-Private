const purchasePrefixes = [
  "purchase-approve-",
  "purchase-buy-",
  "purchase-receive-",
  "purchase-rejected-",
];

export function purchaseRecordIdFromNotificationKey(dedupeKey, userId) {
  const key = String(dedupeKey ?? "");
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
