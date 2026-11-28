import { requireSessionUser } from '../../db/auth';
import { apiKeyMutationGuard } from '../lib/api-key-http';
import {
  assistantMessages, assistantQuestionLimit, assistantResponseType,
  type AssistantCode, type AssistantFrame, type AssistantMode, type AssistantRequestMode, type AssistantSource, type AssistantStoredTurn,
} from '../lib/erp-assistant-protocol';
import { assistantMayReadReport, assistantNeedsExactReport, assistantReportClarification } from './erp-assistant-intent';
import { assistantUuid, conversationKey } from './erp-assistant-private-http';
import { runErpAssistantReadTool } from './erp-read-tools';
import { approvalTool, purchaseTool, taskTool, warehouseTool } from './erp-workspace-read-tools';

import { assistantReadableSavedTaskIds, monthlyAssistantTool as monthly, resolveAssistantAccess, weeklyAssistantTool as weekly } from './erp-assistant-access';
const noArguments = { type: 'object', properties: {}, additionalProperties: false };
const toolDefinitions = [
  {
    name: weekly,
    description: 'گزارش علت توقف پیشنهاد تزریق با تاریخ هفته و در صورت لزوم ماه برنامه.',
    parameters: {
      type: 'object',
      properties: { weekDate: { type: 'string' }, month: { type: 'string' } },
      required: ['weekDate'],
      additionalProperties: false,
    },
  },
  {
    name: monthly,
    description: 'خلاصهٔ کسری برنامهٔ تولید با یکی از کد دقیق برنامه یا ماه شمسی.',
    parameters: {
      type: 'object',
      properties: { planCode: { type: 'string' }, month: { type: 'string' } },
      oneOf: [{ required: ['planCode'] }, { required: ['month'] }],
      additionalProperties: false,
    },
  },
  {
    name: warehouseTool,
    description: 'موجودی ثبت‌شدهٔ کالای مشخص در انبار مجاز با کد کالا و کد انبار.',
    parameters: {
      type: 'object',
      properties: { warehouseCode: { type: 'string' }, itemCode: { type: 'string' } },
      required: ['warehouseCode', 'itemCode'],
      additionalProperties: false,
    },
  },
  { name: purchaseTool, description: 'خلاصهٔ درخواست‌های باز خرید در دسترس شما.', parameters: noArguments },
  { name: taskTool, description: 'وظایف باز و عقب‌افتاده‌ای که به خود شما واگذار شده‌اند.', parameters: noArguments },
  { name: approvalTool, description: 'درخواست‌های خرید منتظر تصمیم فعلی شما در گردش تأیید.', parameters: noArguments },
] as const;

type ToolDefinition = (typeof toolDefinitions)[number];
type ToolName = ToolDefinition['name'];
type ToolOutput = Extract<Awaited<ReturnType<typeof runErpAssistantReadTool>>, { ok: true }>;
type ProviderToolResult = Pick<ToolOutput, 'tool' | 'data'>;
type ProviderEvent =
  | { type: 'tool'; name: ToolName; args: unknown }
  | { type: 'delta'; text: string };

export type AssistantProviderImage = { bytes: Uint8Array; contentType: 'image/jpeg' | 'image/png' | 'image/webp' };
export type AssistantContextTurn = { question: string; answer?: string };

export type ErpAssistantProvider = {
  respond(input: {
    question: string;
    tools: readonly ToolDefinition[];
    signal: AbortSignal;
    beforeModelRequest: () => Promise<void>;
    context?: readonly AssistantContextTurn[];
    image?: AssistantProviderImage;
    allowGeneral?: boolean;
  }):
    AsyncGenerator<ProviderEvent, void, ProviderToolResult | undefined>;
};

const maxBytes = 4096;
const acceptedFields = new Set(['question', 'requestId', 'conversationId', 'mode', 'imageId']);
const maxToolCalls = 2;
const maxOutput = 9000;
const maxFrames = 256;
const timeoutMs = 30000;
const permissionRecheckMs = 1000;

export type AssistantUsage = {
  reserve: (userId: string, signal: AbortSignal) => Promise<void>;
};
type ConversationInput = {
  question: string;
  mode: AssistantRequestMode;
  conversationId?: string;
  requestId?: string;
  imageId?: string;
};

