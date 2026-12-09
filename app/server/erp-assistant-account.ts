import { ownerAccountId } from '../lib/factory-hr-approval.mjs';

// The live assistant is only Milad's account. Synthetic fixtures may register
// extra ids while BPA_PRODUCTION_ENABLED is not set; production ignores that.
const accounts = new Set<string>([ownerAccountId]);

export function assistantAccountOpen(userId: string) {
  return accounts.has(userId);
}

export function registerSyntheticAssistantAccount(userId: string) {
  if (process.env.BPA_PRODUCTION_ENABLED === '1') return;
  if (typeof userId === 'string' && userId && userId !== ownerAccountId) accounts.add(userId);
}
