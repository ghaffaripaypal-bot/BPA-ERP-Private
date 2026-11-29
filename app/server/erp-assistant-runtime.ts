import { env } from 'cloudflare:workers';
import { configuredOpenAIAssistant } from './erp-assistant-openai';
import type { AssistantUsage } from './erp-assistant-response';

const settings = [
  'BPA_ERP_ASSISTANT_ENABLED', 'BPA_ERP_ASSISTANT_OPENAI_API_KEY', 'BPA_ERP_ASSISTANT_OPENAI_PROJECT_ID',
] as const;
const unlimitedUsage: AssistantUsage = { async reserve() {} };

export function erpAssistantRuntime() {
  const binding = env as unknown as Partial<Record<(typeof settings)[number], string>>;
  const configuration = Object.fromEntries(settings.map(key => [key, binding[key] ?? process.env[key]]));
  const provider = configuredOpenAIAssistant(configuration);
  if (!provider) return {};
  return { provider, usage: unlimitedUsage };
}

export function assistantChatAvailable(): boolean {
  const { provider, usage } = erpAssistantRuntime();
  return Boolean(provider && usage);
}