type ClaimInput = ConversationInput & { requestId: string; accessFingerprint?: string | null };
type HistoricContext = { question: string; answer: string; hadImage: boolean; hasSources: boolean; mode?: AssistantMode };
type BeginTurn = { status: 'claimed'; history: HistoricContext[] }
  | { status: 'replay'; turn: AssistantStoredTurn; requiredTaskIds?: string[] }
  | { status: 'in_progress' | 'conflict' | 'image_not_found' | 'failed' | 'access_changed' | 'turn_limit' };

export type AssistantPersistence = {
  begin: (userId: string, turn: ClaimInput) => Promise<BeginTurn>;
  complete: (userId: string, requestId: string, turn: { answer: string; sources: AssistantSource[]; requiredTaskIds?: string[]; mode?: AssistantMode }) => Promise<boolean>;
  fail: (userId: string, requestId: string) => Promise<void>;
  readImage: (userId: string, imageId: string) => Promise<AssistantProviderImage | null>;
};

const headers = {
  'Cache-Control': 'private, no-store',
  'Vary': 'Cookie',
  'X-Content-Type-Options': 'nosniff',
};
const statusByCode: Partial<Record<AssistantCode, number>> = {
  AUTH_REQUIRED: 401,
  ACCESS_DENIED: 403,
  ORIGIN_REQUIRED: 403,
  JSON_REQUIRED: 415,
  REQUEST_TOO_LARGE: 413,
  INVALID_ARGUMENTS: 400,
  INVALID_IMAGE: 400,
  IMAGE_NOT_FOUND: 404,
  TURN_IN_PROGRESS: 409,
  TURN_CONFLICT: 409,
  TURN_FAILED: 409,
  TIMEOUT: 504,
  ASSISTANT_ACCOUNT_LIMIT: 429,
  ASSISTANT_SHARED_LIMIT: 429,
};

export class AssistantIssue extends Error {
  constructor(readonly code: AssistantCode) {
    super(code);
  }
}

function errorFrame(code: AssistantCode): Extract<AssistantFrame, { type: 'error' }> {
  return { type: 'error', error: { code, message: assistantMessages[code] } };
}

function errorCode(error: unknown): AssistantCode {
  if (error instanceof AssistantIssue) return error.code;
  if (error instanceof Error) {
    if (error.message === 'AUTH_REQUIRED') return 'AUTH_REQUIRED';
    if (/^(?:ROLE_)?PERMISSION_DENIED$/.test(error.message)) return 'ACCESS_DENIED';
    if (error.name === 'TimeoutError') return 'TIMEOUT';
  }
  return 'ASSISTANT_UNAVAILABLE';
}

function refusal(code: AssistantCode) {
  const { error } = errorFrame(code);
  return Response.json({ error }, { status: statusByCode[code] ?? 503, headers });
}

async function authorize(user: Awaited<ReturnType<typeof requireSessionUser>>, allowGeneralAccount: boolean) {
  const access = await resolveAssistantAccess(user);
  if (!access && !allowGeneralAccount) throw new AssistantIssue('ACCESS_DENIED');
  return { userId: user.id, fingerprint: access?.fingerprint ?? null, tools: toolDefinitions.filter(tool => access?.enabled[tool.name]) };
}

type Authorization = Awaited<ReturnType<typeof authorize>>;

function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stopped = () => reject(signal.reason);
    if (signal.aborted) stopped();
    else signal.addEventListener('abort', stopped, { once: true });
    operation.then(
      value => { signal.removeEventListener('abort', stopped); resolve(value); },
      error => { signal.removeEventListener('abort', stopped); reject(error); },
    );
  });
}

async function sameAccess(request: Request, expected: Authorization, signal: AbortSignal, requiresScope: boolean) {
  signal.throwIfAborted();
  const user = await abortable(requireSessionUser(request), signal);
  if (user.id !== expected.userId) throw new AssistantIssue('ACCESS_DENIED');
  if (requiresScope && (!expected.fingerprint || (await abortable(resolveAssistantAccess(user), signal))?.fingerprint !== expected.fingerprint)) {
    throw new AssistantIssue('ACCESS_DENIED');
  }
}

async function sameTaskAccess(userId: string, ids: string[], signal: AbortSignal) {
  if (!ids.length) return;
  const readable = await abortable(assistantReadableSavedTaskIds(userId, ids), signal);
  if (readable.size !== ids.length) throw new AssistantIssue('ACCESS_DENIED');
}

