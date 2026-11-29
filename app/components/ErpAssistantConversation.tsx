'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import ErpAssistantIcon from './ErpAssistantIcon';
import { assistantAttachmentAccept, assistantAttachmentLimit, assistantAttachmentMime, isAssistantImageMime } from '../lib/erp-assistant-attachment';
import {
  assistantFileMime, assistantMessages, assistantQuestionLimit, assistantResponseType,
  type AssistantArtifact, type AssistantCode, type AssistantFrame, type AssistantHistoryListing, type AssistantImageRef,
  type AssistantMode, type AssistantRequestMode, type AssistantSource,
} from '../lib/erp-assistant-protocol';

const time = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short',
});
const maxResponseBytes = 64 * 1024;

type Prompt = { question: string; mode: AssistantRequestMode; requestId: string; conversationId: string; imageId?: string };

type Submission = { prompt: Prompt; file: File | null };

class RequestIssue extends Error {
  constructor(code: AssistantCode, readonly settled = false) {
    super(assistantMessages[code]);
  }
}

function requestError(error: { code?: unknown } | undefined, fallback: AssistantCode = 'ASSISTANT_UNAVAILABLE') {
  const code = error?.code;
  if (typeof code !== 'string' || !Object.hasOwn(assistantMessages, code)) return new RequestIssue(fallback);
  return new RequestIssue(code as AssistantCode, code !== 'TURN_IN_PROGRESS' && code !== 'HISTORY_UNAVAILABLE');
}

const assistantSourceViews = new Set([
  'admin', 'backup', 'bom', 'chat', 'cleanroom-requests', 'consumption-variance', 'daily-reports', 'dashboard', 'forms',
  'injection-materials', 'injection-plan', 'inventory-counts', 'leave', 'lot-traceability', 'master-definitions',
  'module', 'monthly-closing', 'nonconformities', 'org-chart', 'packaging', 'payroll', 'qc-inspections',
  'shift-definitions', 'sterile-dispatch', 'tasks', 'tehran-payments', 'transfer', 'work-orders',
]);

function sourceLink(source: AssistantSource) {
  if (typeof source?.href !== 'string' || !source.href.startsWith('/?') || source.href.length > 480
    || source.href.includes('#') || !source.label || !Number.isFinite(Date.parse(source.readAt))) return false;
  const search = new URLSearchParams(source.href.slice(2));
  const keys = [...search.keys()];
  const view = search.get('view') ?? '';
  const only = (...allowed: string[]) => keys.length === allowed.length && allowed.every(key => search.getAll(key).length === 1);
  const month = /^(?:1[2-5]\d{2}|1600)\/(?:0[1-9]|1[0-2])$/.test(search.get('planningMonth') ?? '');
  if (view === 'reports') return only('view') || (only('view', 'report') && search.get('report') === 'tehran');
  if (assistantSourceViews.has(view)) return only('view');
  if (view === 'plan') return only('view') || (month && only('view', 'planningMonth'));
  if (view === 'material-needs') return only('view') || (search.get('planning') === 'suggestion'
    && (only('view', 'planning') || (month && only('view', 'planning', 'planningMonth'))));
  if (view === 'purchase') return only('view') || (only('view', 'purchase') && search.get('purchase') === 'requests');
  if (view === 'finance') return only('view', 'finance') && ['ledger', 'tehran'].includes(search.get('finance') ?? '');
  if (view !== 'warehouse') return false;
  const section = search.get('section') ?? '';
  return (only('view', 'section') && ['stock','catalog','history'].includes(section))
    || (section === 'stock' && only('view','section','stockWarehouse','stockQuery')
      && /^[\p{L}\p{N}_.:-]{1,120}$/u.test(search.get('stockWarehouse') ?? '')
      && /^[a-z0-9][a-z0-9_.-]{0,63}$/i.test(search.get('stockQuery') ?? ''));
}

