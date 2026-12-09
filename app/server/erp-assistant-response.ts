import { dialogueOptions, dialogueReply, parseReportFormats, reportFormatsSchema, type ReportPresentation } from './erp-assistant-dialogue';
import { productionStageQuestion } from './erp-assistant-stage-stock';
import { requireSessionUser } from '../../db/auth';
import { getRuntimeD1 } from '../../db/runtime-schema';
import { apiKeyMutationGuard } from '../lib/api-key-http';
import {
  assistantMessages, assistantQuestionLimit, assistantResponseType,
  type AssistantCode, type AssistantFileFormat, type AssistantFrame, type AssistantMode, type AssistantProviderIdentity, type AssistantRequestMode,
  type AssistantSource, type AssistantStoredTurn,
} from '../lib/erp-assistant-protocol';
import type { AssistantAttachmentMime } from '../lib/erp-assistant-attachment';
import { rememberSubject, type SubjectIndex } from './erp-assistant-subject';
import { reportCoverage, stillDeniedReportTopics } from './erp-assistant-coverage';
import { assistantEvidenceText } from './erp-assistant-evidence';
import { assistantConceptQuestion, assistantNamedWarehouseStock, assistantNeedsExactReport, assistantChooseExportFormat, assistantChoosesBothFormats, assistantSpecifiesNewSelection, assistantNeedsPreviousSubject, assistantReferencesPreviousSubject, assistantReportClarification, assistantSuppliesTextToTransform,
  assistantRequestedFormats, assistantRequestedProductionDates, assistantRequestsPreviousReport, assistantWarehouseInventory } from './erp-assistant-intent';
import { assistantUuid, conversationKey } from './erp-assistant-private-http';
import { runErpAssistantReadTool } from './erp-read-tools';
import { approvalTool, purchaseTool, taskTool, warehouseTool } from './erp-workspace-read-tools';
import { assistantReportAccess, assistantReportFiles, assistantSavedReport, loadAssistantReport, supportsAssistantReportFile, type AssistantSavedReport } from './erp-assistant-artifacts';
import { finishedGoodsStockTool, readFinishedGoodsStock } from './erp-finished-goods-stock';
import { FinishedGoodsError, readFinishedWarehouses } from './erp-finished-goods-data';
import { additionalReportDefinitions, readAdditionalReportTool, sensitiveReportTool,
  type AdditionalReportDefinition, type AdditionalReportTool } from './erp-assistant-report-tools';
import { workspaceReportTool } from './erp-assistant-workspace-report';
import { WorkspaceReportError } from './erp-assistant-workspace-data';
import { AssistantSensitiveReadError } from './erp-assistant-sensitive-read';
import { resolveAssistantLeaveQuery } from './erp-assistant-leave-query';
import type { ReportMetric } from './erp-production-summary';
import { operationalReportTool } from './erp-operational-report';
import { OperationalReportError } from './erp-operational-registry';
import { assistantReadBudget, incompleteReportNotice, reportFileUnavailable, type AssistantPriorReport } from './erp-assistant-history';
import { assistantGlobalEvidenceKind, assistantSearchTool, assistantStockSummaryTool, AssistantGlobalReadError, readAssistantGlobalTool, resolveAssistantNamedStock } from './erp-assistant-global-read';

