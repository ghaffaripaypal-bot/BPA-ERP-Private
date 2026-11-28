import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { erpAssistantFixture } from './erp-assistant-data.mjs';

const tool = {
  name: 'monthly_production_shortages',
  description: 'خلاصهٔ آزمایشی مدل برای کد برنامهٔ تولید',
  parameters: {
    type: 'object',
    properties: { planCode: { type: 'string' } },
    required: ['planCode'],
    additionalProperties: false,
  },
};

export async function verifyOpenAIAssistantContract(config, { fetcher } = {}) {
  const fixture = erpAssistantFixture();
  const observations = [];
  const marker = 'BPA-' + crypto.randomUUID();
  const planCode = 'AP-SYNTHETIC-ERP-CHECK';
  let answer = '';
  try {
    const { createOpenAIResponsesProvider } = fixture.load(new URL('../../app/server/erp-assistant-openai.ts', import.meta.url));
    const provider = createOpenAIResponsesProvider(config, { fetcher, onVerified: observation => observations.push(observation) });
    let remainingCalls = 2;
    const exchange = provider.respond({
      question: 'در آزمون ساختگی، ابزار گزارش برنامهٔ ' + planCode + ' را دقیقاً یک بار بخوان و فقط نام محصول برگردانده‌شده را عیناً بنویس.',
      tools: [tool],
      signal: AbortSignal.timeout(30000),
      beforeModelRequest: async () => {
        if (remainingCalls-- <= 0) throw Error('SYNTHETIC_CALL_LIMIT');
      },
    });
    try {
      const first = await exchange.next();
      if (first.value?.type !== 'tool' || first.value.name !== tool.name || first.value.args?.planCode !== planCode
        || Object.keys(first.value.args).length !== 1) {
        return { ok: false, code: 'PROVIDER_TOOL_UNVERIFIED' };
      }
      let next = await exchange.next({
        tool: tool.name,
        data: {
          totalPlans: 1, incompletePlans: 0, truncated: false,
          plans: [{
            planCode, batchCode: planCode, productName: marker, month: '1405/09',
            targetCount: 1, complete: true, documentedOnly: false, shortageItems: 0, uncertainItems: 0, reasons: [],
          }],
        },
      });
      while (!next.done) {
        if (next.value.type !== 'delta' || answer.length > 9000) return { ok: false, code: 'PROVIDER_TOOL_UNVERIFIED' };
        answer += next.value.text;
        next = await exchange.next(undefined);
      }
    } finally {
      await exchange.return(undefined);
    }
  } catch (error) {
    return { ok: false, code: /^PROVIDER_[A-Z_]+$/.test(error?.code || '') ? error.code : 'ASSISTANT_UNAVAILABLE' };
  } finally {
    fixture.close();
  }
  const final = observations[1];
  if (observations.length !== 2 || !answer.includes(marker)) return { ok: false, code: 'PROVIDER_TOOL_UNVERIFIED' };
  if (!final.streamedBeforeCompletion) return { ok: false, code: 'PROVIDER_STREAM_UNVERIFIED' };
  return { ok: true, model: final.model, tier: final.tier, reasoningEffort: final.effort, streamed: true, toolRoundTrips: 1 };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const config = {
    projectId: process.env.BPA_ERP_ASSISTANT_OPENAI_PROJECT_ID,
    apiKey: process.env.BPA_ERP_ASSISTANT_OPENAI_API_KEY || '',
  };
  const report = await verifyOpenAIAssistantContract(config);
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode = 1;
}
