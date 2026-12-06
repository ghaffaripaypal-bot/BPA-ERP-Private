import { priorReportTopics } from './erp-assistant-coverage';
import { purchaseInboxHref } from './erp-assistant-purchase-evidence';
import { readerSubject, type SubjectIndex } from './erp-assistant-subject';
import { assistantChooseExportFormat, assistantReferencesPreviousSubject, assistantRequestedFormats, assistantRequestsPreviousReport } from './erp-assistant-intent';
import { assistantMessages, assistantQuestionLimit, assistantReportLimit, type AssistantArtifact, type AssistantCode, type AssistantFileFormat, type AssistantMode as Mode,
  type AssistantRequestMode, type AssistantSource, type AssistantStoredTurn } from '../lib/erp-assistant-protocol';
import { getRuntimeD1 } from '../../db/runtime-schema';
import { assistantImageRef } from './erp-assistant-images';
import type { AssistantAttachmentMime } from '../lib/erp-assistant-attachment';
import { AssistantPrivateIssue, assistantUuid, conversationKey } from './erp-assistant-private-http';
import { assistantPriorDownload, assistantReportAccess, assistantReportFiles, assistantSavedReport, supportsAssistantReportFile, type AssistantReportAccessCheck,
  type AssistantSavedReport } from './erp-assistant-artifacts';

export type AssistantTurn = AssistantStoredTurn;
type TurnRow = Omit<AssistantTurn, 'sources' | 'image' | 'redacted' | 'artifacts'> & {
  imageId: string | null; contentType: AssistantAttachmentMime | null; filename: string | null;
  sources: string; accessFingerprint: string | null; requiredTaskIds: string;
};
export type AssistantPreviousTurn = { question: string; answer: string; mode: Mode; hadImage: boolean; hasSources: boolean; selector?: string };
export type AssistantPriorReport = { status: 'ready'; awaitingFormat?:true; report: AssistantSavedReport; evidence?: AssistantSavedReport[]; sources: AssistantSource[]; requiredTaskIds: string[] }
  | { status: 'unsupported'; evidence: AssistantSavedReport[]; requiredTaskIds: string[] }
  | { status: 'missing' | 'denied' } | {status:'denied_topics';topics:string[]};
export type AssistantBegin =
  | { status: 'claimed'; history: AssistantPreviousTurn[]; dialogue?: {question:string; answer:string}[]; awaitingFormat?:true; previousReportAvailable?:true; previousHidden?:true; previousDeniedTopics?:string[] }
  | { status: 'replay'; turn: AssistantTurn; requiredTaskIds: string[]; reports?: AssistantSavedReport[] }
  | { status: 'in_progress' | 'conflict' | 'image_not_found' | 'failed' | 'access_changed' | 'turn_limit' };

const historySize = 40;
export const assistantReadBudget = assistantReportLimit;
const maximumEvidence = 17;
const maximumSources = maximumEvidence - assistantReadBudget;
const conversationSize = 20;
const leaseSeconds = 180;
const freshTurnLimit = 36;
const lastDay = "strftime('%Y-%m-%dT%H:%M:%fZ','now','-24 hours')";
const now = "(unixepoch('now'))";
const readTurn = `SELECT t.request_id AS requestId,t.conversation_id AS conversationId,t.mode,t.question,t.answer,t.access_fingerprint AS accessFingerprint,t.required_task_ids AS requiredTaskIds,
  CASE WHEN t.status='pending' AND t.lease_until<=${now} THEN 'failed' ELSE t.status END AS status,
  t.created_at AS createdAt,t.sources,COALESCE(t.image_id,d.document_id) AS imageId,
  COALESCE(i.content_type,d.content_type) AS contentType,d.filename
  FROM erp_assistant_turns t LEFT JOIN erp_assistant_images i ON i.owner_user_id=t.owner_user_id AND i.image_id=t.image_id AND i.status='ready'
  LEFT JOIN erp_assistant_document_turns l ON l.owner_user_id=t.owner_user_id AND l.request_id=t.request_id
  LEFT JOIN erp_assistant_documents d ON d.owner_user_id=l.owner_user_id AND d.document_id=l.request_id AND d.status='ready'`;

