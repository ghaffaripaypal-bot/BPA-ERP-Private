import { takeConditionalLease } from '../api/v1/_phase1-policy';
import { AssistantIssue, type AssistantUsage } from './erp-assistant-response';

const hour = 60 * 60 * 1000;
const day = 24 * hour;

type Caps = { account: number; shared: number };

function configuredLimit(value: string | undefined, fallback: number) {
  if (value === undefined) return fallback;
  return /^(?:[1-9]|[1-5][0-9]|60)$/.test(value) ? Number(value) : 0;
}

export function assistantCaps(env: Record<string, string | undefined> = process.env): Caps | undefined {
  const account = configuredLimit(env.BPA_ERP_ASSISTANT_ACCOUNT_LIMIT, 12);
  const shared = configuredLimit(env.BPA_ERP_ASSISTANT_SHARED_LIMIT, 60);
  return account && shared ? { account, shared } : undefined;
}

async function accountKey(userId: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('erp-assistant:' + userId));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function createAssistantUsage(storage: R2Bucket, caps: Caps): AssistantUsage {
  return {
    async reserve(userId, signal) {
      try {
        signal.throwIfAborted();
        const key = await accountKey(userId);
        const account = await takeConditionalLease(storage, 'erp-assistant/rate/account/' + key + '/',
          { limit: caps.account, windowMs: hour });
        if (!account.allowed) throw new AssistantIssue('ASSISTANT_ACCOUNT_LIMIT');
        signal.throwIfAborted();
        const shared = await takeConditionalLease(storage, 'erp-assistant/rate/shared/',
          { limit: caps.shared, windowMs: day });
        if (!shared.allowed) throw new AssistantIssue('ASSISTANT_SHARED_LIMIT');
        signal.throwIfAborted();
      } catch (error) {
        if (error instanceof AssistantIssue || signal.aborted) throw error;
        throw new AssistantIssue('ASSISTANT_COUNTER_UNAVAILABLE');
      }
    },
  };
}