async function readQuestion(request: Request, signal: AbortSignal): Promise<ConversationInput> {
  if (!request.body) throw new AssistantIssue('INVALID_ARGUMENTS');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    while (true) {
      const chunk = await abortable(reader.read(), signal);
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) throw new AssistantIssue('REQUEST_TOO_LARGE');
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new AssistantIssue('INVALID_ARGUMENTS');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some(key => !acceptedFields.has(key)) || typeof body.question !== 'string') {
    throw new AssistantIssue('INVALID_ARGUMENTS');
  }

  const { mode = 'erp' } = body;
  const requestId = assistantUuid(body.requestId);
  const conversationId = conversationKey(body.conversationId);
  const imageId = assistantUuid(body.imageId);
  if ((mode !== 'erp' && mode !== 'chat' && mode !== 'auto') || (body.requestId !== undefined && !requestId) || !conversationId) {
    throw new AssistantIssue('INVALID_ARGUMENTS');
  }
  if (body.imageId !== undefined && (!imageId || imageId !== requestId || mode === 'erp')) {
    throw new AssistantIssue('INVALID_IMAGE');
  }
  const question = body.question.trim() || (imageId ? 'تصویر را توضیح بده.' : '');
  if (!question) throw new AssistantIssue('INVALID_ARGUMENTS');
  if (question.length > assistantQuestionLimit) throw new AssistantIssue('REQUEST_TOO_LARGE');
  return { question, mode, requestId: requestId ?? undefined, conversationId, imageId: imageId ?? undefined };
}

type ProviderTurn = Pick<ConversationInput, 'question' | 'mode'> & {
  image?: AssistantProviderImage;
  context?: AssistantContextTurn[];
  requiresScope: boolean;
  mayReadReport: boolean;
};

function priorContext(history: HistoricContext[], mode: AssistantMode): AssistantContextTurn[] {
  return history.filter(turn => !turn.hadImage && (turn.mode ?? 'erp') === mode
    && (mode === 'erp' || !turn.hasSources)).slice(-4)
    .map(({ question, answer }) => ({
      question: question.slice(0, 1200),
      ...(mode === 'chat' && { answer: answer.slice(0, 1600) }),
    }));
}

async function* answerFrames(
  request: Request, turn: ProviderTurn, access: Authorization, provider: ErpAssistantProvider,
  usage: AssistantUsage, signal: AbortSignal, taskIds: Set<string>,
): AsyncGenerator<AssistantFrame> {
  let response: ReturnType<ErpAssistantProvider['respond']> | undefined;
  try {
    const auto = turn.mode === 'auto';
    const tools = turn.mayReadReport ? access.tools : [];
    const allowGeneral = !turn.requiresScope;
    let grounded = false;
    let lastChecked = 0;
    async function recheck(requiresScope = turn.requiresScope || grounded) {
      await sameAccess(request, access, signal, requiresScope);
      await sameTaskAccess(access.userId, [...taskIds], signal);
      lastChecked = performance.now();
    }
    const completed = (): AssistantFrame => auto ? { type: 'done', mode: grounded ? 'erp' : 'chat' } : { type: 'done' };

    await recheck();
    response = provider.respond({
      question: turn.question, tools, signal, context: turn.context,
      image: turn.image, allowGeneral,
      beforeModelRequest: async () => {
        await recheck();
        await abortable(usage.reserve(access.userId, signal), signal);
        await recheck();
      },
    });
    let toolResult: ProviderToolResult | undefined;
    let toolCalls = 0;
    let outputLength = 0;
    for (let events = 0; events < maxFrames; events++) {
      signal.throwIfAborted();
      if (toolResult) await recheck();
      const next = await abortable(response.next(toolResult), signal);
      toolResult = undefined;
      if (next.done || performance.now() - lastChecked >= permissionRecheckMs) await recheck();
      if (next.done) {
        if (!outputLength) {
          if (!auto || !turn.requiresScope || grounded) throw new AssistantIssue('DATA_REQUIRED');
          yield { type: 'delta', text: assistantReportClarification(turn.question) };
        }
        yield completed();
        return;
      }
      const event = next.value;
      if (event.type === 'delta') {
        if (turn.requiresScope && !grounded) {
          if (!auto) throw new AssistantIssue('DATA_REQUIRED');
          yield { type: 'delta', text: assistantReportClarification(turn.question) };
          yield completed();
          return;
        }
        if (typeof event.text !== 'string' || !event.text) continue;
        outputLength += event.text.length;
        if (outputLength > maxOutput) throw new AssistantIssue('ASSISTANT_UNAVAILABLE');
        yield { type: 'delta', text: event.text };
        continue;
      }
      if (event.type !== 'tool' || !toolDefinitions.some(tool => tool.name === event.name)) {
        throw new AssistantIssue('TOOL_NOT_ALLOWED');
      }
      if (!turn.mayReadReport) throw new AssistantIssue('TOOL_NOT_ALLOWED');
      if (!tools.some(tool => tool.name === event.name)) throw new AssistantIssue('ACCESS_DENIED');
      if (++toolCalls > maxToolCalls) throw new AssistantIssue('TOOL_LIMIT');
      await recheck(true);
      const currentRequest = new Request(request.url, { headers: request.headers, signal });
      const result = await abortable(runErpAssistantReadTool(currentRequest, { name: event.name, args: event.args }), signal);
      if (!result.ok) {
        if (auto && !grounded && ['INVALID_ARGUMENTS', 'DATA_REQUIRED'].includes(result.error.code)) {
          yield { type: 'delta', text: assistantReportClarification(turn.question) };
          yield completed();
          return;
        }
        throw new AssistantIssue(result.error.code);
      }
      if (result.tool === taskTool) {
        for (const task of result.data.tasks) taskIds.add(task.taskId);
      }
      grounded = true;
      await recheck();
      toolResult = { tool: result.tool, data: result.data };
      yield { type: 'source', source: result.source };
    }
    throw new AssistantIssue('ASSISTANT_UNAVAILABLE');
  } catch (error) {
    if (!request.signal.aborted) yield errorFrame(errorCode(error));
  } finally {
    if (response) void response.return().catch(() => undefined);
  }
}

