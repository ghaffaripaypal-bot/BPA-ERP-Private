import { requireSessionUser, type AuthUser } from '../../db/auth';
import { getRuntimeD1 } from '../../db/runtime-schema';
import { latinDigits } from '../lib/production-period.mjs';
import { AssistantPrivateIssue } from './erp-assistant-private-http';

const aliasKinds = ['products','inventory-catalog','master-definitions','payroll-people','leave-people','finance-accounts'] as const;
export type AssistantAliasKind = typeof aliasKinds[number];
export type AssistantAliasRef = {alias: string; kind: AssistantAliasKind} &
  ({targetId: string; targetCode?: never} | {targetCode: string; targetId?: never});
type SavedAlias = {alias: string; kind: AssistantAliasKind; targetId: string};
type AliasView = {alias: string; kind: AssistantAliasKind; code: string; name: string; builtIn: boolean};

const approvedAlias = {alias:'10e2ghulu', kind:'products', targetCode:'BPD-10'} as const satisfies AssistantAliasRef;
const approvedProductName = 'تروکار ۱۰ دوقلو';
const accountAliasLimit = 32;
const savedAliases = 'SELECT alias,target_kind AS kind,target_id AS targetId FROM erp_assistant_aliases WHERE owner_user_id=?';
const auditEntry = 'INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name)';

function isAliasKind(value: unknown): value is AssistantAliasKind {
  return aliasKinds.some(kind => kind === value);
}

function normalizedPhrase(value: string) {
  const words = latinDigits(value.normalize('NFKC')).toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[^\p{L}\p{N}_-]+/gu,' ').trim();
  return words.replace(/(^| )10 *e *2 *ghulu(?= |$)/g, '$1'+approvedAlias.alias);
}

export function matchesAssistantAliasTarget(ref: AssistantAliasRef, target: {id: string; code: string; name: string}) {
  if (ref.targetId !== undefined) return ref.targetId === target.id;
  return ref.alias === approvedAlias.alias && ref.kind === approvedAlias.kind &&
    latinDigits(target.code).trim().toUpperCase() === ref.targetCode &&
    normalizedPhrase(target.name).replaceAll(' ','') === normalizedPhrase(approvedProductName).replaceAll(' ','');
}

function aliasInput(value: unknown) {
  if (typeof value !== 'string') throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
  const alias = value.trim();
  const key = normalizedPhrase(alias);
  if (alias.length > 64 || key.length < 2 || key.length > 64 || !/\p{L}/u.test(key) ||
      !/^[\p{L}\p{N}_\- \u00a0\u200c]+$/u.test(alias)) throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
  if (key === approvedAlias.alias) throw new AssistantPrivateIssue('ALIAS_CONFLICT',409);
  return {alias,key};
}

/** Internal pointers only. Callers resolve them through their current authorized resource selector. */
export async function findAssistantAliasRefs(ownerUserId: string, phrase: string): Promise<AssistantAliasRef[]> {
  if (!phrase || phrase.length > 4096) return [];
  const key = normalizedPhrase(phrase);
  if (!key) return [];
  const {results} = await getRuntimeD1().prepare(savedAliases +
    " AND instr(?, ' ' || alias_key || ' ')>0 ORDER BY length(alias_key) DESC, alias_key LIMIT ?")
    .bind(ownerUserId, ' '+key+' ', accountAliasLimit).all<SavedAlias>();
  const refs: AssistantAliasRef[] = results.map(({alias,kind,targetId}) => ({alias,kind,targetId}));
  return (' '+key+' ').includes(' '+approvedAlias.alias+' ') ? [approvedAlias,...refs] : refs;
}