function sourceRows(value: unknown): AssistantSource[] {
  if (!Array.isArray(value) || value.length > maximumSources) throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
  return value.map(row => {
    if (!row || typeof row !== 'object' || typeof row.label !== 'string' || !row.label.trim() || row.label.length > 160 ||
        typeof row.href !== 'string' || !row.href.startsWith('/?') || row.href.length > 480 ||
        typeof row.readAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.readAt) ||
        !Number.isFinite(Date.parse(row.readAt))) throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
    return { label: row.label, href: row.href, readAt: row.readAt };
  });
}

// Mark only answers known to have been composed independently of ERP evidence.
const isolatedDialogueEvidence = JSON.stringify([{kind:'isolated-dialogue',version:1}]);

export const incompleteReportNotice = 'بخشی از بررسی باقی ماند و پاسخ کامل این پرسش هنوز از داده‌های ERP تأیید نشده است.';
export const reportFileUnavailable = 'خروجی فایل برای این گزارش هنوز در دستیار در دسترس نیست.';
const safePublicReplies = new Set<string>([...Object.values(assistantMessages), assistantChooseExportFormat,
  'کدام گزارش را می‌گویید؟', 'برای تهیهٔ گزارش موجودی، نام یا کد دقیق کالا را بفرستید. اگر انبار یا بازهٔ مشخصی مدنظر است، آن را هم بنویسید.',
  'برای خواندن این گزارش، نام بخش و کد، تاریخ یا بازهٔ موردنظر را مشخص کنید.']);

// Only server-generated outcomes or explicitly isolated dialogue may enter a model's
// conversation. Never replay a failed request, partial stream, old report or attachment.
function conversationDialogue(rows: TurnRow[], fingerprint:string|null) {
  const turns: {question:string; answer:string}[] = [];
  let length = 0;
  for (const row of rows) {
    if (row.mode !== 'erp' || !sameScope(row,fingerprint) || row.imageId) break;
    let question = 'درخواست قبلی';
    let answer: string;
    if (row.status === 'failed') {
      const failure = failureMarker(row);
      if(failure?.repeat)question=row.question;
      answer = failure ? assistantMessages[failure.code] : 'پاسخ قبلی کامل نشد. دلیل دقیق آن ثبت نشده است.';
    } else if (row.status === 'complete' && row.answer) {
      if (row.sources === isolatedDialogueEvidence && row.requiredTaskIds === '[]') {
        question = row.question;
        answer = row.answer;
      } else if (row.answer.includes(incompleteReportNotice)) {
        answer = incompleteReportNotice;
      } else if (row.sources === '[]' && row.requiredTaskIds === '[]' && safePublicReplies.has(row.answer)) {
        answer = row.answer;
      } else break;
    } else break;
    length += question.length + answer.length;
    if (length > 16000) break;
    turns.push({question,answer});
  }
  return turns.reverse();
}

function failureMarker(row:TurnRow): {code:AssistantCode; repeat:boolean} | undefined {
  if(row.status !== 'failed')return;
  try {
    const [marker] = JSON.parse(row.sources);
    return marker?.kind === 'failed-turn' && typeof marker.code === 'string' && Object.hasOwn(assistantMessages,marker.code)
      ? {code:marker.code,repeat:marker.repeat === true} : undefined;
  } catch { return undefined; }
}

type TurnEvidence = { sources: AssistantSource[]; reports: AssistantSavedReport[]; subjects:SubjectIndex };

