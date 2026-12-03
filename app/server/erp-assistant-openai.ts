import type { AssistantSelection } from '../lib/erp-assistant-settings';
import { AssistantIssue } from './erp-assistant-response';
import { createResponsesProvider, type ResponsesTransport } from './erp-assistant-responses';

type OpenAIConfig = { projectId?: string; apiKey: string };

function configuredKey(key: unknown): key is string {
  return typeof key === 'string' && /^sk-proj-[a-zA-Z0-9_-]{16,480}$/.test(key);
}

function configuredProject(project: unknown): project is string {
  return typeof project === 'string' && /^proj_[a-zA-Z0-9_-]{3,128}$/.test(project);
}

export function createOpenAIResponsesProvider({ projectId, apiKey }: OpenAIConfig, transport: ResponsesTransport = {}, selection?: AssistantSelection) {
  if (!configuredKey(apiKey) || (projectId !== undefined && !configuredProject(projectId))) throw new AssistantIssue('PROVIDER_CONFIG_INVALID');
  return createResponsesProvider({ identity: 'openai', projectId, apiKey }, transport, selection);
}

export function configuredOpenAIAssistant(environment: Record<string, string | undefined> = process.env, selection?: AssistantSelection) {
  if (environment.BPA_ERP_ASSISTANT_ENABLED !== '1') return undefined;
  const projectId = environment.BPA_ERP_ASSISTANT_OPENAI_PROJECT_ID;
  const apiKey = environment.BPA_ERP_ASSISTANT_OPENAI_API_KEY;
  return configuredKey(apiKey) && (projectId === undefined || configuredProject(projectId))
    ? createOpenAIResponsesProvider({ projectId, apiKey }, {}, selection) : undefined;
}
