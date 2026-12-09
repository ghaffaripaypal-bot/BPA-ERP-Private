import { ownerAccountId } from '../lib/factory-hr-approval.mjs';

// The live assistant is only Milad's account. Synthetic fixtures may register
// extra ids while BPA_PRODUCTION_ENABLED is not set; production ignores that.
const accounts = new Set<string>([ownerAccountId]);

function syntheticAccountOpen(userId: string) {
  if (process.env.BPA_PRODUCTION_ENABLED === '1') return false;
  const extra = (globalThis as { __bpaSyntheticAssistantAccounts?: unknown }).__bpaSyntheticAssistantAccounts;
  return extra instanceof Set && extra.has(userId);
}

export function assistantAccountOpen(userId: string) {
  return accounts.has(userId) || syntheticAccountOpen(userId);
}

export function registerSyntheticAssistantAccount(userId: string) {
  if (process.env.BPA_PRODUCTION_ENABLED === '1') return;
  if (typeof userId === 'string' && userId && userId !== ownerAccountId) accounts.add(userId);
}
