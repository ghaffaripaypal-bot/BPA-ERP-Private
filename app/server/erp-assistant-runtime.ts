import { env } from 'cloudflare:workers';
import { apiStorage } from '../api/v1/_phase1-policy';
import { configuredOpenAIAssistant } from './erp-assistant-openai';
import { assistantCaps, createAssistantUsage } from './erp-assistant-usage';

const settings = [
  'BPA_ERP_ASSISTANT_ENABLED', 'BPA_ERP_ASSISTANT_OPENAI_API_KEY', 'BPA_ERP_ASSISTANT_OPENAI_PROJECT_ID',
  'BPA_ERP_ASSISTANT_ACCOUNT_LIMIT', 'BPA_ERP_ASSISTANT_SHARED_LIMIT',
] as const;

export function erpAssistantRuntime() {
  const binding = env as unknown as Partial<Record<(typeof settings)[number], string>>;
  const configuration = Object.fromEntries(settings.map(key => [key, binding[key] ?? process.env[key]]));
  const provider = configuredOpenAIAssistant(configuration);
  if (!provider) return {};
  const caps = assistantCaps(configuration);
  if (!caps) return { provider };
  try {
    return { provider, usage: createAssistantUsage(apiStorage(), caps) };
  } catch {
    return { provider };
  }
}

export function assistantChatAvailable(): boolean {
  const { provider, usage } = erpAssistantRuntime();
  return Boolean(provider && usage);
}