function turnEvidence(row: TurnRow): TurnEvidence | null {
  try {
    if (failureMarker(row)) return {sources:[],reports:[],subjects:new Map()};
    if (row.sources===isolatedDialogueEvidence && row.mode==='erp' && !row.imageId && row.requiredTaskIds==='[]'){
      return {sources:[],reports:[],subjects:new Map()};
    }
    const stored: unknown = JSON.parse(row.sources);
    if (!Array.isArray(stored) || stored.length > maximumEvidence) return null;
    const sources: unknown[] = [];
    const subjects:SubjectIndex=new Map();
    const reports: AssistantSavedReport[] = [];
    for (const entry of stored) {
      if (entry && typeof entry === 'object' && 'kind' in entry) {
        const checked = assistantSavedReport(entry);
        if (!checked) return null;
        reports.push(checked);
      } else {
        sources.push(entry);
        if(Array.isArray(entry?.subjects)&&entry.subjects.length<=assistantReadBudget){
          const normalized=entry.subjects.flatMap((s:{tool?:unknown;args?:unknown}|null)=>{
            const parsed=typeof s?.tool==='string'?readerSubject(s.tool,s.args):null;
            return parsed?[parsed]:[];
          });
          if(normalized.length)subjects.set(entry.href,normalized);
        }
      }
    }
    const checkedSources = sourceRows(sources);
    // Older purchase inbox replies have no row IDs to authorize against today's ownership or stage.
    if (checkedSources.some(source => source.href === purchaseInboxHref) && !reports.some(report => report.kind === 'purchase-inbox')) return null;
    return reports.length <= assistantReadBudget && (!reports.length || row.mode === 'erp') ? { sources: checkedSources, reports, subjects } : null;
  } catch {
    return null;
  }
}

async function visibleEvidence(row: TurnRow, check: AssistantReportAccessCheck) {
  const evidence = turnEvidence(row);
  if (!evidence || !(await Promise.all(evidence.reports.map(report => check(report.access, 'view')))).every(Boolean)) return null;
  return evidence;
}

// A saved denial contains no selectors or records. Keep only the public labels
// and recheck those against today's reader menu before repeating the denial.
function savedDenialTopics(row:TurnRow,evidence:TurnEvidence|null) {
  if(!evidence || evidence.sources.length || !row.answer?.endsWith(assistantMessages.ACCESS_DENIED))return [];
  return /^بخش «([^»]{1,300})»\. /.exec(row.answer)?.[1]?.split('، ')??[];
}

function validFingerprint(value: unknown): value is string {
  return typeof value === 'string' && value.length === 64 && /^[0-9a-f]+$/.test(value);
}

function sameScope(row: TurnRow, accessFingerprint: string | null) {
  return row.mode === 'chat' || (validFingerprint(accessFingerprint) && row.accessFingerprint === accessFingerprint);
}

function taskIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 12 || value.some(id =>
    typeof id !== 'string' || id.trim() !== id || !/^[a-z\d][a-z\d_.-]{0,119}$/i.test(id))) return null;
  return [...new Set(value as string[])];
}

function storedTaskIds(mode: Mode, saved: string): string[] | null {
  if (mode === 'chat') return [];
  try { return taskIds(JSON.parse(saved)); }
  catch { return null; }
}

function requiredTasks(row: TurnRow, fingerprint: string | null): string[] | null {
  return sameScope(row, fingerprint) ? storedTaskIds(row.mode, row.requiredTaskIds) : null;
}

async function readableScopes(owner: string, scopes: (string[] | null)[]) {
  const ids = [...new Set(scopes.flatMap(scope => scope ?? []))];
  let allowed = new Set<string>();
  if (ids.length) {
    try {
      const { assistantReadableSavedTaskIds } = await import('./erp-assistant-access');
      allowed = await assistantReadableSavedTaskIds(owner, ids);
    } catch { /* Keep saved task-dependent results hidden when the current scope is unavailable. */ }
  }
  return scopes.map(scope => scope?.every(id => allowed.has(id)) === true);
}

async function visibleTurns(owner: string, rows: TurnRow[], fingerprint: string | null, request?: Request) {
  const visible = await readableScopes(owner, rows.map(row => requiredTasks(row, fingerprint)));
  const check = assistantReportAccess(request);
  return Promise.all(rows.map(async (row, index) => {
    const evidence = visible[index] ? await visibleEvidence(row, check) : null;
    return turn(row, evidence, evidence ? await assistantReportFiles(row.requestId, evidence.reports, check) : []);
  }));
}