import { assistantAccountOpen } from './erp-assistant-account';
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
    name: finishedGoodsStockTool,
    description: 'موجودی فعلی یک محصول نهایی مشخص یا یک خانوادهٔ مشخص. برای محصول، نام یا کد گفته‌شده را در product و ' +
      'برای همهٔ گونه‌های خانواده، نام مشخص را در family بده. نام یا کد حدس نزن. برای موجودی کلی از گزارش عملیاتی موجودی استفاده کن. ' +
      'تاریخ تولید فقط در صورت درخواست و مجوز آن.',
    parameters: {
      type: 'object',
      properties: { product: { type: 'string' }, family: { type: 'string' }, includeProductionDates: { type: 'boolean' } },
      oneOf: [{ required: ['product'] }, { required: ['family'] }],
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

const exportPreviousTool = {
  name: 'export_previous_report',
  description: 'فقط اگر کاربر فایلِ همان گزارش قبلی این گفتگو را می‌خواهد انتخاب کن. عبارت فارسی یا فینگلیش می‌تواند غیرمستقیم باشد. اگر کالا، بازه یا فیلتر تغییر کرده یا گزارش تازه‌ای خواسته، ابزار خواندن همان گزارش را انتخاب کن. برای پرسش دربارهٔ فایل از این ابزار استفاده نکن. قالب را از مقصود کاربر (قابل چاپ، قابل محاسبه و مانند آن) یا جوابش به سؤال قالب تشخیص بده. برای گزارش متنی یا فیلتر تازه این ابزار را انتخاب نکن.',
  parameters:{type:'object',properties:{outputFormats:reportFormatsSchema},additionalProperties:false},
} as const;

const previousSubjectTool = {
  name:'previous_report_subject',
  description:'اگر درخواست جدید ادامهٔ گزارش همین گفتگو است (مثلاً بازه یا معیار عوض شده) و موضوع در زمینه نیست، یک بار انتخاب قبلی را بگیر. دادهٔ گزارش را سپس با فیلترهای اصلاح‌شده دوباره بخوان. اگر گزارش بدون موضوع خواسته شده، پیش از پرسیدن دوبارهٔ موضوع، انتخاب همین گفتگو را بگیر. فایل قبلی هم می‌تواند همان گزارش باشد. فقط پس از بازخوانی گزارش پاسخ بده. برای اعتراض یا درخواست توضیح، خلاصه‌کردن یا بازنویسی پاسخ گزارش قبلی، intent=revise بده و سپس همان گزارش را با ابزار مجاز بخوان. برای پرسش مستقل از این ابزار استفاده نکن.',
  parameters:{type:'object',properties:{intent:{type:'string',enum:['revise']}},additionalProperties:false},
} as const;

const declineTool = {
  name: 'no_erp_evidence',
  description: 'برای احوال‌پرسی greeting، تعریف کوتاهِ مفهوم شناخته‌شده concept، برای هر توضیح آموزشی یا تفاوت مفهومی ERP دیگر explain=true و برای ابهام مؤثر clarify را انتخاب کن. برای یک گفت‌وگوی روزمره، ترجمه، بازنویسی متن یا پرسش دانستنی مستقل، general=new بده. برای پیگیریِ جواب عمومی قبلی مثل «ساده‌تر بگو» general=continue بده. چیزهایی که فقط با خواندن اطلاعات کارخانه معلوم می‌شوند نیاز به خوانندهٔ مجاز دارند. برای آن‌ها general نده. اگر هیچ خوانندهٔ مربوطی نداری، بدون گزینه برگرد. داده‌ای خوانده نمی‌شود.',
  parameters: {type:'object',properties:dialogueOptions,additionalProperties:false},
} as const;
type ToolDefinition = (typeof toolDefinitions)[number] | AdditionalReportDefinition | typeof declineTool | typeof previousSubjectTool | typeof exportPreviousTool;
type ToolName = ToolDefinition['name'];
type ProviderToolResult = { tool: ToolName; data: unknown };
const isAdditionalReport = (name: ToolName): name is AdditionalReportTool => name === workspaceReportTool || name === sensitiveReportTool || name === operationalReportTool;
const isGlobalRead = (name: ToolName) => name === assistantSearchTool || name === assistantStockSummaryTool;
type ProviderEvent =
  | { type: 'tool'; name: ToolName; args: unknown; outputFormats?:AssistantFileFormat[]; presentation?:ReportPresentation }
  | { type: 'limit' }
  | { type: 'delta'; text: string };

export type AssistantProviderImage = { bytes: Uint8Array; contentType: AssistantAttachmentMime; filename?: string };
export type AssistantContextTurn = { question: string; answer?: string };

export type ErpAssistantProvider = {
  identity?: AssistantProviderIdentity;
  conversational?:true;
  converse?(question:string, controls:{signal:AbortSignal; beforeModelRequest:()=>Promise<void>; onProgress:()=>void},
    purpose:'education'|'general'|'report'|'language'|'intent', context?:readonly AssistantContextTurn[]):Promise<string>;
  respond(input: {
    question: string;
    tools: readonly ToolDefinition[];
    signal: AbortSignal;
    beforeModelRequest: () => Promise<void>;
    onProgress?: () => void;
    awaitingFormat?:boolean;
    previousDialogueAvailable?:boolean;
    previousReportAvailable?:boolean;
    reportReady?: (finishesQuestion:boolean|undefined) => boolean;
    context?: readonly AssistantContextTurn[];
    image?: AssistantProviderImage;
    allowGeneral?: boolean;
    conversationMode?:boolean;
    forceRead?:boolean;
    toolBudget?: number;
  }):
    AsyncGenerator<ProviderEvent, void, ProviderToolResult | undefined>;
};

const maxBytes = 4096;
const acceptedFields = new Set(['question', 'requestId', 'conversationId', 'mode', 'imageId']);
const legacyToolCalls = 2;
const maxOutput = 9000;
const maxProviderEvents = maxOutput + assistantReadBudget + 256;

// Stay below the 180-second persisted turn lease.
const timeoutMs = 120000;
const providerIdleMs = 35000;
const heartbeatMs = 10000;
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
type HistoricContext = { selector?: string; question: string; answer: string; hadImage: boolean; hasSources: boolean; mode?: AssistantMode };
type BeginTurn = { status: 'claimed'; history: HistoricContext[]; dialogue?:AssistantContextTurn[]; awaitingFormat?:true; previousReportAvailable?:true; previousHidden?:true; previousDeniedTopics?:string[] }
  | { status: 'replay'; turn: AssistantStoredTurn; requiredTaskIds?: string[]; reports?: AssistantSavedReport[] }
  | { status: 'in_progress' | 'conflict' | 'image_not_found' | 'failed' | 'access_changed' | 'turn_limit' };

export type AssistantPersistence = {
  begin: (userId: string, turn: ClaimInput, request?: Request) => Promise<BeginTurn>;
  complete: (userId: string, requestId: string, turn: { answer: string; sources: AssistantSource[]; requiredTaskIds?: string[];
    mode?: AssistantMode; reports?: AssistantSavedReport[]; subjects?:SubjectIndex; isolatedDialogue?:boolean }) => Promise<boolean>;
  fail: (userId: string, requestId: string, code?:AssistantCode, canRepeatQuestion?:boolean) => Promise<void>;
  previousDialogue?: (owner:string, conversationId:string, fingerprint:string|null) => Promise<AssistantContextTurn|undefined>;
  previousSubject?: (userId:string, conversationId:string, fingerprint:string|null, request:Request) => Promise<Extract<BeginTurn,{status:'claimed'}>>;
  previousReport?: (userId: string, conversationId: string, accessFingerprint: string | null) => Promise<AssistantPriorReport>;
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
  INVALID_ARGUMENTS: 400, EXTERNAL_FILE_DISABLED: 400,
  INVALID_IMAGE: 400,
  IMAGE_NOT_FOUND: 404,
  TURN_IN_PROGRESS: 409,
  TURN_CONFLICT: 409,
  TURN_FAILED: 409,
  TIMEOUT: 504,
  PROVIDER_CONNECTION_LOST: 502,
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
  if (error instanceof AssistantGlobalReadError) {
    if (error.status===403) return 'ACCESS_DENIED';
    if (error.code==='DATA_CHANGED' || error.code==='REPORT_TOO_LARGE') return error.code;
  }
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

async function authorize(user: Awaited<ReturnType<typeof requireSessionUser>>) {
  const additional = await additionalReportDefinitions(user);
  const access = await resolveAssistantAccess(user,additional.length > 0);
  if (!access) throw new AssistantIssue('ACCESS_DENIED');
  const tools = toolDefinitions.filter(tool => tool.name === finishedGoodsStockTool ? access?.finishedGoods : access?.enabled[tool.name]);
  const readers = [...tools,...additional];
  if (!readers.length) throw new AssistantIssue('ACCESS_DENIED');
  return { userId:user.id, fingerprint:access?.fingerprint??null, tools:readers };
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
  if (requiresScope && (!expected.fingerprint || (await abortable(resolveAssistantAccess(user,true), signal))?.fingerprint !== expected.fingerprint)) {
    throw new AssistantIssue('ACCESS_DENIED');
  }
}

async function sameTaskAccess(userId: string, ids: string[], signal: AbortSignal) {
  if (!ids.length) return;
  const readable = await abortable(assistantReadableSavedTaskIds(userId, ids), signal);
  if (readable.size !== ids.length) throw new AssistantIssue('ACCESS_DENIED');
}

async function sameReportAccess(request: Request, reports: AssistantSavedReport[], signal: AbortSignal) {
  const check = assistantReportAccess(request);
  for (const report of reports) {
    if (!await abortable(check(report.access, 'view'), signal)) throw new AssistantIssue('ACCESS_DENIED');
  }
}

const finishedGoodsClarifications: Record<string, string> = {
  INVALID_ARGUMENTS: 'برای گزارش موجودی محصول نهایی، نام یا کد دقیق کالا را بفرستید.',
  PRODUCT_NOT_FOUND: 'محصول با این نام پیدا نشد. نام کامل یا کد کالا را بفرستید.',
  FAMILY_NOT_FOUND: 'خانواده‌ای با این نام در فهرست فعال محصول پیدا نشد. نام ثبت‌شدهٔ خانواده را بفرستید.',
  PRODUCT_AMBIGUOUS: 'چند محصول با این عنوان مطابقت دارند. سایز، مدل یا کد دقیق را بفرستید.',
  STOCK_IDENTITY_AMBIGUOUS: 'هویت بعضی ردیف‌های موجودی قطعی نیست. می‌توانید کد دقیق کالا یا لات را بررسی کنید.',
  DATE_ACCESS_DENIED: 'حساب شما مجوز مشاهدهٔ تاریخ تولید این گزارش را ندارد. می‌توانید موجودی بدون تاریخ تولید را بخواهید.',
  REPORT_TOO_LARGE: 'دامنهٔ این گزارش بزرگ است. نام یا کد یک محصول مشخص را بفرستید.',
};

async function finishedGoodsResult(request: Request, turn: ProviderTurn, args: unknown) {
  const selection = args && typeof args === 'object' && !Array.isArray(args) ? args : null;
  if (!selection || Object.keys(selection).some(key => !['product', 'family', 'includeProductionDates'].includes(key))) {
    throw new FinishedGoodsError('INVALID_ARGUMENTS', 400);
  }
  const wantsDates = assistantRequestedProductionDates(turn.question);
  const result = await readFinishedGoodsStock(request, wantsDates ? { ...selection, includeProductionDates: true } : selection, turn.question);
  const formats = turn.formats.filter(format => format === 'xlsx' ? result.canExport : result.canPrint);
  const report = assistantSavedReport({
    kind: 'finished-goods-stock', access: result.accessSpec, formats,
    fileBase: result.filename.slice(0, -'.xlsx'.length),
  });
  if (!report) throw new AssistantIssue('ERP_UNAVAILABLE');
  const { productCode, productName, total, unit, totals, rowCount, dateAccess, dateCounts, stockState, readAt } = result.preview;
  const productionDates = dateAccess==='allowed' ? result.preview.rows.flatMap(row=>row.productionDate?[{
    date:row.productionDate,...('productCode' in row?{productCode:row.productCode}:{})
  }]:[]) : undefined;
  const family = 'products' in result.preview ? { familyName: result.preview.familyName, products: result.preview.products } : {};
  const output: ProviderToolResult = { tool: finishedGoodsStockTool,
    data: { ...family, productCode, productName, total, unit, totals, rowCount, dateAccess, dateCounts, productionDates, stockState, readAt } };
  const { label, href } = result.source;
  return { output, source: { label, href, readAt }, report, subject: 'products' in result.preview ? {family:result.preview.familyName} : {product:productCode} };
}

async function readQuestion(request: Request, signal: AbortSignal): Promise<ConversationInput & {conversationId:string}> {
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

  if ((mode !== 'erp' && mode !== 'chat' && mode !== 'auto') || (body.requestId !== undefined && !requestId) || !conversationId) {
    throw new AssistantIssue('INVALID_ARGUMENTS');
  }
  if (body.imageId !== undefined) throw new AssistantIssue('EXTERNAL_FILE_DISABLED');
  const question = body.question.trim();
  if (!question) throw new AssistantIssue('INVALID_ARGUMENTS');
  if (question.length > assistantQuestionLimit) throw new AssistantIssue('REQUEST_TOO_LARGE');
  return { question, mode, requestId: requestId ?? undefined, conversationId };
}

type ProviderTurn = Pick<ConversationInput, 'question' | 'mode'> & {
  context?: AssistantContextTurn[];
  dialogue?:AssistantContextTurn[];
  previousHidden?:boolean;
  readDialogue?:()=>Promise<AssistantContextTurn|undefined>;
  isolatedDialogue?:boolean;
  readSubject?:()=>Promise<Extract<BeginTurn,{status:'claimed'}>>;
  previousDeniedTopics?:string[];
  subjects?:SubjectIndex;
  requiresScope: boolean;
  mayReadReport: boolean;
  attemptedRead?:boolean;
  formats: AssistantFileFormat[];
  awaitingFormat?:boolean;
  previousReportAvailable?:boolean;
  exportPrevious?: (formats:AssistantFileFormat[]) => AsyncGenerator<AssistantFrame>;
};

function priorContext(history: HistoricContext[], question: string): AssistantContextTurn[] {
  if (!assistantReferencesPreviousSubject(question)) return [];
  // The persistence layer supplies a reauthorized report selector, never archived
  // answers, previous user messages or external attachment text.
  return history.flatMap(turn => turn.mode === 'erp' && turn.hasSources && !turn.hadImage && turn.selector
    ? [{question:turn.selector}] : []).slice(-1);
}

const noReadClarification='می‌خوای کدام موضوع را بررسی کنم یا کدام بخش جواب قبلی را بیشتر توضیح بدهم؟';
const unreadReport='برای این پرسش گزارش مرتبطی خوانده نشد. نام یا کد دقیق موضوع را بفرستید.';

const commonExplanations={
  coverage:'این نتیجه از ردیف‌های منطبق با فیلتر گزارش در محدودهٔ دسترسی تو به دست آمده.',
  cause:'از مقدارها به‌تنهایی نمی‌شود علت را تعیین کرد. برای توضیح علت باید دلیل ثبت‌شده یا مبنای مقایسه داشته باشیم.',
};
const productionExplanations={
  ...commonExplanations,
  records:'ردیف‌های گزارش به تفکیک روز، محصول و نوع عملیات گروه‌بندی می‌شوند. مقدار تولید کلین‌روم از جمع محصول سالم و تعمیری به دست می‌آید. قطعات تزریق و نمونه‌های کنترل کیفیت جدا حساب می‌شوند.',
  stages:'کلین‌روم محصول اعلام می‌کند، تزریق قطعه می‌شمارد و کنترل کیفیت نمونه را بررسی می‌کند. جمع این سه مرحله تعداد محصول نهایی را نشان نمی‌دهد.',
  composition:'در تولید اعلام‌شدهٔ کلین‌روم، محصول سالم و محصول تعمیری هر دو به حساب می‌آیند. تعداد سالم به‌تنهایی فقط بخشی از این مقدار است.',
};
type ExplanationKey=keyof typeof productionExplanations;
type ReportExplanationPlan = { style:'clarify'|'short'|'direct'; focus:number[]; explanation?:ExplanationKey };

function renderExplanation(planText:string,body:string,production:boolean,fresh=false,metrics:ReportMetric[]=[]) {
  // Both the metric label and its value come from the same authorized read.
  let plan:ReportExplanationPlan | {metric:number};
  try { plan=JSON.parse(planText); } catch { return body; }
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return body;
  if ('metric' in plan) {
    if (Object.keys(plan).length !== 1 || !Number.isSafeInteger(plan.metric)) return body;
    const metric = metrics[plan.metric];
    return metric ? metric.label + ': ' + metric.value : body;
  }
  const lines=body.split('\n');
  if(!['clarify','short','direct'].includes(plan.style) || !Array.isArray(plan.focus)
      || !plan.focus.length || plan.focus.length>lines.length || Object.keys(plan).some(k=>!['style','focus','explanation'].includes(k))
      || !plan.focus.every(i=>Number.isSafeInteger(i)&&i>=0&&i<lines.length&&lines[i]))return body;
  let index=0;
  const included=new Set(plan.focus);
  const groups=body.split('\n\n').map(section=>{
    const group=section.split('\n');
    const start=index;
    index+=group.length+1;
    const rank=plan.focus.findIndex(i=>i>=start && i<start+group.length);
    if(rank<0)return {rank:Infinity,text:fresh ? section : ''};
    const text=group.filter((line,i)=>i===0 || included.has(start+i) ||
      /نامشخص|ناقص|مبهم|دسترسی|ثبت نشده|مشخص نیست|در منبع|پیدا نشد|بخشی از|حداقل|جمع.{0,18}نیست/.test(line) ||
      (fresh && production && plan.style!=='short' && /در تزریق|کنترل کیفیت/.test(line))).join('\n');
    return {rank,text};
  });
  const sections=groups.sort((a,b)=>a.rank-b.rank).map(group=>group.text).filter(Boolean);
  if(!sections.length)return body;
  const explanations:Partial<Record<ExplanationKey,string>>=production?productionExplanations:commonExplanations;
  if(plan.explanation!==undefined && !Object.hasOwn(explanations,plan.explanation))return body;
  const lead=plan.explanation ? explanations[plan.explanation] : plan.style==='clarify'
    ? explanations[production?'records':'coverage'] : '';
  return [lead,...sections].filter(Boolean).join('\n');
}

function sectionDenial(labels:string[]) {
  return labels.length ? 'بخش «'+labels.join('، ')+'». '+assistantMessages.ACCESS_DENIED : '';
}

async function* answerFrames(
  request: Request, turn: ProviderTurn, access: Authorization, provider: ErpAssistantProvider,
  usage: AssistantUsage, signal: AbortSignal, taskIds: Set<string>, reports: AssistantSavedReport[], idleTimeout: number,
): AsyncGenerator<AssistantFrame> {
  let response: ReturnType<ErpAssistantProvider['respond']> | undefined;
  const idleAbort = new AbortController();
  const providerSignal = AbortSignal.any([signal, idleAbort.signal]);
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const stopIdleTimer = () => {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  };
  const startIdleTimer = () => {
    stopIdleTimer();
    idleTimer = setTimeout(() => idleAbort.abort(new AssistantIssue('TIMEOUT')), idleTimeout);
  };
  const usageWrites = new Set<Promise<void>>();
  try {
    const auto = turn.mode === 'auto';
    const conversational = auto && provider.conversational === true;
    const tools:ToolDefinition[] = turn.mayReadReport ? [...access.tools] : [];
    const canDiscover = tools.some(tool => isGlobalRead(tool.name));
    const toolBudget = canDiscover ? assistantReadBudget : legacyToolCalls;
    const evidence:(ProviderToolResult & {presentation?:ReportPresentation; summary?:string; metrics?:ReportMetric[]})[]=[];
    const discoveryProofs: AssistantSavedReport[] = [];
    const sourceLabels=new Set<string>();
    const requestedOutput=new Set<AssistantFileFormat>();
    let clarification='';
    let consultedSelector:string|undefined;
    let reviseReport=false;
    let retriedRouting=false;
    let grounded = false;
    let lastChecked = 0;
    async function recheck(requiresScope = turn.requiresScope || grounded || discoveryProofs.length>0) {
      await sameAccess(request, access, signal, requiresScope);
      await sameTaskAccess(access.userId, [...taskIds], signal);
      await sameReportAccess(request, [...reports,...discoveryProofs], signal);
      lastChecked = performance.now();
    }
    const completed = (): AssistantFrame => auto ? { type: 'done', mode: 'erp' } : { type: 'done' };

    await recheck();
    const coverage=reportCoverage(turn.question,tools);
    const denial=sectionDenial(coverage.denied);
    const unsupported=coverage.unsupported.length?'دستیار هنوز گزارش «'+coverage.unsupported.join('، ')+'» را نمی‌خواند.':'';
    const unavailable=[denial,unsupported].filter(Boolean).join('\n');
    if(coverage.onlyUnavailable && !conversational) {
      yield {type:'delta',text:unavailable};
      yield completed();
      return;
    }
    const hiddenFollowup=turn.previousHidden && assistantReferencesPreviousSubject(turn.question);
    if((hiddenFollowup||(!conversational && assistantNeedsPreviousSubject(turn.question)))&&!turn.context?.length &&
      (hiddenFollowup || !auto || !(await abortable(turn.readDialogue?.() ?? Promise.resolve(undefined),signal)))) {
      const stillDenied=stillDeniedReportTopics(turn.previousDeniedTopics??[],tools);
      let message=sectionDenial(stillDenied);
      if(turn.previousHidden) {
        // A changed scope or snapshot can also invalidate the old evidence.
        message=stillDenied.length ? assistantMessages.ACCESS_DENIED
          : 'دسترسی فعلی به گزارش قبلی قابل تأیید نیست. نام گزارش را بفرستید تا دوباره بررسی کنم.';
      }
      yield {type:'delta',text:message || 'کدام گزارش را می‌گویید؟ نام کالا، برنامه یا بخش را بفرستید تا دادهٔ فعلی آن را بررسی کنم.'};
      yield completed();
      return;
    }
    const modelControls = {
      signal:providerSignal,
      onProgress: () => { if (idleTimer !== undefined && !providerSignal.aborted) startIdleTimer(); },
      beforeModelRequest: async () => {
        await recheck();
        providerSignal.throwIfAborted();
        const reservation = usage.reserve(access.userId, providerSignal);
        usageWrites.add(reservation);
        const settled = () => { usageWrites.delete(reservation); };
        void reservation.then(settled, settled);
        await abortable(reservation, providerSignal);
        await recheck();
        if(consultedSelector && turn.readSubject){
          const current=await abortable(turn.readSubject(),providerSignal);
          if(current.history.at(-1)?.selector!==consultedSelector)throw new AssistantIssue('ACCESS_DENIED');
        }
      },
    };
    async function presentReport(body:string,production=false,metrics:ReportMetric[]=[]) {
      if(!body || !provider.converse || (!conversational && !reviseReport))return body;
      const outline=JSON.stringify({
        facts:body.split('\n').map((fact,index)=>({index,fact})),
        ...(metrics.length > 0 && {metrics:metrics.map(({label},index)=>({index,label}))}),
        explanations:production?productionExplanations:commonExplanations,
        previousReportRevision:reviseReport,
      });
      // Keep time and authorization available for the report already in hand,
      // even if the optional wording pass stalls.
      const presentationSignal=AbortSignal.any([providerSignal,AbortSignal.timeout(12000)]);
      startIdleTimer();
      try {
        const plan=await abortable(provider.converse(turn.question,{...modelControls,signal:presentationSignal},'report',[{question:outline}]),presentationSignal);
        return renderExplanation(plan,body,production,!reviseReport,metrics);
      } catch(error) {
        if(signal.aborted || ['AUTH_REQUIRED','ACCESS_DENIED'].includes(errorCode(error)))throw error;
        return body;
      } finally {
        stopIdleTimer();
        await recheck(true);
      }
    }
    const currentRequest = new Request(request.url, { headers:request.headers, signal });
    const leave = !coverage.compound && await abortable(resolveAssistantLeaveQuery(currentRequest,turn.question),signal);
    if (leave) {
      turn.attemptedRead = true;
      try {
        if (leave.state==='denied' || !tools.some(tool=>tool.name===sensitiveReportTool)) {
          yield {type:'delta',text:sectionDenial(['مرخصی'])};
        } else if (leave.state==='read') {
          const result = await abortable(readAdditionalReportTool(currentRequest,sensitiveReportTool,leave.args,turn.formats),signal);
          reports.push(result.report);
          await recheck(true);
          yield {type:'source',source:result.source};
          await recheck(true);
          const text = 'summary' in result && result.summary ? result.summary : assistantEvidenceText([result.output],turn.question);
          yield {type:'delta',text};
          if (turn.formats.some(format=>!result.report.formats.includes(format))) {
            yield {type:'delta',text:'\nمجوز خروجی درخواستی برای این گزارش فعال نیست.'};
          }
        } else {
          await recheck(true);
          yield {type:'delta',text:leave.state==='ambiguous' ? 'نام کامل یا کد دقیق پرسنلی را بفرستید.'
            : 'پرسنلی با این نام یا کد در محدودهٔ قابل مشاهدهٔ مرخصی پیدا نشد.'};
        }
      } catch (error) {
        if (!(error instanceof AssistantSensitiveReadError) || ![403,404].includes(error.status)) throw error;
        await recheck(true);
        yield {type:'delta',text:error.code==='LEAVE_PERSONNEL_LINK_MISSING' ? error.message : sectionDenial(['مرخصی'])};
      }
      yield completed();
      return;
    }
    const namedStock = assistantNamedWarehouseStock(turn.question);
    if (namedStock && 'historical' in namedStock) {
      yield {type:'delta',text:'خوانندهٔ موجودی دستیار ماندهٔ فعلی را می‌خواند. ماندهٔ تاریخی برای این بازه در دسترس نیست.'};
      yield completed();
      return;
    }
    const stage = !coverage.compound && productionStageQuestion(turn.question);
    if (stage) {
      turn.attemptedRead=true;
      if (!tools.some(tool => tool.name === assistantStockSummaryTool)) throw new AssistantIssue('ACCESS_DENIED');
      try {
        const result = await abortable(readAssistantGlobalTool(request,assistantStockSummaryTool,{kind:'production-stage',...stage},turn.formats),signal);
        const proof = assistantSavedReport({kind:assistantGlobalEvidenceKind,access:result.access,formats:result.formats,fileBase:'موجودی پیش‌تولید'});
        if (!proof) throw new AssistantIssue('ERP_UNAVAILABLE');
        reports.push(proof);
        await recheck(true);
        for (const source of result.sourceList) yield {type:'source',source};
        yield {type:'delta',text:await presentReport(assistantEvidenceText([result.output],turn.question))};
        const unavailable = turn.formats.filter(format=>!result.formats.includes(format));
        if (unavailable.length) yield {type:'delta',text:'\nمجوز خروجی درخواستی برای این گزارش فعال نیست.'};
      } catch (error) {
        if (!(error instanceof AssistantGlobalReadError)) throw error;
        if (error.status===403) throw new AssistantIssue('ACCESS_DENIED');
        if (error.code!=='STAGE_AMBIGUOUS' && error.code!=='STAGE_MISSING') throw error;
        yield {type:'delta',text:error.code==='STAGE_AMBIGUOUS'
          ? 'نام کامل مرحله و سایز را مشخص کنید تا ماندهٔ همان مرحله خوانده شود.'
          : 'برای این نام و سایز، ردیف پیش‌تولید با هویت قابل تأیید در انبارهای مجاز پیدا نشد.'};
      }
      yield completed();
      return;
    }
    if (namedStock && !coverage.compound) {
      turn.attemptedRead = true;
      if (!tools.some(tool=>tool.name===assistantStockSummaryTool)) {
        yield {type:'delta',text:sectionDenial(['موجودی'])};
        yield completed();
        return;
      }
      const selection = await abortable(resolveAssistantNamedStock(currentRequest,namedStock),signal);
      if (selection.state!=='read') {
        const messages = {
          'warehouse-missing':'انبار خواسته‌شده در محدودهٔ قابل مشاهدهٔ شما پیدا نشد.',
          'warehouse-ambiguous':'چند انبار با این نام پیدا شد. لطفاً کد دقیق انبار را بفرستید.',
          'item-missing':'در انبار انتخاب‌شده ردیفی با نام یا کد دقیق این کالا پیدا نشد.',
          'item-ambiguous':'چند کالا با این نام در انبار پیدا شد. لطفاً کد دقیق کالا را بفرستید.',
        };
        await recheck(true);
        yield {type:'delta',text:messages[selection.state]};
        yield completed();
        return;
      }
      const result = await abortable(readAssistantGlobalTool(currentRequest,assistantStockSummaryTool,selection.args,turn.formats),signal);
      const proof = assistantSavedReport({kind:assistantGlobalEvidenceKind,access:result.access,formats:result.formats,fileBase:'موجودی انبار'});
      if (!proof || !result.sourceList.length) throw new AssistantIssue('ERP_UNAVAILABLE');
      reports.push(proof);
      await recheck(true);
      for (const source of result.sourceList) {
        yield {type:'source',source:{...source,href:source.href+'&stockWarehouse='+encodeURIComponent(selection.warehouseId)}};
      }
      await recheck(true);
      yield {type:'delta',text:assistantEvidenceText([result.output],turn.question)};
      const missing = turn.formats.filter(format=>!result.formats.includes(format));
      if (missing.length) yield {type:'delta',text:'\nمجوز خروجی درخواستی برای این گزارش فعال نیست.'};
      yield completed();
      return;
    }
    const warehouse = assistantWarehouseInventory(turn.question);
    if (warehouse) {
      turn.attemptedRead=true;
      if (!tools.some(tool => tool.name === assistantStockSummaryTool)) throw new AssistantIssue('ACCESS_DENIED');
      try {
        const codes = 'code' in warehouse ? [warehouse.code] :
          (await abortable(readFinishedWarehouses(getRuntimeD1(),await requireSessionUser(request)),signal)).map(row => row.code);
        if (codes.length !== 1) {
          await recheck(true);
          yield {type:'delta',text:codes.length ? 'برای گزارش موجودی، کد انبار محصول نهایی را مشخص کنید.' :
            'انبار محصول نهایی در محدودهٔ قابل مشاهدهٔ شما پیدا نشد.'};
        } else {
          const result = await abortable(readAdditionalReportTool(request,operationalReportTool,
            {resource:'inventory-items',filters:{warehouseCode:codes[0]}},turn.formats),signal);
          reports.push(result.report);
          await recheck(true);
          yield {type:'source',source:result.source};
          yield {type:'delta',text:await presentReport(assistantEvidenceText([result.output],turn.question))};
          const missing = turn.formats.filter(format=>!result.report.formats.includes(format));
          if (missing.length) yield {type:'delta',text:'\nمجوز دریافت '+missing.map(format=>format==='xlsx'?'اکسل':'PDF').join(' و ')+' برای این حساب فعال نیست.'};
        }
      } catch (error) {
        if (!(error instanceof OperationalReportError) && !(error instanceof FinishedGoodsError)) throw error;
        if (error.status===403) throw new AssistantIssue('ACCESS_DENIED');
        if (error.status===401) throw new AssistantIssue('AUTH_REQUIRED');
        if (error.code==='REPORT_TOO_LARGE') throw new AssistantIssue('REPORT_TOO_LARGE');
        throw new AssistantIssue('ERP_UNAVAILABLE');
      }
      yield completed();
      return;
    }
    const mayUseDialogue = auto && !unavailable && !turn.context?.length && !turn.previousHidden
      && !turn.previousDeniedTopics?.length && !coverage.missing().length
      && !assistantNeedsExactReport(turn.question) && !turn.formats.length;
    const recentDialogue = conversational ? turn.dialogue : undefined;
    const fallbackTurn = !recentDialogue?.length && mayUseDialogue && turn.readDialogue
      ? await abortable(turn.readDialogue(),signal) : undefined;
    const dialogue = recentDialogue?.length ? recentDialogue : fallbackTurn ? [fallbackTurn] : [];
    const hasDialogue = dialogue.length > 0;
    // Previous ERP text never becomes conversational memory. A report selector
    // requires an authorized read; an isolated message or public failure can
    // be discussed directly without treating it as a new data request.
    const directReply = conversational && mayUseDialogue && (!turn.previousReportAvailable || Boolean(turn.dialogue?.length));
    const recordsOnly = (coverage.requiresReport || assistantNeedsExactReport(turn.question))
      && !assistantConceptQuestion(turn.question) && !assistantSuppliesTextToTransform(turn.question);
    if(turn.readSubject && (!hasDialogue || turn.previousReportAvailable) && (!turn.context?.length || turn.previousReportAvailable))tools.push(previousSubjectTool);
    async function independentIntent() {
      if(recordsOnly || !provider.converse)return 'records';
      startIdleTimer();
      try {
        return await abortable(provider.converse(turn.question,modelControls,'intent'),providerSignal);
      } catch(error) {
        if(providerSignal.aborted || ['AUTH_REQUIRED','ACCESS_DENIED'].includes(errorCode(error)))throw error;
        return 'records';
      } finally { stopIdleTimer(); }
    }
    async function generalReply() {
      if(!provider.converse)throw new AssistantIssue('ASSISTANT_UNAVAILABLE');
      startIdleTimer();
      const reply=await abortable(provider.converse(turn.question,modelControls,'general',dialogue),providerSignal).finally(stopIdleTimer);
      await recheck();
      turn.isolatedDialogue=true;
      return reply;
    }
    const modelInput: Parameters<ErpAssistantProvider['respond']>[0] = {
      question: turn.question, tools: turn.exportPrevious ? [...tools, exportPreviousTool, declineTool] : [...tools, declineTool], context: conversational ? turn.dialogue ?? (!turn.readSubject ? turn.context : []) : turn.context,
      // Context lookup and the single routing correction consume planner calls
      // but never increase the separate cap on actual ERP reads.
      allowGeneral:directReply, conversationMode:conversational, toolBudget:toolBudget+(turn.previousReportAvailable?2:0), awaitingFormat:turn.awaitingFormat, previousDialogueAvailable:hasDialogue, previousReportAvailable:turn.previousReportAvailable, reportReady:decision=>coverage.complete(decision),
      ...modelControls,
    };
    response = provider.respond(modelInput);
    let toolResult: ProviderToolResult | undefined;
    let toolCalls = 0;
    let outputLength = 0;
    let directText = '';
    let usedTool = false;
    const attempted = new Set<string>();
    for (let events = 0; events < maxProviderEvents; events++) {
      signal.throwIfAborted();
      if (toolResult) await recheck();
      startIdleTimer();
      const next = await abortable(response.next(toolResult), providerSignal).finally(stopIdleTimer);
      toolResult = undefined;
      if (next.done || performance.now() - lastChecked >= permissionRecheckMs) await recheck();
      // A decline may legitimately follow the accessible half of a mixed
      // request. Finish from verified evidence and the known section denial.
      const mixedDecline=!next.done && next.value.type==='tool' && next.value.name===declineTool.name
        && unavailable && grounded && next.value.args && typeof next.value.args==='object' && !Array.isArray(next.value.args) && !Object.keys(next.value.args).length;
      const candidate = !next.done && next.value.type==='tool' ? next.value : undefined;
      const isRead = candidate && candidate.name!==declineTool.name && candidate.name!==previousSubjectTool.name
        && candidate.name!==exportPreviousTool.name && tools.some(tool => tool.name===candidate.name);
      const signature = isRead ? JSON.stringify([candidate.name,candidate.args,candidate.presentation,candidate.outputFormats]) : '';
      const limited = !next.done && (next.value.type==='limit' || (auto && isRead &&
        (toolCalls >= toolBudget || (conversational && attempted.has(signature)))));
      if (next.done || mixedDecline || limited) {
        // A department name in quoted text can look exactly like a request to
        // read that department. Resolve this conflict without sending the draft,
        // report history or company data to the tool-free language model.
        if (next.done && conversational && !directReply && !usedTool && !grounded && provider.converse && !turn.previousHidden) {
          startIdleTimer();
          let intent:string;
          try {
            intent=await independentIntent();
            if(intent==='language' || intent==='conversation') {
              startIdleTimer();
              const reply=await abortable(provider.converse(turn.question,modelControls,intent==='language'?'language':'general',dialogue),providerSignal);
              await recheck();
              turn.isolatedDialogue=true;
              yield {type:'delta',text:reply};
              yield completed();
              return;
            }
            if (intent==='records' && !unavailable && !retriedRouting) {
              retriedRouting=true;
              const previous = turn.previousReportAvailable && turn.readSubject ? await abortable(turn.readSubject(),providerSignal) : undefined;
              const selector=previous?.history.at(-1)?.selector;
              if(previous?.previousHidden)throw new AssistantIssue('ACCESS_DENIED');
              consultedSelector=selector;
              reviseReport=Boolean(selector);
              await recheck();
              // The model returned prose to a data question. Give it one fresh
              // read-only round with the current, reauthorized subject, never
              // the old wording, figures or the ungrounded draft.
              response=provider.respond({...modelInput, allowGeneral:false, forceRead:true,
                tools:selector ? modelInput.tools.filter(tool=>tool.name!==previousSubjectTool.name) : modelInput.tools,
                context:selector ? [{question:selector}] : [], previousDialogueAvailable:false});
              continue;
            }
          } catch(error) {
            if(providerSignal.aborted || ['AUTH_REQUIRED','ACCESS_DENIED'].includes(errorCode(error)))throw error;
            // Keep the factual path and its access decision if intent is unknown.
          } finally { stopIdleTimer(); }
        }
        const missing=coverage.missing();
        let body=assistantEvidenceText(evidence,turn.question);
        if(body && grounded && !limited && !missing.length && !unavailable) {
          const production=reports.length===1 && reports[0].access.kind==='operational-report' && reports[0].access.resource==='reports/production';
          body=await presentReport(body,production,production ? evidence[0]?.metrics : undefined);
        }
        const note=missing.length?'برای بخش «'+missing.join('، ')+'» دادهٔ تأییدشده‌ای در این پاسخ ندارم.'
          :coverage.needsScopeNote()&&sourceLabels.size?'دامنهٔ تأییدشدهٔ این پاسخ: '+[...sourceLabels].join('، ')+'.':'';
        const text=[body||clarification,unavailable,note,limited ? incompleteReportNotice : ''].filter(Boolean).join('\n');
        if(!body&&!unavailable&&!auto)throw new AssistantIssue('DATA_REQUIRED');
        const nativeAnswer = !text && directReply && !usedTool && directText.trim();
        if (nativeAnswer) turn.isolatedDialogue=true;
        const continued = !text && !nativeAnswer && hasDialogue && mayUseDialogue && !grounded && !toolCalls && !consultedSelector
          ? await generalReply() : '';
        yield {type:'delta',text:text || nativeAnswer || continued || (toolCalls ? unreadReport : noReadClarification)};
        const downloadableReports = reports.filter(report => supportsAssistantReportFile(report.access));
        if (grounded && requestedOutput.size && downloadableReports.length) {
          const missing = [...requestedOutput].filter(format => !downloadableReports.some(report => report.formats.includes(format)));
          if (missing.length) yield { type: 'delta', text: '\nمجوز دریافت ' + missing.map(format => format === 'xlsx' ? 'اکسل' : 'PDF').join(' و ') + ' برای این گزارش در این حساب فعال نیست.' };
        } else if (grounded && requestedOutput.size) {
          yield { type: 'delta', text: '\n'+reportFileUnavailable };
        }
        yield completed();
        return;
      }
      const event = next.value;
      if (event.type === 'delta') {
        // Hold direct conversation until the model round has finished and the
        // session is rechecked. Never publish raw planner prose after a read.
        if(typeof event.text==='string'){
          outputLength+=event.text.length;
          if(directReply && !usedTool)directText+=event.text;
        }
        if(outputLength>maxOutput)throw new AssistantIssue('ASSISTANT_UNAVAILABLE');
        continue;
      }
      if(signature){
        attempted.add(signature);
        turn.attemptedRead=true;
      }
      usedTool=true;
      directText='';
      if(coverage.onlyUnavailable && event.type==='tool' && event.name!==declineTool.name){
        yield {type:'delta',text:unavailable};
        yield completed();
        return;
      }
      if(event.type==='tool' && event.name===previousSubjectTool.name) {
        if(!turn.readSubject || consultedSelector || grounded || !event.args || Array.isArray(event.args)
          || typeof event.args!=='object' || Object.keys(event.args).some(key=>key!=='intent')
          || ('intent' in event.args && event.args.intent!=='revise'))throw new AssistantIssue('INVALID_ARGUMENTS');
        reviseReport='intent' in event.args && event.args.intent==='revise';
        const prior=await abortable(turn.readSubject(),signal);
        await recheck(true);
        const selector=prior.history.at(-1)?.selector;
        if(!selector) {
          const denied=stillDeniedReportTopics(prior.previousDeniedTopics??[],tools);
          if(conversational && !prior.previousHidden && !denied.length && hasDialogue && mayUseDialogue){
            yield {type:'delta',text:await generalReply()};
            yield completed();
            return;
          }
          if(!prior.previousHidden && !denied.length && turn.readDialogue && await abortable(turn.readDialogue(),signal)) {
            toolResult={tool:event.name,data:{previousTurn:'general_conversation',hasReport:false}};
            continue;
          }
          const prompt=denied.length?assistantMessages.ACCESS_DENIED:prior.previousHidden?'دسترسی فعلی به گزارش قبلی قابل تأیید نیست. نام گزارش را بفرستید تا دوباره بررسی کنم.':'کدام گزارش را می‌گویید؟';
          yield {type:'delta',text:prompt};
          yield completed();
          return;
        }
        consultedSelector=selector;
        toolResult={tool:event.name,data:{selector}};
        continue;
      }
      if (event.type === 'tool' && event.name === exportPreviousTool.name) {
        if (!turn.exportPrevious || toolCalls) throw new AssistantIssue('TOOL_NOT_ALLOWED');
        if (!event.args || typeof event.args!=='object' || Array.isArray(event.args) || Object.keys(event.args).some(key=>key!=='outputFormats')) {
          throw new AssistantIssue('INVALID_ARGUMENTS');
        }
        const formats='outputFormats' in event.args ? parseReportFormats(event.args.outputFormats) : turn.formats;
        if(!formats)throw new AssistantIssue('INVALID_ARGUMENTS');
        if(assistantSpecifiesNewSelection(turn.question)){
          clarification='برای این درخواست باید گزارش بازه یا موضوع جدید دوباره خوانده شود.';
          toolResult={tool:event.name,data:{status:'NEW_SELECTION_REQUIRED',retry:true}};
          continue;
        }
        yield* turn.exportPrevious(formats);
        return;
      }
      if (event.type === 'tool' && event.name === declineTool.name) {
        const language = event.args && typeof event.args==='object' && !Array.isArray(event.args) && Object.keys(event.args).length===1
          && 'language' in event.args && ['translate','rewrite','define'].includes(String(event.args.language));
        if(language && conversational && provider.converse && !grounded && !toolCalls && !consultedSelector){
          if(recordsOnly || (!directReply && await independentIntent()!=='language')){
            yield {type:'delta',text:unavailable || assistantReportClarification(turn.question)};
            yield completed();
            return;
          }
          startIdleTimer();
          const reply=await abortable(provider.converse(turn.question,modelControls,'language',dialogue),providerSignal).finally(stopIdleTimer);
          await recheck();
          turn.isolatedDialogue=true;
          yield {type:'delta',text:reply};
          yield completed();
          return;
        }
        let reply=dialogueReply(event.args);
        const explanation=reply===null && event.args && typeof event.args==='object' && !Array.isArray(event.args)
          && Object.keys(event.args).length===1 && 'explain' in event.args && event.args.explain===true;
        if(explanation) {
          if(grounded || unavailable || consultedSelector || turn.context?.length || !assistantConceptQuestion(turn.question)){
            reply='برای بررسی دادهٔ واقعی، نام گزارش و بازه یا کالای موردنظر را مشخص کنید.';
          } else if (provider.converse) {
            startIdleTimer();
            reply=await abortable(provider.converse(turn.question,modelControls,'education'),providerSignal).finally(stopIdleTimer);
            await recheck();
            turn.isolatedDialogue=true;
          } else {
            reply='برای این مفهوم توضیح آماده‌ای ندارم.';
          }
        }
        const generalRequest=event.args && typeof event.args==='object' && !Array.isArray(event.args)
          && Object.keys(event.args).length===1 && 'general' in event.args ? event.args.general : undefined;
        // An empty decline is a routing miss, not proof of an empty report. Give
        // the planner one opportunity to interpret the message in its conversation.
        if(!retriedRouting && turn.previousReportAvailable && !toolCalls && !consultedSelector && !unavailable
          && (reply==='' || (generalRequest==='continue' && !hasDialogue))) {
          retriedRouting=true;
          toolResult={tool:event.name,data:{status:'REPORT_CONTEXT_AVAILABLE',instruction:'اگر کاربر دربارهٔ جواب قبلی حرف می‌زند، previous_report_subject را با intent=revise بگیر و داده را دوباره بخوان. برای سؤال مستقل مسیر مناسب همان سؤال را بگیر.'}};
          continue;
        }
        const canConverse=mayUseDialogue && !grounded && !toolCalls && !consultedSelector && !clarification;
        const continueDialogue=generalRequest==='continue' || (reply==='' && hasDialogue && canConverse);
        if(generalRequest==='new' || continueDialogue) {
          if (!canConverse) {
            reply='برای بررسی اطلاعات ثبت‌شده، نام گزارش یا موضوع موردنظرت را بگو.';
          } else if (continueDialogue && !hasDialogue) {
            reply='کدام متن یا موضوع را می‌گویی؟';
          } else {
            reply=await generalReply();
          }
        }
        if (reply && event.args && typeof event.args==='object' && ('concept' in event.args || 'greeting' in event.args || 'clarify' in event.args)
          && !grounded && !toolCalls && !consultedSelector && !turn.context?.length && !turn.previousHidden && !turn.previousReportAvailable && !unavailable && !clarification)turn.isolatedDialogue=true;
        if (reply===null) {
          throw new AssistantIssue('INVALID_ARGUMENTS');
        }
        // A decline is a routing decision for a new question. A rejected interpretation after a read
        // must not persist a partial source or start a downloadable report.
        if (grounded) throw new AssistantIssue('DATA_REQUIRED');
        const missing=coverage.missing();
        const note=clarification || (!reply && missing.length ? 'برای بخش «'+missing.join('، ')+'» دادهٔ تأییدشده‌ای در این پاسخ ندارم.' : '');
        yield {type:'delta',text:[unavailable,note].filter(Boolean).join('\n') || reply || (toolCalls ? unreadReport : noReadClarification)};
        yield completed();
        return;
      }
      if (event.type !== 'tool' || (!isGlobalRead(event.name) && !isAdditionalReport(event.name) && !toolDefinitions.some(tool => tool.name === event.name))) {
        throw new AssistantIssue('TOOL_NOT_ALLOWED');
      }
      if (!turn.mayReadReport) throw new AssistantIssue('TOOL_NOT_ALLOWED');
      if (!tools.some(tool => tool.name === event.name)) throw new AssistantIssue('ACCESS_DENIED');
      coverage.next();
      if (++toolCalls > toolBudget) throw new AssistantIssue('TOOL_LIMIT');
      await recheck(true);
      if (event.name!==assistantSearchTool && !coverage.accepts(event.name,event.args)) {
        toolResult={tool:event.name,data:{status:'REPORT_TOPIC_MISMATCH',topics:coverage.missing(),retry:true}};
        continue;
      }

      const requested=event.outputFormats===undefined?turn.formats:parseReportFormats(event.outputFormats);
      if(!requested)throw new AssistantIssue('INVALID_ARGUMENTS');
      const outputFormats=turn.subjects?requested:[];
      for(const format of outputFormats)requestedOutput.add(format);
      if (isGlobalRead(event.name)) {
        try {
          const result = await abortable(readAssistantGlobalTool(currentRequest,event.name,event.args,outputFormats),signal);
          const fileBase = event.name === assistantStockSummaryTool ? 'موجودی انبار' : 'شواهد خواندن ERP';
          const proof = assistantSavedReport({kind:assistantGlobalEvidenceKind,access:result.access,formats:result.formats,fileBase});
          if (!proof) throw new AssistantIssue('ERP_UNAVAILABLE');
          // A lookup can help choose an identity, but it does not answer an
          // operational question. Keep it private to the planner and recheck it
          // before the next provider access. A source-less lookup has no data
          // to display, even on a standalone identity search.
          if (event.name===assistantSearchTool && (coverage.requiresReport || !result.sourceList.length)) {
            discoveryProofs.push(proof);
            await recheck(true);
            toolResult = result.output;
            if (!coverage.requiresReport) clarification='ردیف منطبقی در اطلاعات قابل مشاهدهٔ شما پیدا نشد.';
            continue;
          }
          if (!result.sourceList.length) throw new AssistantIssue('ERP_UNAVAILABLE');
          reports.push(proof);
          grounded = true;
          await recheck();
          toolResult = result.output;
          evidence.push({...toolResult,presentation:event.presentation});
          coverage.include(event.name,event.args);
          for (const source of result.sourceList) {sourceLabels.add(source.label);yield {type:'source',source};}
          continue;
        } catch (error) {
          if (!(error instanceof AssistantGlobalReadError) && !(error instanceof FinishedGoodsError)) throw error;
          if (error.status === 401) throw new AssistantIssue('AUTH_REQUIRED');
          if (error.status === 403) throw new AssistantIssue('ACCESS_DENIED');
          if (![400,404,409,413].includes(error.status)) throw new AssistantIssue('ERP_UNAVAILABLE');
          clarification=error.code==='SELECTION_AMBIGUOUS' ? 'چند ردیف با این مشخصات پیدا شد. کد دقیق کالا یا انبار را بفرستید.'
            : error.code==='SELECTION_NOT_FOUND' ? 'ردیف منطبقی در اطلاعات قابل مشاهدهٔ شما پیدا نشد.'
            : assistantReportClarification(turn.question);
          toolResult = {tool:event.name,data:{status:error.code,retry:true}};
          continue;
        }
      }
      if (event.name === finishedGoodsStockTool) {
        try {
          const result = await abortable(finishedGoodsResult(currentRequest, {...turn,formats:outputFormats}, event.args), signal);
          reports.push(result.report);
          grounded = true;
          await recheck();
          toolResult = result.output;
          evidence.push({...toolResult,presentation:event.presentation});
          coverage.include(event.name,event.args);
          rememberSubject(turn.subjects,result.source.href,event.name,result.subject);
          sourceLabels.add(result.source.label);
          yield { type: 'source', source: result.source };
          continue;
        } catch (error) {
          if (!(error instanceof FinishedGoodsError)) throw error;
          const registeredChoices = (error.source ? error.choices : []).slice(0, 5).map(({name, code}) =>
            `«${name.slice(0, 160)}» (${code.slice(0, 120)})`);
          const detail = registeredChoices.length
            ? 'کد یکی از این کالاهای ثبت‌شده را بفرستید. ' + registeredChoices.join('، ')
            : finishedGoodsClarifications[error.code];
          if(detail)clarification=detail;
          if (canDiscover && !registeredChoices.length && ['PRODUCT_NOT_FOUND','FAMILY_NOT_FOUND','INVALID_ARGUMENTS'].includes(error.code)) {
            toolResult = {tool:event.name,data:{status:error.code,retry:true}};
            continue;
          }
          if (auto && detail && !grounded) {
            if (registeredChoices.length && error.source) {
              await recheck(true);
              grounded = true;
              yield {type:'source',source:error.source};
              await recheck(true);
            }
            yield { type: 'delta', text: detail };
            yield completed();
            return;
          }
          throw new AssistantIssue(error.status === 403 ? 'ACCESS_DENIED' : 'ERP_UNAVAILABLE');
        }
      }
      if (isAdditionalReport(event.name)) {
        try {
          const result = await abortable(readAdditionalReportTool(currentRequest,event.name,event.args,outputFormats,event.presentation),signal);
          reports.push(result.report);
          grounded = true;
          await recheck();
          toolResult = result.output;
          evidence.push({
            ...toolResult, presentation:event.presentation,
            summary:'summary' in result ? result.summary : undefined,
            metrics:'metrics' in result ? result.metrics : undefined,
          });
          coverage.include(event.name,event.args);
          sourceLabels.add(result.source.label);
          yield { type:'source',source:result.source };
          continue;
        } catch (error) {
          if (!(error instanceof WorkspaceReportError) && !(error instanceof AssistantSensitiveReadError)
            && !(error instanceof OperationalReportError)) throw error;
          if (error.code === 'LEAVE_PERSONNEL_LINK_MISSING') {
            await recheck(true);
            yield {type:'delta',text:error.message};
            yield completed();
            return;
          }
          const clarifications: Record<string, string> = {
            REPORT_TOO_LARGE: assistantMessages.REPORT_TOO_LARGE,
            SELECTION_NOT_FOUND: 'ردیفی با کد یا مشخصات واردشده پیدا نشد. کد و بازه را بررسی کنید.',
            SELECTION_AMBIGUOUS: 'این مشخصات به چند ردیف می‌خورد. کد دقیق موضوع یا انبار را بفرستید.',
          };
          const detail = (error instanceof WorkspaceReportError && error.code === 'SELECTION_AMBIGUOUS'
            ? 'این نام با چند نویسنده در گزارش‌های مجاز مطابقت دارد. نام کامل نویسنده را بفرستید.' : clarifications[error.code])
            ?? (['INVALID_ARGUMENTS', 'REQUIRED_FILTERS'].includes(error.code)
            ? assistantReportClarification(turn.question) : undefined);
          if(detail)clarification=detail;
          if (canDiscover && detail) {
            toolResult = {tool:event.name,data:{status:error.code,retry:true}};
            continue;
          }
          if (auto && !grounded && detail) {
            yield { type: 'delta', text: detail };
            yield completed();
            return;
          }
          const code = error.status === 401 ? 'AUTH_REQUIRED' : error.status === 403 ? 'ACCESS_DENIED' : error.status === 409 ? 'DATA_CHANGED' : 'ERP_UNAVAILABLE';
          throw new AssistantIssue(code);
        }
      }
      const result = await abortable(runErpAssistantReadTool(currentRequest, { name: event.name, args: event.args }), signal);
      if (!result.ok) {
        if (canDiscover && ['INVALID_ARGUMENTS', 'DATA_REQUIRED'].includes(result.error.code)) {
          clarification=assistantReportClarification(turn.question);
          toolResult = {tool:event.name,data:{status:result.error.code,retry:true}};
          continue;
        }
        if (auto && !grounded && ['INVALID_ARGUMENTS', 'DATA_REQUIRED'].includes(result.error.code)) {
          yield { type: 'delta', text: assistantReportClarification(turn.question) };
          yield completed();
          return;
        }
        throw new AssistantIssue(result.error.code);
      }
      if ('purchaseEvidence' in result) {
        const proof = result.purchaseEvidence;
        reports.push({ kind: proof.kind, access: proof, formats: [], fileBase: 'خرید' });
      }
      if (result.tool === taskTool) {
        for (const task of result.data.tasks) taskIds.add(task.taskId);
      }
      grounded = true;
      await recheck();
      toolResult = { tool: result.tool, data: result.data };
      evidence.push({...toolResult,presentation:event.presentation});
      coverage.include(event.name,event.args);
      sourceLabels.add(result.source.label);
      rememberSubject(turn.subjects,result.source.href,event.name,event.args);
      yield { type: 'source', source: result.source };
    }
    throw new AssistantIssue('ASSISTANT_UNAVAILABLE');
  } catch (error) {
    if (!request.signal.aborted) yield errorFrame(errorCode(error));
  } finally {
    stopIdleTimer();
    if (response) void response.return().catch(() => undefined);
    // Cancellation can interrupt the provider while the process already owns a local counter write.
    await Promise.allSettled(usageWrites);
  }
}

function ndjson(frames: AsyncGenerator<AssistantFrame>, disconnected: AbortController, onCancel?: () => Promise<void>, interval = heartbeatMs) {
  const encoder = new TextEncoder();
  let pending: ReturnType<typeof frames.next> | undefined;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      pending ??= frames.next();
      let heartbeat: ReturnType<typeof setTimeout> | undefined;
      const idle = new Promise<undefined>(resolve => { heartbeat = setTimeout(() => resolve(undefined), interval); });
      const item = await Promise.race([pending, idle]).finally(() => clearTimeout(heartbeat));
      if (disconnected.signal.aborted) return;
      if (!item) {
        // The chat client already ignores empty NDJSON lines.
        controller.enqueue(Uint8Array.of(10));
        return;
      }
      pending = undefined;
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
  reports: AssistantSavedReport[] = [],
): AsyncGenerator<AssistantFrame> {
  if (turn.mode!=='erp'||!turn.answer || turn.status !== 'complete' || turn.redacted) {
    yield errorFrame(turn.redacted ? 'ACCESS_DENIED' : 'TURN_FAILED');
    return;
  }
  try {
    for (const source of turn.sources) {
      await sameAccess(request, access, signal, turn.mode === 'erp');
      await sameTaskAccess(access.userId, taskIds, signal);
      await sameReportAccess(request, reports, signal);
      yield { type: 'source', source };
    }
    await sameAccess(request, access, signal, turn.mode === 'erp');
    await sameTaskAccess(access.userId, taskIds, signal);
    await sameReportAccess(request, reports, signal);
    yield { type: 'delta', text: turn.answer };
    for (const artifact of await abortable(assistantReportFiles(turn.requestId, reports, assistantReportAccess(request)), signal)) {
      signal.throwIfAborted();
      yield { type: 'artifact', artifact };
    }
    yield auto ? { type: 'done', mode: turn.mode } : { type: 'done' };
  } catch (error) {
    if (!request.signal.aborted) yield errorFrame(errorCode(error));
  }
}

type Persisted = { turn:ProviderTurn; owner: string; requestId: string; store: AssistantPersistence; taskIds: Set<string>; reports: AssistantSavedReport[]; subjects:SubjectIndex };

async function* previousReportFrames(
  request: Request, input: ConversationInput, access: Authorization, formats: AssistantFileFormat[], claim: Persisted, signal: AbortSignal, selectedReport?: AssistantPriorReport,
): AsyncGenerator<AssistantFrame> {
  const conversationId = input.conversationId ?? 'default';
  const clarification = 'برای تهیهٔ فایل، نام گزارش و کد یا بازهٔ آن را بفرستید تا همان گزارش را بخوانم.';
  try {
    const saved = selectedReport ?? await abortable(claim.store.previousReport?.(access.userId, conversationId, access.fingerprint)
      ?? Promise.resolve({ status: 'missing' } as const), signal);
    if (saved.status === 'unsupported') {
      await sameAccess(request, access, signal, true);
      await sameTaskAccess(access.userId, saved.requiredTaskIds, signal);
      await sameReportAccess(request, saved.evidence, signal);
      yield { type: 'delta', text: reportFileUnavailable };
      yield { type: 'done', mode: 'erp' };
      return;
    }
    if (saved.status !== 'ready') {
      const denied=saved.status==='denied_topics' ? sectionDenial(stillDeniedReportTopics(saved.topics,access.tools)) : '';
      yield { type: 'delta', text: saved.status === 'denied' ? assistantMessages.ACCESS_DENIED : denied||clarification };
      yield { type: 'done', mode: 'erp' };
      return;
    }
    await sameAccess(request, access, signal, true);
    await sameReportAccess(request, saved.evidence ?? [], signal);
    const current = new Request(request.url, { headers: request.headers, signal });
    const selected: AssistantFileFormat[] = [];
    let changed = false;
    const candidates: AssistantFileFormat[] = formats.length ? formats : ['xlsx','pdf'];
    for (const format of candidates) {
      try {
        await abortable(loadAssistantReport(current, saved.report.access, format), signal);
        selected.push(format);
      } catch (error) {
        if (!(error instanceof FinishedGoodsError) && !(error instanceof WorkspaceReportError)
          && !(error instanceof AssistantSensitiveReadError) && !(error instanceof OperationalReportError)
          && !(error instanceof AssistantGlobalReadError)) throw error;
        if (error.status === 403) continue;
        if (error.status === 401) throw new AssistantIssue('AUTH_REQUIRED');
        if (['SNAPSHOT_CHANGED', 'DATA_CHANGED'].includes(error.code)) changed = true;
        else throw new AssistantIssue('ERP_UNAVAILABLE');
      }
    }
    signal.throwIfAborted();
    if (changed) {
      yield { type: 'delta', text: assistantMessages.SNAPSHOT_CHANGED };
      yield { type: 'done', mode: 'erp' };
      return;
    }
    for (const id of saved.requiredTaskIds) claim.taskIds.add(id);
    const chooseFormat = !formats.length && selected.length > 1;
    claim.reports.push({ ...saved.report, formats: chooseFormat ? [] : selected },...(saved.evidence ?? []));
    await sameAccess(request, access, signal, true);
    await sameTaskAccess(access.userId, saved.requiredTaskIds, signal);
    await sameReportAccess(request, claim.reports, signal);
    if (!selected.length) {
      // Retain this reauthorized selector so a different permitted format can
      // still be requested immediately after an export-only denial.
      yield { type: 'delta', text: 'مجوز دریافت فایل برای همان گزارش در این حساب فعال نیست.' };
      yield { type: 'done', mode: 'erp' };
      return;
    }
    for (const source of saved.sources) yield { type: 'source', source };
    if (chooseFormat) {
      yield { type: 'delta', text: assistantChooseExportFormat };
      yield { type: 'done', mode: 'erp' };
      return;
    }
    const label = (format: AssistantFileFormat) => format === 'xlsx' ? 'اکسل' : 'PDF';
    const missing = formats.filter(format => !selected.includes(format));
    yield { type: 'delta', text: 'خروجی ' + selected.map(label).join(' و ') + ' همین گزارش آماده است.'
      + (missing.length ? ' مجوز دریافت ' + missing.map(label).join(' و ') + ' برای این حساب فعال نیست.' : '') };
    yield { type: 'done', mode: 'erp' };
  } catch (error) {
    if (!request.signal.aborted) yield errorFrame(errorCode(error));
  }
}

async function markFailed(claim: Persisted, code?:AssistantCode) {
  try {
    const canRepeatQuestion=code !== undefined && !claim.turn.attemptedRead && !claim.turn.context?.length && !claim.turn.previousReportAvailable
      && !claim.turn.previousHidden && !claim.taskIds.size && !claim.reports.length && !claim.subjects.size;
    await claim.store.fail(claim.owner, claim.requestId, code,canRepeatQuestion);
  } catch {
    // The storage's pending-turn expiry will resolve an interrupted write.
  }
}

async function* persistFrames(
  frames: AsyncGenerator<AssistantFrame>, claim: Persisted, request: Request, signal: AbortSignal,
): AsyncGenerator<AssistantFrame> {
  let answer = '';
  const sources = new Map<string, AssistantSource>();
  let saved = false;
  let failure:AssistantCode|undefined;
  try {
    for await (const frame of frames) {
      if (frame.type === 'error') {
        failure=frame.error.code;
        // The client may cancel as soon as it sees the terminal error.
        await markFailed(claim,failure);
        yield frame;
        return;
      }
      if (frame.type === 'source') sources.set(frame.source.href, frame.source);
      if (frame.type === 'delta') answer += frame.text;
      if (frame.type === 'done') {
        signal.throwIfAborted();
        saved = await claim.store.complete(claim.owner, claim.requestId, {
          answer, sources: [...sources.values()].slice(-12), requiredTaskIds: [...claim.taskIds],
          ...(frame.mode && { mode: frame.mode }),
          ...(claim.turn.isolatedDialogue && {isolatedDialogue:true}),
          ...(claim.subjects.size && { subjects:claim.subjects }),
          ...(claim.reports.length > 0 && { reports: claim.reports }),
        });
        if (!saved) throw new AssistantIssue('HISTORY_UNAVAILABLE');
        const artifacts = await abortable(assistantReportFiles(claim.requestId, claim.reports, assistantReportAccess(request)), signal);
        for (const artifact of artifacts) {
          signal.throwIfAborted();
          yield { type: 'artifact', artifact };
        }
      }
      yield frame;
    }
  } catch (error) {
    if (!signal.aborted) yield errorFrame('HISTORY_UNAVAILABLE');
    else if (!request.signal.aborted && errorCode(error) === 'TIMEOUT') yield errorFrame('TIMEOUT');
  } finally {
    if (!saved) await markFailed(claim, failure);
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
  source?: ErpAssistantProvider | ((userId: string) => Promise<ErpAssistantProvider | undefined>),
  usage?: AssistantUsage, responseTimeout = timeoutMs,
  history?: AssistantPersistence, timing: { providerIdle?: number; heartbeat?: number } = {},
) {
  return {
    async GET(request: Request) {
      if (source && usage) {
        try {
          const user = await requireSessionUser(request);
          if (!assistantAccountOpen(user.id)) return Response.json({ available: false }, { headers });
          const provider = typeof source === 'function' ? await source(user.id) : source;
          if (provider) return Response.json({ available: true, ...(history && { history: true }), ...(provider.identity && { provider: provider.identity }) }, { headers });
        } catch { /* unavailable for this session or scope */ }
      }
      return Response.json({ available: false }, { headers });
    },

    async POST(request: Request) {
      if (!source) return refusal('ASSISTANT_UNAVAILABLE');
      if (!usage) return refusal('ASSISTANT_COUNTER_UNAVAILABLE');
      if (request.headers.get('origin') !== new URL(request.url).origin) return refusal('ORIGIN_REQUIRED');
      const guard = apiKeyMutationGuard(request);
      if (guard) return refusal(guard.status === 415 ? 'JSON_REQUIRED' : 'ORIGIN_REQUIRED');
      if (new URL(request.url).search) return refusal('INVALID_ARGUMENTS');

      const disconnected = new AbortController();
      const signal = AbortSignal.any([request.signal, disconnected.signal, AbortSignal.timeout(responseTimeout)]);
      let claimed: Persisted | undefined;
      const taskIds = new Set<string>();
      const reports: AssistantSavedReport[] = [];
      try {
        const user = await abortable(requireSessionUser(request), signal);
        if (!assistantAccountOpen(user.id)) return refusal('ACCESS_DENIED');
        const provider = typeof source === 'function' ? await abortable(source(user.id),signal) : source;
        if (!provider) return refusal('ASSISTANT_UNAVAILABLE');
        const input = await readQuestion(request, signal);
        const followUp = assistantRequestsPreviousReport(input.question);
        const access = await abortable(authorize(user),signal);
        const formats = !history ? [] : assistantRequestedFormats(input.question);
        const turn: ProviderTurn = { question: input.question, mode: input.mode==='erp'?'erp':'auto', requiresScope:true, mayReadReport:true, formats };
        if (history) {
          if (!input.requestId) return refusal('INVALID_ARGUMENTS');
          const claimInput: ClaimInput = {
            ...input, requestId: input.requestId,
            mode:input.mode === 'erp' ? 'erp' : 'auto', accessFingerprint:access.fingerprint,
          };
          const begin = () => history.begin(access.userId, claimInput, request).catch(() => {
            throw new AssistantIssue('HISTORY_UNAVAILABLE');
          });
          let claim = await begin();
          // A stopped stream, reconnect, or quick follow-up can reach the same
          // conversation during the preceding turn's last writes. Only the
          // atomic claim can take the lease, and blocked attempts use no quota.
          for (const delay of [100, 200, 400, 800, 1000, 1000]) {
            if (claim.status !== 'in_progress') break;
            const pause = Promise.withResolvers<void>();
            const timer = setTimeout(pause.resolve, delay);
            try { await abortable(pause.promise, signal); }
            finally { clearTimeout(timer); }
            await sameAccess(request, access, signal, true);
            claim = await begin();
          }
          if (claim.status === 'replay') {
            await sameAccess(request, access, signal, claim.turn.mode === 'erp');
            return ndjson(replay(request, claim.turn, access, signal, claim.requiredTaskIds, input.mode === 'auto', claim.reports), disconnected);
          }
          if (claim.status !== 'claimed') return refusal(claimError(claim.status));
          turn.subjects=new Map();
          claimed = { turn, owner: access.userId, requestId: input.requestId, store: history, taskIds, reports, subjects:turn.subjects };
          signal.throwIfAborted();
          turn.context = priorContext(claim.history,input.question);
          turn.dialogue=claim.dialogue;
          if(history.previousDialogue){
            const load=history.previousDialogue;
            let prior:Promise<AssistantContextTurn|undefined>|undefined;
            turn.readDialogue=()=>prior??=load(access.userId,input.conversationId,access.fingerprint);
          }
          if(history.previousSubject){
            const load=history.previousSubject;
            turn.readSubject=()=>load(access.userId,input.conversationId,access.fingerprint,request);
          }
          turn.awaitingFormat=claim.awaitingFormat;
          // Only advertise recovery when this persistence adapter can reauthorize
          // and return a selector. A report cue alone must never trigger a retry.
          turn.previousReportAvailable=Boolean(turn.readSubject && claim.previousReportAvailable);
          turn.previousHidden=claim.previousHidden;
          turn.previousDeniedTopics=claim.previousDeniedTopics;
        }

        const persistence = claimed;
        if (followUp && !persistence) return refusal('HISTORY_UNAVAILABLE');
        if (persistence?.store.previousReport) {
          turn.exportPrevious = selected => previousReportFrames(request, input, access, selected, persistence, signal);
        }
        let formatChoice: AssistantPriorReport | undefined;
        if (persistence?.store.previousReport && assistantChoosesBothFormats(input.question)) {
          const saved = await abortable(persistence.store.previousReport(access.userId, input.conversationId ?? 'default', access.fingerprint), signal);
          if (saved.status === 'ready' && saved.awaitingFormat) formatChoice = saved;
        }
        const frames = formatChoice && persistence
          ? previousReportFrames(request, input, access, ['xlsx','pdf'], persistence, signal, formatChoice)
          : followUp && persistence
          ? previousReportFrames(request, input, access, formats, persistence, signal)
          : answerFrames(request, turn, access, provider, usage, signal, taskIds, reports, timing.providerIdle ?? providerIdleMs);
        return persistence
          ? ndjson(persistFrames(frames, persistence, request, signal), disconnected, () => markFailed(persistence), timing.heartbeat)
          : ndjson(frames, disconnected, undefined, timing.heartbeat);
      } catch (error) {
        if (claimed) await markFailed(claimed);
        return refusal(errorCode(error));
      }
    },
  };
}