async function aliasView(request: Request, ref: AssistantAliasRef): Promise<AliasView | null> {
  const {readAssistantCanonicalEntity} = await import('./erp-assistant-global-read');
  const target = ref.targetId !== undefined ? await readAssistantCanonicalEntity(request, ref.kind, ref.targetId)
    : await readAssistantCanonicalEntity(request, ref.kind, ref.targetCode, 'code');
  return target && matchesAssistantAliasTarget(ref,target)
    ? {alias:ref.alias,kind:ref.kind,code:target.code,name:target.name,builtIn:ref.targetId === undefined} : null;
}

export async function readAssistantAliases(request: Request, user: AuthUser) {
  const {results} = await getRuntimeD1().prepare(savedAliases+' ORDER BY alias_key LIMIT ?')
    .bind(user.id,accountAliasLimit).all<SavedAlias>();
  const views = await Promise.all([approvedAlias,...results].map(ref => aliasView(request,ref)));
  if ((await requireSessionUser(request)).id !== user.id) throw new AssistantPrivateIssue('ACCESS_DENIED',403);
  return views.filter((view): view is AliasView => view !== null);
}

export async function confirmAssistantAlias(request: Request, user: AuthUser, input: Record<string, unknown>): Promise<AliasView> {
  const {kind,code} = input;
  if (input.confirmed !== true || Object.keys(input).some(key => !['alias','kind','code','confirmed'].includes(key)) ||
      !isAliasKind(kind) || typeof code !== 'string' ||
      !code.trim() || code.length > 120 || /[\p{Cc}\p{Cf}]/u.test(code)) throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
  const {alias,key} = aliasInput(input.alias);
  const {readAssistantCanonicalEntity} = await import('./erp-assistant-global-read');
  const target = await readAssistantCanonicalEntity(request,kind,code.trim(),'code');
  if (!target) throw new AssistantPrivateIssue('ALIAS_TARGET_NOT_FOUND',404);
  if ((await requireSessionUser(request)).id !== user.id) throw new AssistantPrivateIssue('ACCESS_DENIED',403);
  const d1 = getRuntimeD1();
  const id = crypto.randomUUID();
  const [,, result] = await d1.batch([
    d1.prepare(`INSERT INTO erp_assistant_aliases(owner_user_id,alias_key,alias,alias_id,target_kind,target_id)
      SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM erp_assistant_aliases WHERE owner_user_id=?)<?
      ON CONFLICT(owner_user_id,alias_key) DO NOTHING`).bind(user.id,key,alias,id,kind,target.id,user.id,accountAliasLimit),
    d1.prepare(`${auditEntry} SELECT ?,'erp-assistant','confirm','assistant-alias',?,?,?,? WHERE changes()=1`)
      .bind(crypto.randomUUID(),id,'نام مستعار خصوصی دستیار ثبت شد',user.id,user.displayName),
    d1.prepare(savedAliases+' AND alias_key=?').bind(user.id,key),
  ]);
  const stored = result.results[0] as SavedAlias | undefined;
  if (!stored) throw new AssistantPrivateIssue('ALIAS_LIMIT',429);
  if (stored.kind !== kind || stored.targetId !== target.id) throw new AssistantPrivateIssue('ALIAS_CONFLICT',409);
  return {alias:stored.alias,kind,code:target.code,name:target.name,builtIn:false};
}

export async function forgetAssistantAlias(user: AuthUser, input: Record<string, unknown>) {
  if (input.confirmed !== true || Object.keys(input).some(key => key !== 'alias' && key !== 'confirmed')) {
    throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
  }
  const {key} = aliasInput(input.alias);
  const d1 = getRuntimeD1();
  await d1.batch([
    d1.prepare(`${auditEntry} SELECT ?,'erp-assistant','forget','assistant-alias',alias_id,?,?,?
      FROM erp_assistant_aliases WHERE owner_user_id=? AND alias_key=?`)
      .bind(crypto.randomUUID(),'نام مستعار خصوصی دستیار حذف شد',user.id,user.displayName,user.id,key),
    d1.prepare('DELETE FROM erp_assistant_aliases WHERE owner_user_id=? AND alias_key=?').bind(user.id,key),
  ]);
}