function turn(row: TurnRow, evidence: TurnEvidence | null, artifacts: AssistantArtifact[] = []): AssistantTurn {
  // Authorization evidence is internal and never part of a public turn.
  const { requestId, conversationId, mode, question, status, createdAt } = row;
  const saved = { requestId, conversationId, mode, question, status, createdAt };
  if (!evidence) return { ...saved, answer: null, sources: [], image: null, redacted: true };
  const image = row.imageId && row.contentType ? assistantImageRef(row.imageId,row.contentType,row.filename) : null;
  if (row.mode === 'chat') return { ...saved, answer:null, sources:[], image, redacted:true };
  return { ...saved, answer:row.answer, sources:evidence.sources, image, ...(artifacts.length > 0 && { artifacts }) };
}

type SubjectContext = Extract<AssistantBegin,{status:'claimed'}>;
async function authorizedSubject(owner:string, recent:TurnRow[], accessFingerprint:string|null, request?:Request):Promise<SubjectContext> {
    const visible = await readableScopes(owner, recent.map(entry => requiredTasks(entry, accessFingerprint)));
    const check = assistantReportAccess(request);
    const prior: AssistantPreviousTurn[] = [];
    for (const [index, entry] of recent.entries()) {
      if (entry.status !== 'complete' || entry.mode !== 'erp' || entry.imageId) continue;
      const evidence = visible[index] ? await visibleEvidence(entry, check) : null;
      if (!evidence) {
        return {status:'claimed',history:[],previousHidden:true,previousDeniedTopics:priorReportTopics(entry.question)};
      }
      const deniedTopics=savedDenialTopics(entry,evidence);
      if(deniedTopics.length)return {status:'claimed',history:[],previousDeniedTopics:deniedTopics};
      const selectors:unknown[]=[...evidence.subjects.values()].flat();
      const reports=evidence.reports.filter(report=>supportsAssistantReportFile(report.access));
      // A lookup-only turn can supply its authorized search selection when the user
      // asks for a quantity next. Discovery probes made en route to a report are irrelevant.
      const contexts=reports.length||selectors.length?reports:evidence.reports;
      for(const report of contexts){
        const access=report.access;
        if(access.kind==='purchase-inbox')continue;
        if(access.kind==='finished-goods-stock'&&[...evidence.subjects.values()].flat().some(row=>row.tool==='finished_goods_stock_snapshot'))continue;
        selectors.push(access.kind==='warehouse-stock-pair'?{resource:access.detail.resource,filters:access.detail.filters}
          :'query' in access?access.query:'resource' in access?{resource:access.resource,filters:access.filters}
          :'selector' in access?{resource:access.selector,filters:access.filters}
          :{resource:access.kind,productId:access.productId,family:access.family});
      }
      if(!selectors.length)continue;
      const reference=JSON.stringify(selectors.length===1?selectors[0]:selectors);
      if (reference.length <= 1600 && !/(?:https?:|www\.|[<>]|\\[rn])/i.test(reference)) {
        prior.push({ question:'', answer:'', mode:'erp', hadImage:false, hasSources:true, selector:reference });
      }
    }
    return { status: 'claimed', history: prior };
}

// The model can ask for the last subject when an elliptical follow-up does not
// match a shortcut. Only selectors cross this boundary, after reauthorization.
export async function readAssistantPreviousSubject(owner:string, conversationId:string, fingerprint:string|null, request:Request) {
  const prior=await getRuntimeD1().prepare(readTurn + " WHERE t.owner_user_id=? AND t.conversation_id=? AND t.status<>'pending' ORDER BY t.turn_no DESC LIMIT 1")
    .bind(owner,conversationId).first<TurnRow>();
  return authorizedSubject(owner,prior?.status==='complete'?[prior]:[],fingerprint,request);
}

