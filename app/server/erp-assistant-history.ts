import { assistantQuestionLimit, type AssistantMode as Mode, type AssistantRequestMode, type AssistantSource } from '../lib/erp-assistant-protocol';
import { getRuntimeD1 } from '../../db/runtime-schema';
import { assistantImageRef, type AssistantImageRef, type AssistantImageType } from './erp-assistant-images';
import { AssistantPrivateIssue, assistantUuid, conversationKey } from './erp-assistant-private-http';

type Status = 'pending' | 'complete' | 'failed';
export type AssistantTurn = {
  requestId: string; conversationId: string; question: string; mode: Mode; answer: string | null;
  status: Status; createdAt: string; sources: AssistantSource[]; image: AssistantImageRef | null; redacted?: true;
};
type TurnRow = Omit<AssistantTurn, 'sources' | 'image' | 'redacted'> & {
  imageId: string | null; contentType: AssistantImageType | null; sources: string; accessFingerprint: string | null; requiredTaskIds: string;
};
export type AssistantPreviousTurn = { question: string; answer: string; mode: Mode; hadImage: boolean; hasSources: boolean };
export type AssistantBegin =
  | { status: 'claimed'; history: AssistantPreviousTurn[] }
  | { status: 'replay'; turn: AssistantTurn; requiredTaskIds: string[] }
  | { status: 'in_progress' | 'conflict' | 'image_not_found' | 'failed' | 'access_changed' | 'turn_limit' };

const historySize = 40;
const conversationSize = 20;
const contextSize = 6;
const leaseSeconds = 180;
const freshTurnLimit = 24;
const lastDay = "strftime('%Y-%m-%dT%H:%M:%fZ','now','-24 hours')";
const now = "(unixepoch('now'))";
const readTurn = `SELECT t.request_id AS requestId,t.conversation_id AS conversationId,t.mode,t.question,t.answer,t.access_fingerprint AS accessFingerprint,t.required_task_ids AS requiredTaskIds,
  CASE WHEN t.status='pending' AND t.lease_until<=${now} THEN 'failed' ELSE t.status END AS status,
  t.created_at AS createdAt,t.sources,t.image_id AS imageId,i.content_type AS contentType
  FROM erp_assistant_turns t LEFT JOIN erp_assistant_images i ON i.owner_user_id=t.owner_user_id AND i.image_id=t.image_id AND i.status='ready'`;

function sourceRows(value: unknown): AssistantSource[] {
  if (!Array.isArray(value) || value.length > 8) throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
  return value.map(row => {
    if (!row || typeof row !== 'object' || typeof row.label !== 'string' || !row.label.trim() || row.label.length > 160 ||
        typeof row.href !== 'string' || !row.href.startsWith('/?') || row.href.length > 480 ||
        typeof row.readAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.readAt) ||
        !Number.isFinite(Date.parse(row.readAt))) throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
    return { label: row.label, href: row.href, readAt: row.readAt };
  });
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

async function visibleTurns(owner: string, rows: TurnRow[], fingerprint: string | null) {
  const visible = await readableScopes(owner, rows.map(row => requiredTasks(row, fingerprint)));
  return rows.map((row, index) => turn(row, visible[index]));
}

function turn(row: TurnRow, visible: boolean): AssistantTurn {
  // Authorization evidence is internal and never part of a public turn.
  const { requestId, conversationId, mode, question, status, createdAt } = row;
  const saved = { requestId, conversationId, mode, question, status, createdAt };
  if (!visible) return { ...saved, answer: null, sources: [], image: null, redacted: true };
  return { ...saved, answer: row.answer, sources: sourceRows(JSON.parse(row.sources)),
    image: row.imageId && row.contentType ? assistantImageRef(row.imageId, row.contentType) : null };
}