function attachmentLink(file: AssistantImageRef, endpoint: string) {
  return typeof file.href === 'string' && file.href.startsWith(endpoint + '/image?')
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(file.id)
    && file.href === endpoint + '/image?imageId=' + file.id;
}

function fileLink(artifact: AssistantArtifact, endpoint: string) {
  if (!artifact || (artifact.format !== 'xlsx' && artifact.format !== 'pdf') || typeof artifact.filename !== 'string'
    || typeof artifact.href !== 'string' || !artifact.href.startsWith(endpoint + '/export?')) return false;
  const query = new URLSearchParams(artifact.href.slice((endpoint + '/export?').length));
  return [...query.keys()].length === 3 && query.get('format') === artifact.format
    && /^(?:0|1)$/.test(query.get('report') ?? '')
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(query.get('turn') ?? '')
    && /^[\p{L}\p{N}\p{M} _.\u200c-]{1,125}$/u.test(artifact.filename) && artifact.filename.endsWith('.' + artifact.format);
}

function ReportDownloads({ files }: { files: AssistantArtifact[] }) {
  const [error,setError] = useState('');
  const [waiting,setWaiting] = useState(false);
  const pending = useRef(false);

  async function save(event: MouseEvent<HTMLAnchorElement>, file: AssistantArtifact) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setError('');
    setWaiting(true);
    try {
      const appWindow = window as Window & { BpaNativePush?: unknown; BpaSaveFile?: unknown };
      const native = Boolean(appWindow.BpaNativePush || appWindow.BpaSaveFile || /\bwv\b/.test(navigator.userAgent));
      const response = await fetch(file.href,{
        method:native?'HEAD':'GET', credentials:'same-origin', cache:'no-store', redirect:'error',
      });
      if (!response.ok) {
        const code = native ? response.headers.get('X-BPA-Assistant-Error')
          : (await response.json().catch(()=>null))?.error?.code;
        throw requestError({code},'ARTIFACT_NOT_FOUND');
      }
      if (!native && response.headers.get('content-type')?.split(';',1)[0] !== assistantFileMime[file.format]) {
        throw new RequestIssue('ARTIFACT_NOT_FOUND');
      }
      const fileUrl = native ? file.href : URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = fileUrl;
      link.download = file.filename;
      document.body.append(link);
      try { link.click(); }
      finally {
        link.remove();
        if (!native) window.setTimeout(()=>URL.revokeObjectURL(fileUrl),1000);
      }
    } catch (failure) {
      setError(failure instanceof RequestIssue ? failure.message : assistantMessages.ARTIFACT_NOT_FOUND);
    } finally {
      pending.current = false;
      setWaiting(false);
    }
  }

  return <div className="erp-assistant-artifacts" role="group" aria-label="فایل‌های گزارش">
    {files.map(file => (
      <a key={file.href} className="bpa-button bpa-button-secondary" href={file.href} download={file.filename}
        title={file.filename} aria-disabled={waiting} onClick={event=>void save(event,file)}>
        {file.format === 'xlsx' ? 'دریافت اکسل' : 'دریافت PDF'}
      </a>
    ))}
    {waiting && <span className="erp-assistant-meta" role="status">در حال آماده‌کردن فایل</span>}
    {error && <p className="erp-assistant-error" role="alert">{error}</p>}
  </div>;
}

async function uploadAttachment(endpoint: string, file: File, requestId: string, signal: AbortSignal): Promise<AssistantImageRef> {
  const contentType = assistantAttachmentMime(file.name);
  if (!contentType) throw new RequestIssue('IMAGE_FORMAT');
  const response = await fetch(endpoint + '/image', {
    method: 'POST', cache: 'no-store', credentials: 'same-origin', signal,
    headers: { 'Content-Type': contentType, 'Idempotency-Key': requestId, 'X-BPA-Assistant-Filename': encodeURIComponent(file.name) },
    body: file,
  });
  const json = await response.json().catch(() => null);
  const image = json?.image;
  if (!response.ok || image?.id !== requestId || !attachmentLink(image, endpoint)) {
    throw requestError(json?.error, 'INVALID_IMAGE');
  }
  return image;
}

