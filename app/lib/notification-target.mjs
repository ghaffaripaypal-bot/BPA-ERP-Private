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
