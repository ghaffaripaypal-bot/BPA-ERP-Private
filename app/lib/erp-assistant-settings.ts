import type { AssistantProviderIdentity } from './erp-assistant-protocol';

export type AssistantSelection = {
  provider: AssistantProviderIdentity;
  model: string;
  reasoning: string;
};
type ModelChoice = {id: string; reasoning: string[]; defaultReasoning: string};
export type AssistantSettings = {
  selected: AssistantSelection | null;
  providers: {id: AssistantProviderIdentity; available: boolean; models: ModelChoice[]}[];
};

const deepSeekEfforts = ['none', 'low', 'high', 'max'];
const openAIEfforts = ['low', 'medium', 'high'];
export const assistantModels: Record<AssistantProviderIdentity, ModelChoice[]> = {
  deepseek: [
    {id: 'deepseek-flash', reasoning: deepSeekEfforts, defaultReasoning: 'high'},
    {id: 'deepseek-v4-pro', reasoning: deepSeekEfforts, defaultReasoning: 'high'},
  ],
  openai: [
    {id: 'gpt-6.2-sol', reasoning: openAIEfforts, defaultReasoning: 'medium'},
    {id: 'gpt-6.2-astra', reasoning: openAIEfforts, defaultReasoning: 'medium'},
  ],
};

export function defaultAssistantSelection(provider: AssistantProviderIdentity): AssistantSelection {
  const {id, defaultReasoning} = assistantModels[provider][0];
  return {provider, model: id, reasoning: defaultReasoning};
}

export function parseAssistantSelection(input: unknown): AssistantSelection | null {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 3) return null;
  const {provider, model, reasoning} = input as Partial<AssistantSelection>;
  if ((provider !== 'openai' && provider !== 'deepseek') || typeof model !== 'string' || typeof reasoning !== 'string') return null;
  return assistantModels[provider].some(choice => choice.id === model && choice.reasoning.includes(reasoning))
    ? {provider, model, reasoning} : null;
}