async function ask(
  endpoint: string, prompt: Prompt, signal: AbortSignal,
  publish: (frame: Extract<AssistantFrame, { type: 'source' | 'delta' | 'artifact' }>) => void,
) {
  const response = await fetch(endpoint, {
    method: 'POST', cache: 'no-store', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(prompt), signal,
  });
  if (!response.ok) {
    const failed = await response.json().catch(() => null);
    throw requestError(failed?.error);
  }
  if (!response.body || !response.headers.get('content-type')?.startsWith(assistantResponseType)) {
    throw new Error(assistantMessages.ASSISTANT_UNAVAILABLE);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  let received = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) throw new Error(assistantMessages.ASSISTANT_UNAVAILABLE);
      received += item.value.byteLength;
      if (received > maxResponseBytes) throw new Error(assistantMessages.ASSISTANT_UNAVAILABLE);
      const lines = (buffered + decoder.decode(item.value, { stream: true })).split('\n');
      buffered = lines.pop() || '';
      for (const line of lines) {
        if (!line) continue;
        const frame = JSON.parse(line) as AssistantFrame;
        if (frame.type === 'done') return frame.mode === 'chat' || frame.mode === 'erp' ? frame.mode : null;
        if (frame.type === 'error') throw requestError(frame.error);
        if (frame.type === 'delta' && typeof frame.text === 'string') publish(frame);
        if (frame.type === 'source' && sourceLink(frame.source)) publish(frame);
        if (frame.type === 'artifact' && fileLink(frame.artifact, endpoint)) publish(frame);
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function readHistory(endpoint: string, signal: AbortSignal, before?: string) {
  const query = before ? '?' + new URLSearchParams({ before }) : '';
  const response = await fetch(endpoint + '/history' + query, {
    cache: 'no-store', credentials: 'same-origin', signal,
  });
  const data = await response.json() as AssistantHistoryListing;
  if (!response.ok || !Array.isArray(data.turns)) {
    throw new Error(assistantMessages.HISTORY_UNAVAILABLE);
  }
  return data;
}

type Turn = {
  id: string;
  submission: Submission;
  previousRequests: string[];
  reuseRequest: boolean;
  mode: AssistantMode | null;
  text: string;
  sources: AssistantSource[];
  artifacts: AssistantArtifact[];
  image: AssistantImageRef | null;
  uploading: boolean;
  status: 'waiting' | 'complete' | 'stopped' | 'error';
  message?: string;
};

function Attachment({ file, filename, endpoint }: { file: AssistantImageRef | null; filename?: string; endpoint: string }) {
  if (file && attachmentLink(file, endpoint)) {
    const image = isAssistantImageMime(file.contentType);
    return <a className="erp-assistant-attachment" href={file.href} target="_blank" rel="noopener noreferrer">
      {image ? 'مشاهدهٔ تصویر' : <bdi>{file.filename || filename || 'دریافت فایل پیوست'}</bdi>}
    </a>;
  }
  return filename ? <span className="erp-assistant-attachment"><bdi>{filename}</bdi></span> : null;
}

function Answer({
  text, sources, mode, endpoint, artifacts = [], live = false,
}: {
  text: string; sources: AssistantSource[]; mode: AssistantMode | null;
  endpoint: string; artifacts?: AssistantArtifact[]; live?: boolean;
}) {
  const downloads = artifacts.filter(artifact => fileLink(artifact, endpoint));
  const links = sources.filter(sourceLink);
  return (
    <>
      {text && (
        <>
          {mode === 'chat' && <p className="erp-assistant-meta">پاسخ عمومی</p>}
          <p className="erp-assistant-chat-text" aria-live={live ? 'polite' : undefined}>{text}</p>
        </>
      )}
      {links.length > 0 && <footer className="erp-assistant-sources" aria-label="منابع پاسخ">
        <p className="erp-assistant-meta">منابع پاسخ</p>
        {links.map(source => <div key={source.href} className="erp-assistant-source">
          <a href={source.href}>{source.label}</a>
          <time dateTime={source.readAt}>{time.format(new Date(source.readAt))}</time>
        </div>)}
      </footer>}
      {downloads.length > 0 && <ReportDownloads files={downloads} />}
    </>
  );
}

export default function ErpAssistantConversation({ endpoint, historyEnabled }: { endpoint: string; historyEnabled: boolean }) {
  const composeErrorId = useId();
  const [question, setQuestion] = useState('');
  const [listing, setListing] = useState<AssistantHistoryListing | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [composeError, setComposeError] = useState('');
  const [localTurns, setLocalTurns] = useState<Turn[]>([]);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const followOutput = useRef(true);
  const beforePrepend = useRef<{ top: number; height: number } | null>(null);
  const active = useRef<{ id: string; controller: AbortController } | null>(null);
  const pagination = useRef<AbortController | null>(null);
  const waiting = localTurns.some(item => item.status === 'waiting');

  useEffect(() => {
    input.current?.focus();
    const area = transcript.current;
    const size = area && new ResizeObserver(() => {
      if (followOutput.current) area.scrollTop = area.scrollHeight;
    });
    if (area) size?.observe(area);
    return () => {
      size?.disconnect();
      active.current?.controller.abort();
      pagination.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!historyEnabled) return;
    const controller = new AbortController();
    async function initialPage() {
      try {
        const data = await readHistory(endpoint, controller.signal);
        if (!controller.signal.aborted) {
          setListing(data);
          setHistoryError(false);
          const savedStatus = new Map(data.turns.map(row => [row.requestId, row.status]));
          setLocalTurns(current => current.flatMap(item => {
            if (item.status === 'waiting') return [item];
            const status = savedStatus.get(item.submission.prompt.requestId);
            if (status === 'complete') {
              // Keep only the keys needed to group retries at the position of the original message.
              return item.previousRequests.length ? [{ ...item, status: 'complete', reuseRequest: false,
                submission: { ...item.submission, file: null }, image: null, text: '', sources: [], artifacts: [] }] : [];
            }
            return [status === 'failed' && item.reuseRequest ? { ...item, reuseRequest: false } : item];
          }));
        }
      } catch {
        if (!controller.signal.aborted) setHistoryError(true);
      }
    }
    void initialPage();
    return () => controller.abort();
  }, [endpoint, historyEnabled, refresh]);

  useLayoutEffect(() => {
    const area = transcript.current;
    if (!area) return;
    const prepend = beforePrepend.current;
    beforePrepend.current = null;
    if (prepend) area.scrollTop = prepend.top + area.scrollHeight - prepend.height;
    else if (followOutput.current) area.scrollTop = area.scrollHeight;
  }, [historyError, listing, localTurns]);

  function clearAttachment() {
    setAttachment(null);
    setComposeError('');
    if (fileInput.current) fileInput.current.value = '';
  }

  function chooseFile(file: File | null) {
    setComposeError('');
    if (!file) return;
    const contentType = assistantAttachmentMime(file.name);
    if (!contentType || !file.size || file.size > assistantAttachmentLimit) {
      clearAttachment();
      setComposeError(!contentType
        ? 'فرمت فایل پشتیبانی نمی‌شود. یک تصویر، سند، صفحه‌گسترده، ارائه یا فایل متنی انتخاب کنید.'
        : !file.size ? 'فایل انتخاب‌شده خالی است.' : 'حجم فایل باید حداکثر ۴ مگابایت باشد.');
      return;
    }
    setAttachment(file);
  }

  function updateTurn(id: string, update: (current: Turn) => Turn) {
    setLocalTurns(current => current.map(item => item.id === id ? update(item) : item));
  }

  function stop() {
    const request = active.current;
    if (!request) return;
    request.controller.abort();
    active.current = null;
    updateTurn(request.id, current => ({ ...current, text: '', sources: [], artifacts: [], status: 'stopped' }));
    setRefresh(current => current + 1);
    input.current?.focus();
  }

  async function loadMore(cursor: string) {
    if (pagination.current) return;
    const controller = new AbortController();
    pagination.current = controller;
    setLoadingMore(true);
    try {
      const data = await readHistory(endpoint, controller.signal, cursor);
      if (!controller.signal.aborted) {
        const area = transcript.current;
        if (area) beforePrepend.current = { top: area.scrollTop, height: area.scrollHeight };
        setHistoryError(false);
        setListing(previous => {
          if (!previous || previous.nextBefore !== cursor) return previous;
          const ids = new Set(previous.turns.map(saved => saved.requestId));
          return { ...previous, hasMore: data.hasMore, nextBefore: data.nextBefore,
            turns: [...data.turns.filter(saved => !ids.has(saved.requestId)), ...previous.turns] };
        });
      }
    } catch {
      if (!controller.signal.aborted) setHistoryError(true);
    } finally {
      if (pagination.current === controller) {
        pagination.current = null;
        setLoadingMore(false);
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (active.current) return;
    if (!text && !attachment) {
      setComposeError(historyEnabled ? 'پیام خود را بنویسید یا یک فایل اضافه کنید.' : 'پیام خود را بنویسید.');
      input.current?.focus({ preventScroll: true });
      return;
    }
    const contentType = attachment && assistantAttachmentMime(attachment.name);
    const displayQuestion = text || (contentType && isAssistantImageMime(contentType) ? 'تصویر را توضیح بده.' : 'این فایل را بررسی کن.');
    const prompt: Prompt = { question: displayQuestion, mode: 'auto', requestId: crypto.randomUUID(), conversationId: 'default' };
    const submission = { prompt, file: attachment };
    setQuestion('');
    clearAttachment();
    input.current?.focus({ preventScroll: true });
    followOutput.current = true;
    void run(submission);
  }

  function retry(item: Turn) {
    if (active.current) return;
    const { prompt, file } = item.submission;
    const next = item.reuseRequest ? prompt : {
      question: prompt.question, mode: prompt.mode, conversationId: prompt.conversationId, requestId: crypto.randomUUID(),
    };
    void run({ prompt: next, file }, item);
  }

  async function run(submission: Submission, previous?: Turn) {
    const { prompt, file } = submission;
    const { requestId } = prompt;
    const id = previous?.id ?? requestId;
    const previousRequests = previous
      ? [...previous.previousRequests, ...(requestId === previous.submission.prompt.requestId ? [] : [previous.submission.prompt.requestId])]
      : [];
    const controller = new AbortController();
    const request = { id, controller };
    active.current = request;
    const turn: Turn = {
      id, submission, previousRequests, reuseRequest: true, mode: null, text: '', sources: [], artifacts: [],
      image: prompt.imageId ? previous?.image ?? null : null, uploading: Boolean(file && !prompt.imageId), status: 'waiting',
    };
    if (previous) updateTurn(id, () => turn);
    else setLocalTurns(current => [...current, turn]);
    try {
      let sentPrompt = prompt;
      if (file && !prompt.imageId) {
        const image = await uploadAttachment(endpoint, file, requestId, controller.signal);
        controller.signal.throwIfAborted();
        sentPrompt = { ...prompt, imageId: image.id };
        updateTurn(id, current => ({ ...current, image, uploading: false, submission: { prompt: sentPrompt, file } }));
      }
      const effectiveMode = await ask(endpoint, sentPrompt, controller.signal, frame => {
        if (controller.signal.aborted) return;
        updateTurn(id, current => {
          if (frame.type === 'delta') return { ...current, text: current.text + frame.text };
          if (frame.type === 'artifact') return { ...current, artifacts: [...current.artifacts.filter(file => file.href !== frame.artifact.href), frame.artifact] };
          return { ...current, mode: 'erp', sources: [...current.sources.filter(source => source.href !== frame.source.href), frame.source] };
        });
      });
      if (!controller.signal.aborted) {
        updateTurn(id, current => ({ ...current, status: 'complete', mode: effectiveMode ?? current.mode,
          submission: { prompt: sentPrompt, file: null } }));
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        updateTurn(id, current => ({
          ...current, text: '', sources: [], artifacts: [], status: 'error',
          reuseRequest: !(failure instanceof RequestIssue && failure.settled),
          message: failure instanceof RequestIssue ? failure.message : assistantMessages.ASSISTANT_UNAVAILABLE,
        }));
      }
    } finally {
      if (active.current === request) {
        active.current = null;
        setRefresh(current => current + 1);
      }
    }
  }

  const savedTurns = listing?.turns ?? [];
  const savedById = new Map(savedTurns.map(item => [item.requestId, item]));
  const localByAttempt = new Map(localTurns.flatMap(item =>
    [...item.previousRequests, item.submission.prompt.requestId].map(id => [id, item] as const)));
  const rendered = new Set<string>();
  const olderCursor = listing?.nextBefore;

  function renderLocal(item: Turn) {
    return (
      <section key={item.id} className="erp-assistant-answer" aria-label="پاسخ دستیار">
        <div className="erp-assistant-chat-question">
          <p>{item.submission.prompt.question}</p>
          <Attachment file={item.image} filename={item.submission.file?.name} endpoint={endpoint} />
        </div>
        <div className="erp-assistant-reply">
          <Answer text={item.text} sources={item.sources} artifacts={item.artifacts} mode={item.mode} endpoint={endpoint} live={item.status === 'complete'} />
          {item.status === 'waiting' && <p className="erp-assistant-progress" role="status">
            <span className="erp-assistant-progress-dot" aria-hidden="true" />
            {item.uploading ? 'در حال فرستادن فایل…' : item.text ? 'در حال تکمیل پاسخ…'
              : item.sources.length ? 'منابع پیدا شدند. پاسخ در حال آماده‌شدن است…' : 'در حال بررسی درخواست…'}
          </p>}
          {item.status === 'stopped' && <p role="status">دریافت پاسخ متوقف شد.</p>}
          {item.status === 'error' && <p className="erp-assistant-error" role="alert">{item.message}</p>}
          {(item.status === 'error' || item.status === 'stopped') && (
            <button type="button" className="bpa-button bpa-button-secondary erp-assistant-retry" disabled={waiting}
              onClick={() => retry(item)}>تلاش دوباره</button>
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="erp-assistant-conversation">
      <div ref={transcript} className="erp-assistant-transcript" role="region" aria-label="پیام‌های گفتگو"
        onScroll={event => {
          const area = event.currentTarget;
          followOutput.current = area.scrollHeight - area.scrollTop - area.clientHeight < 48;
        }}>
        {olderCursor && (
          <button type="button" className="bpa-button bpa-button-secondary erp-assistant-more" disabled={loadingMore}
            onClick={() => void loadMore(olderCursor)}>پیام‌های قدیمی‌تر</button>
        )}
        {!savedTurns.length && !localTurns.length && (
          <div className="erp-assistant-empty">
            <span className="erp-assistant-symbol"><ErpAssistantIcon name="sparkles" /></span>
            <h3>چه چیزی را بررسی کنیم؟</h3>
            <p>{historyEnabled ? 'دربارهٔ ERP بپرسید یا فایلی برای بررسی بفرستید.' : 'سؤال خود را بنویسید.'}</p>
          </div>
        )}
        {savedTurns.map(row => {
          const local = localByAttempt.get(row.requestId);
          if (local && rendered.has(local.id)) return null;
          if (local) rendered.add(local.id);
          const saved = local ? savedById.get(local.submission.prompt.requestId) : row;
          if (local && (local.status === 'waiting' || !saved || saved.status !== 'complete')) return renderLocal(local);
          if (!saved) return null;
          return (
            <article key={local?.id ?? saved.requestId} className="erp-assistant-answer">
              <div className="erp-assistant-chat-question">
                <p>{saved.question}</p>
                <Attachment file={saved.image} endpoint={endpoint} />
              </div>
              <div className="erp-assistant-reply">
                <Answer text={saved.answer ?? ''} sources={saved.sources} artifacts={saved.artifacts} mode={saved.mode} endpoint={endpoint} />
                {saved.redacted && <p className="erp-assistant-meta">پاسخ با دسترسی فعلی قابل مشاهده نیست.</p>}
                {saved.status === 'pending' && <p role="status">پاسخ در حال آماده‌شدن است.</p>}
                {saved.status === 'failed' && <p className="erp-assistant-meta">پاسخ کامل نشد.</p>}
              </div>
            </article>
          );
        })}
        {localTurns.filter(item => !rendered.has(item.id)).map(renderLocal)}
        {historyError && <p className="erp-assistant-error" role="alert">{assistantMessages.HISTORY_UNAVAILABLE}</p>}
      </div>
      <form className="erp-assistant-form erp-assistant-composer" onSubmit={submit}>
        <div className="erp-assistant-compose-box">
          <textarea ref={input} value={question} onChange={event => {
            setQuestion(event.target.value);
            if (composeError) setComposeError('');
          }} onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            if (!event.repeat) event.currentTarget.form?.requestSubmit();
          }} aria-label="پیام" placeholder="پیام خود را بنویسید…" rows={2} maxLength={assistantQuestionLimit} enterKeyHint="send"
            aria-describedby={composeError ? composeErrorId : undefined} />
          {attachment && <div className="erp-assistant-selected-file">
              <ErpAssistantIcon name="attach" /><bdi>{attachment.name}</bdi>
              <button type="button" className="bpa-button erp-assistant-icon-button" aria-label="حذف فایل" title="حذف فایل"
                onClick={clearAttachment}><ErpAssistantIcon name="close" /></button>
            </div>}
          <div className="erp-assistant-chat-actions">
            {historyEnabled && <>
              <input ref={fileInput} type="file" accept={assistantAttachmentAccept} aria-label="انتخاب فایل" hidden
                onChange={event => chooseFile(event.target.files?.[0] ?? null)} />
              <button className="bpa-button erp-assistant-icon-button" type="button" aria-label="افزودن فایل" title="افزودن فایل"
                onClick={() => fileInput.current?.click()}><ErpAssistantIcon name="attach" /></button>
            </>}
            <p className="erp-assistant-key-hint"><span>ارسال <kbd dir="ltr">Enter</kbd></span>
              <span>سطر تازه <kbd dir="ltr">Shift + Enter</kbd></span></p>
            {waiting
              ? <button key="stop" className="bpa-button bpa-button-secondary erp-assistant-send" type="button" aria-label="توقف پاسخ" title="توقف پاسخ" onClick={stop}>
                  <ErpAssistantIcon name="stop" /> توقف
                </button>
              : <button key="send" className="bpa-button bpa-button-primary erp-assistant-send" type="submit" aria-label="ارسال پرسش" title="ارسال پرسش">
                  <ErpAssistantIcon name="send" /> ارسال
                </button>}
          </div>
        </div>
        {composeError && <p id={composeErrorId} className="erp-assistant-error" role="alert">{composeError}</p>}
        <p className="erp-assistant-meta erp-assistant-disclosure">پیام، فایل انتخابی و اطلاعات مجاز لازم برای پاسخ به <bdi dir="ltr">OpenAI</bdi> فرستاده می‌شوند.</p>
      </form>
    </div>
  );
}