export async function readAssistantPreviousDialogue(owner:string, conversationId:string, fingerprint:string|null) {
  const prior=await getRuntimeD1().prepare(readTurn + " WHERE t.owner_user_id=? AND t.conversation_id=? AND t.status<>'pending' ORDER BY t.turn_no DESC LIMIT 1")
    .bind(owner,conversationId).first<TurnRow>();
  if(!prior || prior.status!=='complete' || prior.mode!=='erp' || prior.imageId || prior.requiredTaskIds!=='[]'
    || prior.sources!==isolatedDialogueEvidence || !prior.answer || !sameScope(prior,fingerprint))return undefined;
  return {question:prior.question,answer:prior.answer};
}

export async function beginAssistantTurn(owner: string, input: {
  requestId: string; question: string; imageId?: string; conversationId?: string; mode?: AssistantRequestMode; accessFingerprint?: string | null;
}, request?: Request): Promise<AssistantBegin> {
  const requestId = assistantUuid(input.requestId);
  const conversationId = conversationKey(input.conversationId);
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  const imageId = input.imageId === undefined ? null : assistantUuid(input.imageId);
  const requestedMode = input.mode ?? 'erp';
  if (!requestId || !conversationId || !question || question.length > assistantQuestionLimit ||
      !['erp', 'chat', 'auto'].includes(requestedMode) || (input.imageId !== undefined && (imageId !== requestId || requestedMode === 'erp'))) {
    throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
  }
  const accessFingerprint = requestedMode !== 'chat' && validFingerprint(input.accessFingerprint) ? input.accessFingerprint : null;
  if (requestedMode === 'erp' && !accessFingerprint) return { status: 'access_changed' };
  // Auto claims start with the most restrictive scope they could use. Only successful,
  // entirely general responses release that scope when the turn is committed.
  const mode = accessFingerprint ? 'erp' : 'chat';
  const db = getRuntimeD1();
  const imageReady = "SELECT image_id FROM erp_assistant_images WHERE owner_user_id=? AND image_id=? AND status='ready'";
  const documentReady = "SELECT document_id FROM erp_assistant_documents WHERE owner_user_id=? AND document_id=? AND status='ready'";
  const attachmentReady = imageReady + ' UNION ALL ' + documentReady;
  const dailyCount = `SELECT COUNT(*) AS count FROM erp_assistant_turns WHERE owner_user_id=? AND created_at>=${lastDay}`;
  const [ , inserted, , existing, image, history, quota, formatPrompt ] = await db.batch([
    db.prepare(`UPDATE erp_assistant_turns SET status='failed',lease_until=0
      WHERE owner_user_id=? AND conversation_id=? AND status='pending' AND lease_until<=${now}`).bind(owner, conversationId),
    db.prepare(`INSERT INTO erp_assistant_turns(owner_user_id,conversation_id,request_id,mode,question,image_id,access_fingerprint,lease_until)
      SELECT ?,?,?,?,?,(${imageReady}),?,${now}+? WHERE NOT EXISTS (
        SELECT 1 FROM erp_assistant_turns WHERE owner_user_id=? AND conversation_id=? AND status='pending'
      ) AND (? IS NULL OR EXISTS (${attachmentReady})) AND (${dailyCount})<?
      ON CONFLICT(owner_user_id,request_id) DO NOTHING`)
      .bind(owner, conversationId, requestId, mode, question, owner, imageId, accessFingerprint ?? null,
        leaseSeconds, owner, conversationId, imageId, owner, imageId, owner, imageId, owner, freshTurnLimit),
    // Link only a freshly inserted turn, so a retry or an unrelated upload cannot alter prior history.
    db.prepare(`INSERT INTO erp_assistant_document_turns(owner_user_id,request_id)
      SELECT ?,? WHERE changes()=1 AND EXISTS (${documentReady})`).bind(owner, requestId, owner, imageId),
    db.prepare(`${readTurn} WHERE t.owner_user_id=? AND t.request_id=?`).bind(owner, requestId),
    db.prepare(attachmentReady).bind(owner, imageId, owner, imageId),
    db.prepare(`${readTurn} WHERE ?=1 AND t.owner_user_id=? AND t.conversation_id=?
      AND t.status<>'pending' ORDER BY t.turn_no DESC LIMIT 6`)
      .bind(Number(requestedMode==='auto' || (assistantReferencesPreviousSubject(question) && !assistantRequestsPreviousReport(question))), owner, conversationId),
    db.prepare(dailyCount).bind(owner),
    // A public conversational cue; no prior report names, rows or claims are returned.
    db.prepare(`SELECT (status='complete' AND access_fingerprint=? AND mode='erp' AND answer=?) AS awaiting,
      (status='complete' AND access_fingerprint=? AND mode='erp' AND image_id IS NULL AND sources NOT IN ('[]',?)) AS hasReport
      FROM erp_assistant_turns WHERE owner_user_id=? AND conversation_id=? AND status<>'pending' ORDER BY turn_no DESC LIMIT 1`)
      .bind(accessFingerprint,assistantChooseExportFormat,accessFingerprint,isolatedDialogueEvidence,owner,conversationId),
  ]);
  const row = existing.results[0] as TurnRow | undefined;
  if (!row) {
    if (imageId && !image.results.length) return { status: 'image_not_found' };
    return { status: Number((quota.results[0] as { count: number } | undefined)?.count) >= freshTurnLimit ? 'turn_limit' : 'in_progress' };
  }
  if (row.question !== question || (requestedMode !== 'auto' && row.mode !== mode) || row.conversationId !== conversationId || row.imageId !== imageId) return { status: 'conflict' };
  if (!sameScope(row, accessFingerprint)) return { status: 'access_changed' };
  if (inserted.meta.changes === 1) {
    const recent = history.results as TurnRow[];
    const context=await authorizedSubject(owner,assistantReferencesPreviousSubject(question) && !assistantRequestsPreviousReport(question)
      ? recent.slice(0,1) : [],accessFingerprint,request);
    const dialogue=requestedMode==='auto' ? conversationDialogue(recent,accessFingerprint) : [];
    const cue=formatPrompt.results[0] as {awaiting?:number;hasReport?:number}|undefined;
    return {...context,...(dialogue.length && {dialogue}),...(cue?.awaiting===1 && {awaitingFormat:true}),...(cue?.hasReport===1 && {previousReportAvailable:true})};
  }
  if (row.status === 'complete') {
    const requiredTaskIds = requiredTasks(row, accessFingerprint);
    const [visible] = await readableScopes(owner, [requiredTaskIds]);
    if (!visible || !requiredTaskIds) return { status: 'access_changed' };
    const check = assistantReportAccess(request);
    const evidence = await visibleEvidence(row, check);
    if (!evidence) return { status: 'access_changed' };
    const artifacts = await assistantReportFiles(row.requestId, evidence.reports, check);
    return { status: 'replay', turn: turn(row, evidence, artifacts), requiredTaskIds,
      ...(evidence.reports.length > 0 && { reports: evidence.reports }) };
  }
  return { status: row.status === 'failed' ? 'failed' : 'in_progress' };
}

