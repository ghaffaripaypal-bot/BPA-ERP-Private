import type { AssistantSelection } from '../lib/erp-assistant-settings';
import { AssistantIssue } from './erp-assistant-response';
import { createResponsesProvider, type ResponsesTransport } from './erp-assistant-responses';

function configuredKey(key: unknown): key is string {
  return typeof key === 'string' && /^sk-[a-zA-Z0-9]{16,128}$/.test(key);
}

export function createDeepSeekResponsesProvider(apiKey: string, transport: ResponsesTransport = {}, selection?: AssistantSelection) {
  if (!configuredKey(apiKey)) throw new AssistantIssue('PROVIDER_CONFIG_INVALID');
  return createResponsesProvider({ identity: 'deepseek', apiKey }, transport, selection);
}

export function configuredDeepSeekAssistant(environment: Record<string, string | undefined> = process.env, selection?: AssistantSelection) {
  const apiKey = environment.BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY;
  return environment.BPA_ERP_ASSISTANT_ENABLED === '1' && configuredKey(apiKey)
    && apiKey !== environment.BPA_ERP_ASSISTANT_OPENAI_API_KEY ? createDeepSeekResponsesProvider(apiKey, {}, selection) : undefined;
}