function ndjson(frames: AsyncGenerator<AssistantFrame>, disconnected: AbortController, onCancel?: () => Promise<void>) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const item = await frames.next();
      if (disconnected.signal.aborted) return;
      if (item.done) controller.close();
      else controller.enqueue(encoder.encode(JSON.stringify(item.value) + '\n'));
    },
    async cancel() {
      disconnected.abort();
      try {
        await frames.return(undefined);
      } finally {
        await onCancel?.();
      }
    },
  }, { highWaterMark: 0 });
  return new Response(body, {
    headers: { ...headers, 'Content-Type': assistantResponseType + '; charset=utf-8', 'X-Accel-Buffering': 'no' },
  });
}

async function* replay(
  request: Request, turn: AssistantStoredTurn, access: Authorization, signal: AbortSignal, taskIds: string[] = [], auto = false,
): AsyncGenerator<AssistantFrame> {
  if (!turn.answer || turn.status !== 'complete' || turn.redacted) {
    yield errorFrame(turn.redacted ? 'ACCESS_DENIED' : 'TURN_FAILED');
    return;
  }
  try {
    for (const source of turn.sources) {
      await sameAccess(request, access, signal, turn.mode === 'erp');
      await sameTaskAccess(access.userId, taskIds, signal);
      yield { type: 'source', source };
    }
    await sameAccess(request, access, signal, turn.mode === 'erp');
    await sameTaskAccess(access.userId, taskIds, signal);
    yield { type: 'delta', text: turn.answer };
    yield auto ? { type: 'done', mode: turn.mode } : { type: 'done' };
  } catch (error) {
    if (!request.signal.aborted) yield errorFrame(errorCode(error));
  }
}

type Persisted = { owner: string; requestId: string; store: AssistantPersistence; taskIds: Set<string> };

async function markFailed(claim: Persisted) {
  try {
    await claim.store.fail(claim.owner, claim.requestId);
  } catch {
    // The storage's pending-turn expiry will resolve an interrupted write.
  }
}

async function* persistFrames(
  frames: AsyncGenerator<AssistantFrame>, claim: Persisted, signal: AbortSignal,
): AsyncGenerator<AssistantFrame> {
  let answer = '';
  const sources = new Map<string, AssistantSource>();
  let saved = false;
  try {
    for await (const frame of frames) {
      if (frame.type === 'source') sources.set(frame.source.href, frame.source);
      if (frame.type === 'delta') answer += frame.text;
      if (frame.type === 'done') {
        signal.throwIfAborted();
        saved = await claim.store.complete(claim.owner, claim.requestId, {
          answer, sources: [...sources.values()], requiredTaskIds: [...claim.taskIds],
          ...(frame.mode && { mode: frame.mode }),
        });
        if (!saved) throw new AssistantIssue('HISTORY_UNAVAILABLE');
      }
      yield frame;
    }
  } catch {
    if (!signal.aborted) yield errorFrame('HISTORY_UNAVAILABLE');
  } finally {
    if (!saved) await markFailed(claim);
  }
}