export async function completeAssistantTurn(owner: string, requestId: string, output: {
  answer: string; sources: AssistantSource[]; requiredTaskIds?: string[]; mode?: Mode; reports?: AssistantSavedReport[]; subjects?:SubjectIndex; isolatedDialogue?:boolean;
}) {
  const answer = typeof output.answer === 'string' ? output.answer.trim() : '';
  const id = assistantUuid(requestId);
  const required = taskIds(output.requiredTaskIds ?? []);
  if (!id || !answer || answer.length > 16_000 || !required) throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
  const reports = (output.reports ?? []).map(assistantSavedReport);
  if (reports.length > assistantReadBudget || reports.some(report => !report || report.access.accountId !== owner)) return false;
  const evidence = [...sourceRows(output.sources).map(source=>{
    const candidates=output.subjects?.get(source.href)??[];
    const checked=candidates.map(row=>readerSubject(row.tool,row.args)).filter(Boolean);
    return checked.length&&checked.length<=assistantReadBudget?{...source,subjects:checked}:source;
  }), ...reports];
  if (evidence.length > maximumEvidence) return false;
  if(output.isolatedDialogue && (evidence.length || required.length || output.mode==='chat'))return false;
  const sources = output.isolatedDialogue ? isolatedDialogueEvidence : JSON.stringify(evidence);
  if (sources.length > 8192) return false;
  const general = output.mode === 'chat';
  const taskProof = JSON.stringify(required);
  if (general && (sources !== '[]' || taskProof !== '[]')) return false;
  const result = await getRuntimeD1().prepare(`UPDATE erp_assistant_turns SET status='complete',answer=?,sources=?,required_task_ids=?,lease_until=0,
    mode=CASE WHEN ?=1 THEN 'chat' ELSE mode END,
    access_fingerprint=CASE WHEN ?=1 THEN NULL ELSE access_fingerprint END
    WHERE owner_user_id=? AND request_id=? AND status='pending' AND lease_until>${now}
    AND (?=0 OR mode='erp') AND (mode='erp' OR (?='[]' AND ?='[]'))`)
    .bind(answer, sources, taskProof, Number(general), Number(general), owner, id, Number(output.mode === 'erp'), sources, taskProof).run();
  return result.meta.changes === 1;
}