export async function beginAssistantTurn(owner: string, input: {
  requestId: string; question: string; imageId?: string; conversationId?: string; mode?: AssistantRequestMode; accessFingerprint?: string | null;
}): Promise<AssistantBegin> {
  const requestId = assistantUuid(input.requestId);
  const conversationId = conversationKey(input.conversationId);
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  const imageId = input.imageId === undefined ? null : assistantUuid(input.imageId);
  const requestedMode = input.mode ?? 'erp';
  if (!requestId || !conversationId || !question || question.length > assistantQuestionLimit ||
      !['erp', 'chat', 'auto'].includes(requestedMode) || (input.imageId !== undefined && (imageId !== requestId || requestedMode === 'erp'))) {
    throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
  }
  const accessFingerprint = requestedMode !== 'chat' && !imageId && validFingerprint(input.accessFingerprint) ? input.accessFingerprint : null;
  if (requestedMode === 'erp' && !accessFingerprint) return { status: 'access_changed' };
  // Auto claims start with the most restrictive scope they could use. Only successful,
  // entirely general responses release that scope when the turn is committed.
  const mode = accessFingerprint ? 'erp' : 'chat';
  const db = getRuntimeD1();
  const imageReady = "SELECT 1 FROM erp_assistant_images WHERE owner_user_id=? AND image_id=? AND status='ready'";
  const dailyCount = `SELECT COUNT(*) AS count FROM erp_assistant_turns WHERE owner_user_id=? AND created_at>=${lastDay}`;
  const [ , inserted, existing, image, history, quota ] = await db.batch([
    db.prepare(`UPDATE erp_assistant_turns SET status='failed',lease_until=0
      WHERE owner_user_id=? AND conversation_id=? AND status='pending' AND lease_until<=${now}`).bind(owner, conversationId),
    db.prepare(`INSERT INTO erp_assistant_turns(owner_user_id,conversation_id,request_id,mode,question,image_id,access_fingerprint,lease_until)
      SELECT ?,?,?,?,?,?,?,${now}+? WHERE NOT EXISTS (
        SELECT 1 FROM erp_assistant_turns WHERE owner_user_id=? AND conversation_id=? AND status='pending'
      ) AND (? IS NULL OR EXISTS (${imageReady})) AND (${dailyCount})<?
      ON CONFLICT(owner_user_id,request_id) DO NOTHING`)
      .bind(owner, conversationId, requestId, mode, question, imageId, accessFingerprint ?? null,
        leaseSeconds, owner, conversationId, imageId, owner, imageId, owner, freshTurnLimit),
    db.prepare(`${readTurn} WHERE t.owner_user_id=? AND t.request_id=?`).bind(owner, requestId),
    db.prepare(imageReady).bind(owner, imageId),
    db.prepare(`SELECT question,CASE WHEN mode='chat' THEN answer ELSE '' END AS answer,mode,
      image_id IS NOT NULL AS hadImage,json_array_length(sources)>0 AS hasSources,required_task_ids AS requiredTaskIds
      FROM erp_assistant_turns WHERE owner_user_id=? AND conversation_id=? AND status='complete' AND (?='auto' OR mode=?)
      AND (mode='chat' OR access_fingerprint=?) ORDER BY turn_no DESC LIMIT ?`)
      .bind(owner, conversationId, requestedMode, mode, accessFingerprint, contextSize),
    db.prepare(dailyCount).bind(owner),
  ]);
  const row = existing.results[0] as TurnRow | undefined;
  if (!row) {
    if (imageId && !image.results.length) return { status: 'image_not_found' };
    return { status: Number((quota.results[0] as { count: number } | undefined)?.count) >= freshTurnLimit ? 'turn_limit' : 'in_progress' };
  }
  if (row.question !== question || (requestedMode !== 'auto' && row.mode !== mode) || row.conversationId !== conversationId || row.imageId !== imageId) return { status: 'conflict' };
  if (!sameScope(row, accessFingerprint)) return { status: 'access_changed' };
  if (inserted.meta.changes === 1) {
    const recent = history.results as (Omit<AssistantPreviousTurn, 'hadImage' | 'hasSources'> &
      { hadImage: number; hasSources: number; requiredTaskIds: string })[];
    const visible = await readableScopes(owner, recent.map(entry => storedTaskIds(entry.mode, entry.requiredTaskIds)));
    return { status: 'claimed', history: recent.filter((_, index) => visible[index]).reverse()
      .map(({ question, answer, mode, hadImage, hasSources }) => ({
        question, answer, mode, hadImage: Boolean(hadImage), hasSources: Boolean(hasSources),
      })) };
  }
  if (row.status === 'complete') {
    const requiredTaskIds = requiredTasks(row, accessFingerprint ?? null);
    const [visible] = await readableScopes(owner, [requiredTaskIds]);
    return visible && requiredTaskIds
      ? { status: 'replay', turn: turn(row, true), requiredTaskIds } : { status: 'access_changed' };
  }
  return { status: row.status === 'failed' ? 'failed' : 'in_progress' };
}

export async function completeAssistantTurn(owner: string, requestId: string, output: { answer: string; sources: AssistantSource[]; requiredTaskIds?: string[]; mode?: Mode }) {
  const answer = typeof output.answer === 'string' ? output.answer.trim() : '';
  const id = assistantUuid(requestId);
  const required = taskIds(output.requiredTaskIds ?? []);
  if (!id || !answer || answer.length > 16_000 || !required) throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
  const sources = JSON.stringify(sourceRows(output.sources));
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

export async function failAssistantTurn(owner: string, requestId: string) {
  const id = assistantUuid(requestId);
  if (!id) return;
  await getRuntimeD1().prepare(`UPDATE erp_assistant_turns SET status='failed',lease_until=0
    WHERE owner_user_id=? AND request_id=? AND status='pending'`).bind(owner, id).run();
}

export async function readAssistantHistory(owner: string, conversationId: string, before: string | null, conversationBefore: string | null, currentFingerprint: string | null = null) {
  const db = getRuntimeD1();
  const rows = db.prepare(`${readTurn} WHERE t.owner_user_id=? AND t.conversation_id=? AND (? IS NULL OR t.turn_no<(
    SELECT turn_no FROM erp_assistant_turns WHERE owner_user_id=? AND conversation_id=? AND request_id=?
  )) ORDER BY t.turn_no DESC LIMIT ?`).bind(owner, conversationId, before, owner, conversationId, before, historySize + 1);
  const conversations = db.prepare(`SELECT conversation_id AS id,MAX(created_at) AS lastAt FROM erp_assistant_turns
    WHERE owner_user_id=? GROUP BY conversation_id HAVING ? IS NULL OR MAX(turn_no)<(
      SELECT MAX(turn_no) FROM erp_assistant_turns WHERE owner_user_id=? AND conversation_id=?
    ) ORDER BY MAX(turn_no) DESC LIMIT ?`).bind(owner, conversationBefore, owner, conversationBefore, conversationSize + 1);
  const [saved, groups] = await db.batch([rows, conversations]);
  const latest = (saved.results as TurnRow[]).slice(0, historySize);
  const page = (groups.results as { id: string; lastAt: string }[]).slice(0, conversationSize);
  return {
    conversationId, hasMore: saved.results.length > historySize,
    nextBefore: saved.results.length > historySize ? latest.at(-1)?.requestId : null,
    turns: await visibleTurns(owner, latest.reverse(), currentFingerprint), conversations: page,
    nextConversationBefore: groups.results.length > conversationSize ? page.at(-1)?.id : null,
  };
}