function claimError(status: 'in_progress' | 'conflict' | 'image_not_found' | 'failed' | 'access_changed' | 'turn_limit'): AssistantCode {
  switch (status) {
    case 'in_progress': return 'TURN_IN_PROGRESS';
    case 'conflict': return 'TURN_CONFLICT';
    case 'image_not_found': return 'IMAGE_NOT_FOUND';
    case 'failed': return 'TURN_FAILED';
    case 'access_changed': return 'ACCESS_DENIED';
    case 'turn_limit': return 'ASSISTANT_ACCOUNT_LIMIT';
  }
}

export function createErpAssistantRoutes(
  provider?: ErpAssistantProvider, usage?: AssistantUsage, responseTimeout = timeoutMs,
  history?: AssistantPersistence,
) {
  return {
    async GET(request: Request) {
      if (provider && usage) {
        try {
          await requireSessionUser(request);
          return Response.json({ available: true, ...(history && { history: true }) }, { headers });
        } catch { /* unavailable for this session or scope */ }
      }
      return Response.json({ available: false }, { headers });
    },

    async POST(request: Request) {
      if (!provider) return refusal('ASSISTANT_UNAVAILABLE');
      if (!usage) return refusal('ASSISTANT_COUNTER_UNAVAILABLE');
      if (request.headers.get('origin') !== new URL(request.url).origin) return refusal('ORIGIN_REQUIRED');
      const guard = apiKeyMutationGuard(request);
      if (guard) return refusal(guard.status === 415 ? 'JSON_REQUIRED' : 'ORIGIN_REQUIRED');
      if (new URL(request.url).search) return refusal('INVALID_ARGUMENTS');

      const disconnected = new AbortController();
      const signal = AbortSignal.any([request.signal, disconnected.signal, AbortSignal.timeout(responseTimeout)]);
      let claimed: Persisted | undefined;
      const taskIds = new Set<string>();
      try {
        const user = await abortable(requireSessionUser(request), signal);
        const input = await readQuestion(request, signal);
        const access = await abortable(authorize(user, input.mode === 'auto'), signal);
        const requiresScope = input.mode === 'erp' || (input.mode === 'auto' && !input.imageId && assistantNeedsExactReport(input.question));
        const mayReadReport = requiresScope || (input.mode === 'auto' && !input.imageId && assistantMayReadReport(input.question));
        const turn: ProviderTurn = { question: input.question, mode: input.mode, requiresScope, mayReadReport };
        if (history) {
          if (!input.requestId) return refusal('INVALID_ARGUMENTS');
          const claim = await history.begin(access.userId, {
            ...input, requestId: input.requestId,
            ...(input.mode !== 'chat' && { accessFingerprint: access.fingerprint }),
          }).catch(() => {
            throw new AssistantIssue('HISTORY_UNAVAILABLE');
          });
          if (claim.status === 'replay') {
            await sameAccess(request, access, signal, claim.turn.mode === 'erp');
            return ndjson(replay(request, claim.turn, access, signal, claim.requiredTaskIds, input.mode === 'auto'), disconnected);
          }
          if (claim.status !== 'claimed') return refusal(claimError(claim.status));
          claimed = { owner: access.userId, requestId: input.requestId, store: history, taskIds };
          signal.throwIfAborted();
          turn.context = priorContext(claim.history, requiresScope ? 'erp' : 'chat');
          if (input.imageId) {
            const image = await abortable(history.readImage(access.userId, input.imageId), signal);
            if (!image) throw new AssistantIssue('IMAGE_NOT_FOUND');
            turn.image = image;
          }
        } else if (input.imageId) {
          return refusal('HISTORY_UNAVAILABLE');
        }

        const frames = answerFrames(request, turn, access, provider, usage, signal, taskIds);
        const persistence = claimed;
        return persistence
          ? ndjson(persistFrames(frames, persistence, signal), disconnected, () => markFailed(persistence))
          : ndjson(frames, disconnected);
      } catch (error) {
        if (claimed) await markFailed(claimed);
        return refusal(errorCode(error));
      }
    },
  };
}
