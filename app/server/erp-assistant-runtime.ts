import { env } from 'cloudflare:workers';
import { configuredDeepSeekAssistant } from './erp-assistant-deepseek';
import { configuredOpenAIAssistant } from './erp-assistant-openai';
import type { AssistantUsage } from './erp-assistant-response';

const settings = [
  'BPA_ERP_ASSISTANT_ENABLED', 'BPA_ERP_ASSISTANT_PROVIDER',
  'BPA_ERP_ASSISTANT_OPENAI_API_KEY', 'BPA_ERP_ASSISTANT_OPENAI_PROJECT_ID',
  'BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY',
] as const;
const unlimitedUsage: AssistantUsage = { async reserve() {} };

export function erpAssistantRuntime() {
  const binding = env as unknown as Partial<Record<(typeof settings)[number], string>>;
  const configuration = Object.fromEntries(settings.map(key => [key, binding[key] ?? process.env[key]]));
  const selected = configuration.BPA_ERP_ASSISTANT_PROVIDER ?? 'openai';
  const provider = selected === 'deepseek' ? configuredDeepSeekAssistant(configuration)
    : selected === 'openai' ? configuredOpenAIAssistant(configuration) : undefined;
  if (!provider) return {};
  return { provider, usage: unlimitedUsage };
}

export function assistantChatAvailable(): boolean {
  const { provider, usage } = erpAssistantRuntime();
  return Boolean(provider && usage);
}