export async function failAssistantTurn(owner: string, requestId: string, code?:AssistantCode, canRepeatQuestion=false) {
  const id = assistantUuid(requestId);
  if (!id) return;
  const sources = code && Object.hasOwn(assistantMessages,code) ? JSON.stringify([{kind:'failed-turn',code,repeat:canRepeatQuestion && ['ASSISTANT_UNAVAILABLE','PROVIDER_CONNECTION_LOST','PROVIDER_QUOTA','TIMEOUT'].includes(code)}]) : '[]';
  await getRuntimeD1().prepare(`UPDATE erp_assistant_turns SET status='failed',lease_until=0,sources=?
    WHERE owner_user_id=? AND request_id=? AND status='pending'`).bind(sources, owner, id).run();
}

export async function readAssistantHistory(owner: string, conversationId: string | null, before: string | null,
  conversationBefore: string | null, currentFingerprint: string | null = null, request?: Request) {
  const db = getRuntimeD1();
  const rows = db.prepare(`${readTurn} WHERE t.owner_user_id=? AND (? IS NULL OR t.conversation_id=?) AND (? IS NULL OR t.turn_no<(
    SELECT turn_no FROM erp_assistant_turns WHERE owner_user_id=? AND (? IS NULL OR conversation_id=?) AND request_id=?
  )) ORDER BY t.turn_no DESC LIMIT ?`).bind(owner, conversationId, conversationId, before, owner, conversationId, conversationId, before, historySize + 1);
  const conversations = db.prepare(`SELECT conversation_id AS id,MAX(created_at) AS lastAt FROM erp_assistant_turns
    WHERE owner_user_id=? GROUP BY conversation_id HAVING ? IS NULL OR MAX(turn_no)<(
      SELECT MAX(turn_no) FROM erp_assistant_turns WHERE owner_user_id=? AND conversation_id=?
    ) ORDER BY MAX(turn_no) DESC LIMIT ?`).bind(owner, conversationBefore, owner, conversationBefore, conversationSize + 1);
  const [saved, groups] = await db.batch([rows, conversations]);
  const latest = (saved.results as TurnRow[]).slice(0, historySize);
  const page = (groups.results as { id: string; lastAt: string }[]).slice(0, conversationSize);
  return {
    conversationId: conversationId ?? 'default', hasMore: saved.results.length > historySize,
    nextBefore: saved.results.length > historySize ? latest.at(-1)?.requestId : null,
    turns: await visibleTurns(owner, latest.reverse(), currentFingerprint, request), conversations: page,
    nextConversationBefore: groups.results.length > conversationSize ? page.at(-1)?.id : null,
  };
}

