'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import {
  assistantFileMime, assistantMessages, assistantQuestionLimit, assistantResponseType,
  type AssistantArtifact, type AssistantCode, type AssistantFrame, type AssistantHistoryListing, type AssistantImageRef,
  type AssistantMode, type AssistantRequestMode, type AssistantSource,
} from '../lib/erp-assistant-protocol';

const time = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short',
});
const maxResponseBytes = 64 * 1024;
const maxImageBytes = 4 * 1024 * 1024;
const allowedImages = ['image/jpeg', 'image/png', 'image/webp'];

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
  'reports', 'shift-definitions', 'sterile-dispatch', 'tasks', 'tehran-payments', 'transfer', 'work-orders',
]);

function sourceLink(source: AssistantSource) {
  if (typeof source?.href !== 'string' || !source.href.startsWith('/?') || source.href.length > 480
    || source.href.includes('#') || !source.label || !Number.isFinite(Date.parse(source.readAt))) return false;
  const search = new URLSearchParams(source.href.slice(2));
  const keys = [...search.keys()];
  const view = search.get('view') ?? '';
  const only = (...allowed: string[]) => keys.length === allowed.length && allowed.every(key => search.getAll(key).length === 1);
  const month = /^(?:1[2-5]\d{2}|1600)\/(?:0[1-9]|1[0-2])$/.test(search.get('planningMonth') ?? '');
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

function imageLink(image: AssistantImageRef, endpoint: string) {
  return image.href.startsWith(endpoint + '/image?') && allowedImages.includes(image.contentType);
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

async function uploadImage(endpoint: string, file: File, requestId: string, signal: AbortSignal): Promise<AssistantImageRef> {
  const response = await fetch(endpoint + '/image', {
    method: 'POST', cache: 'no-store', credentials: 'same-origin', signal,
    headers: { 'Content-Type': file.type, 'Idempotency-Key': requestId },
    body: file,
  });
  const json = await response.json().catch(() => null);
  const image = json?.image;
  if (!response.ok || image?.id !== requestId || !imageLink(image, endpoint)) {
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

async function readHistory(
  endpoint: string, conversationId: string, signal: AbortSignal, cursor?: ['before' | 'conversationBefore', string],
) {
  const filters = new URLSearchParams({ conversationId });
  if (cursor) filters.set(...cursor);
  const response = await fetch(endpoint + '/history?' + filters, {
    cache: 'no-store', credentials: 'same-origin', signal,
  });
  const data = await response.json() as AssistantHistoryListing;
  if (!response.ok || data.conversationId !== conversationId
    || !Array.isArray(data.turns) || !Array.isArray(data.conversations)) {
    throw new Error(assistantMessages.HISTORY_UNAVAILABLE);
  }
  return data;
}

type Turn = {
  requestId: string;
  question: string;
  mode: AssistantMode | null;
  text: string;
  sources: AssistantSource[];
  artifacts: AssistantArtifact[];
  image: AssistantImageRef | null;
  status: 'waiting' | 'complete' | 'stopped' | 'error';
  message?: string;
};

function Answer({
  text, sources, mode, image, endpoint, artifacts = [], live = false,
}: {
  text: string; sources: AssistantSource[]; mode: AssistantMode | null;
  image: AssistantImageRef | null; endpoint: string; artifacts?: AssistantArtifact[]; live?: boolean;
}) {
  const downloads = artifacts.filter(artifact => fileLink(artifact, endpoint));
  return (
    <>
      {image && imageLink(image, endpoint) && <a className="erp-assistant-image-link" href={image.href} target="_blank" rel="noopener noreferrer">مشاهدهٔ تصویر</a>}
      {text && (
        <>
          {mode === 'chat' && <p className="erp-assistant-meta">پاسخ عمومی</p>}
          <p className="erp-assistant-chat-text" aria-live={live ? 'polite' : undefined}>{text}</p>
        </>
      )}
      {sources.filter(sourceLink).map(source => (
        <footer key={source.href} className="erp-assistant-source">
          <a href={source.href}>{source.label}</a>
          <time dateTime={source.readAt}>خوانده شد {time.format(new Date(source.readAt))}</time>
        </footer>
      ))}
      {downloads.length > 0 && <ReportDownloads files={downloads} />}
    </>
  );
}

function conversationLabel(id: string, lastAt: string) {
  if (id === 'default') return 'گفت‌وگوی اصلی';
  const parsed = Date.parse(lastAt);
  return Number.isFinite(parsed) ? 'گفت‌وگوی ' + time.format(new Date(parsed)) : 'گفت‌وگو';
}

export default function ErpAssistantConversation({ endpoint, historyEnabled }: { endpoint: string; historyEnabled: boolean }) {
  const [question, setQuestion] = useState('');
  const [conversationId, setConversationId] = useState('default');
  const [listing, setListing] = useState<AssistantHistoryListing | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [attachmentError, setAttachmentError] = useState('');
  const [turn, setTurn] = useState<Turn | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const followOutput = useRef(true);
  const active = useRef<AbortController | null>(null);
  const pagination = useRef<AbortController | null>(null);
  const retry = useRef<Submission | null>(null);
  const waiting = turn?.status === 'waiting';

  const clearSubmittedDraft = useCallback(({ prompt, file }: Submission) => {
    setQuestion(current => current.trim() === prompt.question ? '' : current);
    setAttachment(current => current === file ? null : current);
    const picker = fileInput.current;
    if (picker && picker.files?.[0] === file) picker.value = '';
  }, []);

  useEffect(() => {
    input.current?.focus();
    return () => { active.current?.abort(); pagination.current?.abort(); };
  }, []);

  useEffect(() => {
    if (!historyEnabled) return;
    const controller = new AbortController();
    async function initialPage() {
      try {
        const data = await readHistory(endpoint, conversationId, controller.signal);
        if (!controller.signal.aborted) {
          setListing(data);
          setHistoryError(false);
          const pending = retry.current;
          const saved = pending && data.turns.find(row => row.requestId === pending.prompt.requestId);
          if (!active.current && pending && saved && saved.status !== 'pending') {
            retry.current = null;
            if (saved.status === 'complete') clearSubmittedDraft(pending);
          }
          setTurn(current => {
            if (!current || current.status === 'waiting') return current;
            const recorded = data.turns.find(row => row.requestId === current.requestId);
            return recorded?.status === 'complete' ? null : current;
          });
        }
      } catch {
        if (!controller.signal.aborted) setHistoryError(true);
      }
    }
    void initialPage();
    return () => controller.abort();
  }, [clearSubmittedDraft, conversationId, endpoint, historyEnabled, refresh]);

  useEffect(() => {
    const area = transcript.current;
    if (area && followOutput.current) area.scrollTop = area.scrollHeight;
  }, [conversationId, listing?.turns.length, turn?.artifacts.length, turn?.sources.length, turn?.status, turn?.text]);

  function clearAttachment() {
    setAttachment(null);
    setAttachmentError('');
    if (fileInput.current) fileInput.current.value = '';
  }

  function chooseFile(file: File | null) {
    setAttachmentError('');
    if (!file) return;
    if (!allowedImages.includes(file.type) || !file.size || file.size > maxImageBytes) {
      clearAttachment();
      setAttachmentError('یک تصویر JPEG، PNG یا WebP تا ۴ مگابایت انتخاب کنید.');
      return;
    }
    setAttachment(file);
  }

  function stop() {
    active.current?.abort();
    active.current = null;
    setTurn(current => current && { ...current, text: '', sources: [], artifacts: [], status: 'stopped' });
    setRefresh(current => current + 1);
    input.current?.focus();
  }

  function selectConversation(id: string) {
    if (id === conversationId) return;
    active.current?.abort();
    active.current = null;
    retry.current = null;
    pagination.current?.abort();
    pagination.current = null;
    setLoadingMore(false);
    followOutput.current = true;
    setConversationId(id);
    setTurn(null);
    setQuestion('');
    setHistoryError(false);
    clearAttachment();
    input.current?.focus();
  }

  async function loadMore(kind: 'before' | 'conversationBefore', cursor: string) {
    if (pagination.current) return;
    const controller = new AbortController();
    pagination.current = controller;
    setLoadingMore(true);
    try {
      const data = await readHistory(endpoint, conversationId, controller.signal, [kind, cursor]);
      if (!controller.signal.aborted) setListing(previous => {
        if (!previous || previous.conversationId !== data.conversationId) return previous;
        if (kind === 'before') {
          const ids = new Set(previous.turns.map(saved => saved.requestId));
          return { ...previous, hasMore: data.hasMore, nextBefore: data.nextBefore,
            turns: [...data.turns.filter(saved => !ids.has(saved.requestId)), ...previous.turns] };
        }
        const ids = new Set(previous.conversations.map(saved => saved.id));
        return { ...previous, nextConversationBefore: data.nextConversationBefore,
          conversations: [...previous.conversations, ...data.conversations.filter(saved => !ids.has(saved.id))] };
      });
    } catch {
      if (!controller.signal.aborted) setHistoryError(true);
    } finally {
      if (pagination.current === controller) {
        pagination.current = null;
        setLoadingMore(false);
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if ((!text && !attachment) || active.current) return;
    const controller = new AbortController();
    const pending = retry.current;
    const sameInput = pending && pending.prompt.question === text
      && pending.prompt.conversationId === conversationId && pending.file === attachment;
    const requestId = sameInput ? pending.prompt.requestId : crypto.randomUUID();
    const prompt: Prompt = { question: text, mode: 'auto', requestId, conversationId };
    const submission = { prompt, file: attachment };
    retry.current = historyEnabled ? submission : null;
    active.current = controller;
    followOutput.current = true;
    setTurn({
      requestId, question: text || 'تصویر را توضیح بده.', mode: null,
      text: '', sources: [], artifacts: [], image: null, status: 'waiting',
    });
    try {
      if (attachment) {
        const image = await uploadImage(endpoint, attachment, requestId, controller.signal);
        prompt.imageId = image.id;
        if (!controller.signal.aborted) setTurn(current => current && { ...current, image });
      }
      const effectiveMode = await ask(endpoint, prompt, controller.signal, frame => {
        if (controller.signal.aborted) return;
        setTurn(current => {
          if (!current) return current;
          if (frame.type === 'delta') return { ...current, text: current.text + frame.text };
          if (frame.type === 'artifact') return { ...current, artifacts: [...current.artifacts.filter(file => file.href !== frame.artifact.href), frame.artifact] };
          return { ...current, mode: 'erp', sources: [...current.sources.filter(source => source.href !== frame.source.href), frame.source] };
        });
      });
      if (!controller.signal.aborted) {
        retry.current = null;
        setTurn(current => current && { ...current, status: 'complete', mode: effectiveMode ?? current.mode });
        clearSubmittedDraft(submission);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof RequestIssue && failure.settled) retry.current = null;
        setTurn(current => current && {
          ...current, text: '', sources: [], artifacts: [], status: 'error',
          message: failure instanceof RequestIssue ? failure.message : assistantMessages.ASSISTANT_UNAVAILABLE,
        });
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setRefresh(current => current + 1);
      }
    }
  }

  const conversations = listing?.conversations ?? [];
  const previousTurns = listing?.conversationId === conversationId
    ? listing.turns.filter(saved => saved.requestId !== turn?.requestId).slice().reverse() : [];

  return (
    <div className="erp-assistant-conversation">
      {historyEnabled && (
        <div className="erp-assistant-conversations">
          <label>گفت‌وگوها
            <select value={conversationId} onChange={event => selectConversation(event.target.value)}>
              <option value="default">گفت‌وگوی اصلی</option>
              {conversationId !== 'default' && !conversations.some(item => item.id === conversationId)
                && <option value={conversationId}>گفت‌وگوی تازه</option>}
              {conversations.filter(item => item.id !== 'default').map(item =>
                <option key={item.id} value={item.id}>{conversationLabel(item.id, item.lastAt)}</option>)}
            </select>
          </label>
          <button type="button" className="bpa-button bpa-button-secondary"
            onClick={() => selectConversation(crypto.randomUUID())}>گفت‌وگوی تازه</button>
        </div>
      )}
      {historyEnabled && listing?.nextConversationBefore && (
        <button type="button" className="bpa-button bpa-button-secondary erp-assistant-more" disabled={loadingMore}
          onClick={() => void loadMore('conversationBefore', listing.nextConversationBefore!)}>گفت‌وگوهای قدیمی‌تر</button>
      )}
      <div ref={transcript} className="erp-assistant-transcript" role="region" aria-label="پیام‌های گفتگو"
        onScroll={event => {
          const area = event.currentTarget;
          followOutput.current = area.scrollHeight - area.scrollTop - area.clientHeight < 48;
        }}>
        {historyError && <p className="erp-assistant-error" role="alert">{assistantMessages.HISTORY_UNAVAILABLE}</p>}
        {listing?.nextBefore && (
          <button type="button" className="bpa-button bpa-button-secondary erp-assistant-more" disabled={loadingMore}
            onClick={() => void loadMore('before', listing.nextBefore!)}>پیام‌های قدیمی‌تر</button>
        )}
        {!previousTurns.length && !turn && (
          <p className="erp-assistant-meta">سؤال خود را بپرسید یا تصویر بفرستید. برای گزارش‌های ERP می‌توانید اکسل یا PDF بخواهید.</p>
        )}
        {previousTurns.map(saved => (
          <article key={saved.requestId} className="erp-assistant-answer">
            <p className="erp-assistant-chat-question">{saved.question}</p>
            <Answer text={saved.answer ?? ''} sources={saved.sources} artifacts={saved.artifacts} image={saved.image} mode={saved.mode} endpoint={endpoint} />
            {saved.redacted && <p className="erp-assistant-meta">پاسخ با دسترسی فعلی قابل مشاهده نیست.</p>}
            {saved.status === 'pending' && <p role="status">پاسخ در حال آماده‌شدن است.</p>}
            {saved.status === 'failed' && <p className="erp-assistant-meta">پاسخ کامل نشد.</p>}
          </article>
        ))}
        {turn && (
          <section className="erp-assistant-answer" aria-label="پاسخ دستیار">
            <p className="erp-assistant-chat-question">{turn.question}</p>
            {waiting && !turn.text && <p role="status">در حال آماده‌کردن پاسخ</p>}
            <Answer text={turn.text} sources={turn.sources} artifacts={turn.artifacts} image={turn.image} mode={turn.mode} endpoint={endpoint} live={turn.status === 'complete'} />
            {turn.status === 'stopped' && <p role="status">دریافت پاسخ متوقف شد.</p>}
            {turn.status === 'error' && <p className="erp-assistant-error" role="alert">{turn.message}</p>}
          </section>
        )}
      </div>
      <form className="erp-assistant-form" onSubmit={submit}>
        <label>پیام
          <textarea ref={input} value={question} onChange={event => setQuestion(event.target.value)}
            placeholder="پیام خود را بنویسید…" rows={3} maxLength={assistantQuestionLimit} required={!attachment} />
        </label>
        <div className="erp-assistant-chat-actions">
          <button className="bpa-button bpa-button-primary" type="submit" disabled={waiting}>ارسال پرسش</button>
          {historyEnabled && (
            <>
              <input ref={fileInput} type="file" accept={allowedImages.join(',')} aria-label="انتخاب تصویر" hidden
                onChange={event => chooseFile(event.target.files?.[0] ?? null)} />
              <button className="bpa-button bpa-button-secondary" type="button" disabled={waiting}
                onClick={() => fileInput.current?.click()}>افزودن تصویر</button>
            </>
          )}
          {waiting && <button className="bpa-button bpa-button-secondary" type="button" onClick={stop}>توقف پاسخ</button>}
        </div>
        <p className="erp-assistant-meta erp-assistant-disclosure">پیام، تصویر انتخابی و اطلاعات مجاز لازم برای پاسخ به OpenAI فرستاده می‌شوند.</p>
        {attachment && (
          <div className="erp-assistant-selected-image">
            <span>{attachment.name}</span>
            <button type="button" className="bpa-button bpa-button-secondary" disabled={waiting}
              onClick={clearAttachment}>حذف تصویر</button>
          </div>
        )}
        {attachmentError && <p className="erp-assistant-error" role="alert">{attachmentError}</p>}
      </form>
    </div>
  );
}
