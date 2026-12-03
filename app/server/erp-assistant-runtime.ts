import { env } from 'cloudflare:workers';
import { getD1 } from '../../db';
import { assistantModels, defaultAssistantSelection, parseAssistantSelection, type AssistantSelection, type AssistantSettings } from '../lib/erp-assistant-settings';
import { configuredDeepSeekAssistant } from './erp-assistant-deepseek';
import { configuredOpenAIAssistant } from './erp-assistant-openai';
import { AssistantPrivateIssue } from './erp-assistant-private-http';
import type { AssistantUsage } from './erp-assistant-response';

const settings = [
  'BPA_ERP_ASSISTANT_ENABLED', 'BPA_ERP_ASSISTANT_PROVIDER',
  'BPA_ERP_ASSISTANT_OPENAI_API_KEY', 'BPA_ERP_ASSISTANT_OPENAI_PROJECT_ID',
  'BPA_ERP_ASSISTANT_DEEPSEEK_API_KEY',
] as const;
export const assistantUsage: AssistantUsage = { async reserve() {} };

function configuration() {
  const binding = env as unknown as Partial<Record<(typeof settings)[number], string>>;
  return Object.fromEntries(settings.map(key => [key, binding[key] ?? process.env[key]]));
}

function hostDefault(config: ReturnType<typeof configuration>) {
  const provider = config.BPA_ERP_ASSISTANT_PROVIDER ?? 'openai';
  return provider === 'deepseek' || provider === 'openai' ? defaultAssistantSelection(provider) : null;
}

function resolveProvider(config: ReturnType<typeof configuration>, choice: AssistantSelection) {
  return choice.provider === 'deepseek' ? configuredDeepSeekAssistant(config,choice) : configuredOpenAIAssistant(config,choice);
}

async function currentSelection(userId: string, config: ReturnType<typeof configuration>) {
  const row = await getD1().prepare('SELECT provider,model,reasoning FROM erp_assistant_preferences WHERE owner_user_id=?')
    .bind(userId).first<AssistantSelection>();
  return row ? parseAssistantSelection(row) : hostDefault(config);
}

export async function selectedAssistantProvider(userId: string) {
  const config = configuration();
  if (config.BPA_ERP_ASSISTANT_ENABLED !== '1' || !hostDefault(config)) return undefined;
  const selection = await currentSelection(userId,config);
  return selection ? resolveProvider(config,selection) : undefined;
}

function settingsFor(config: ReturnType<typeof configuration>, selected: AssistantSelection | null): AssistantSettings {
  const providers = (['openai','deepseek'] as const).map(id => ({
    id, available: Boolean(hostDefault(config) && resolveProvider(config,defaultAssistantSelection(id))), models: assistantModels[id],
  }));
  return { selected, providers };
}

export async function readAssistantSettings(userId: string) {
  const config = configuration();
  return settingsFor(config,await currentSelection(userId,config));
}

export async function saveAssistantSettings(userId: string, input: unknown) {
  const selected = parseAssistantSelection(input);
  if (!selected) throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
  const config = configuration();
  if (!hostDefault(config) || !resolveProvider(config,selected)) throw new AssistantPrivateIssue('ASSISTANT_UNAVAILABLE',503);
  await getD1().prepare(`INSERT INTO erp_assistant_preferences(owner_user_id,provider,model,reasoning) VALUES(?,?,?,?)
    ON CONFLICT(owner_user_id) DO UPDATE SET provider=excluded.provider,model=excluded.model,reasoning=excluded.reasoning`)
    .bind(userId,selected.provider,selected.model,selected.reasoning).run();
  return settingsFor(config,selected);
}