export async function readAssistantPreviousReport(owner: string, conversationId: string, fingerprint: string | null): Promise<AssistantPriorReport> {
  // A format-only unavailable notice introduces no new subject. Skip only
  // that server reply in this scope, retaining all other turns as fences.
  const {results} = await getRuntimeD1().prepare(`${readTurn} WHERE t.owner_user_id=? AND t.conversation_id=? AND t.status<>'pending'
    AND NOT (t.status='complete' AND t.mode='erp' AND t.access_fingerprint IS ? AND t.answer IS ?
      AND t.sources='[]' AND t.required_task_ids='[]' AND t.image_id IS NULL AND l.request_id IS NULL)
    ORDER BY t.turn_no DESC LIMIT 2`).bind(owner, conversationId, fingerprint, reportFileUnavailable).all<TurnRow>();
  const [last, before] = results;
  // A format-only retry refers to the same report when its preceding request
  // failed temporarily. A different question or denied scope remains a fence.
  const formatRetry = last?.mode === 'erp' && !last.imageId && requiredTasks(last, fingerprint)?.length === 0
    && assistantRequestsPreviousReport(last.question) && assistantRequestedFormats(last.question).length > 0;
  const failure = last && failureMarker(last);
  const temporary = failure && ['ASSISTANT_UNAVAILABLE','ERP_UNAVAILABLE','HISTORY_UNAVAILABLE','TIMEOUT'].includes(failure.code);
  const legacyMiss = last?.status === 'complete' && last.sources === '[]'
    && last.answer === 'در گزارش‌های قابل مشاهدهٔ شما اطلاعاتی برای این پرسش پیدا نشد.';
  const row = formatRetry && (temporary || legacyMiss) ? before : last;
  if (!row || row.status !== 'complete' || row.mode !== 'erp') return { status: 'missing' };
  const requiredTaskIds = requiredTasks(row, fingerprint);
  const [visible] = await readableScopes(owner, [requiredTaskIds]);
  if (!visible || !requiredTaskIds) return { status: 'denied' };
  const evidence = turnEvidence(row);
  const deniedTopics=savedDenialTopics(row,evidence);
  if(deniedTopics.length)return {status:'denied_topics',topics:deniedTopics};
  if (!evidence) return { status: 'missing' };
  const downloadable = evidence.reports.filter(report => supportsAssistantReportFile(report.access));
  // Legacy readers such as production shortages persist a validated selector
  // on the source but have no file spec. Ambiguous downloads still need a choice.
  if (!downloadable.length && evidence.sources.length && (evidence.subjects.size || evidence.reports.length)) {
    return { status: 'unsupported', evidence: evidence.reports, requiredTaskIds };
  }
  const report = assistantPriorDownload(downloadable);
  if (!report) return { status: 'missing' };
  return { status: 'ready', ...(row.answer === assistantChooseExportFormat && {awaitingFormat:true}), report, evidence:evidence.reports.filter(report => !supportsAssistantReportFile(report.access)),
    sources: evidence.sources, requiredTaskIds };
}

export async function readAssistantFile(owner: string, requestId: string, index: number, format: AssistantFileFormat, fingerprint: string | null) {
  const row = await getRuntimeD1().prepare(`${readTurn} WHERE t.owner_user_id=? AND t.request_id=? AND t.status='complete'`)
    .bind(owner, requestId).first<TurnRow>();
  if (!row) throw new AssistantPrivateIssue('ARTIFACT_NOT_FOUND', 404);
  const ids = requiredTasks(row, fingerprint);
  const [visible] = await readableScopes(owner, [ids]);
  if (!visible) throw new AssistantPrivateIssue('ACCESS_DENIED', 403);
  const report = turnEvidence(row)?.reports[index];
  if (!report?.formats.includes(format)) throw new AssistantPrivateIssue('ARTIFACT_NOT_FOUND', 404);
  return report;
}
