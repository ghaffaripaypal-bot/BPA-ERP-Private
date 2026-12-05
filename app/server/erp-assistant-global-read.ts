import { readStageStock, stageSizeColumn, type StageSelection } from './erp-assistant-stage-stock';
import {hasRolePermission, requireSessionUser, type AuthUser} from '../../db/auth';
import {inventoryOutputScopeFor} from '../lib/access-policy.mjs';
import {getRuntimeD1} from '../../db/runtime-schema';
import {resourcePredicate} from '../api/v1/_source-policy';
import {factoryManagerPersonnelId} from '../lib/factory-hr-approval.mjs';
import {readLeaveAccess} from '../lib/leave-access.mjs';
import {readLeaveReviewContext} from '../lib/leave-approval.mjs';
import {latinDigits, normalizeTextSql} from '../lib/production-period.mjs';
import {readyProducts, uniqueReadyProductCatalog} from '../lib/ready-product-packaging-policy.mjs';
import {isFactoryManager, isProductionManager} from '../lib/system-access.mjs';
import {warehouseStockViewScope} from '../lib/warehouse-settings.mjs';
import type {AssistantFileFormat,AssistantSource} from '../lib/erp-assistant-protocol';
import type {AssistantReport} from '../lib/erp-assistant-report';
import {operationalReportCapabilities, operationalDiscoverySource} from './erp-operational-report';
import {readFinishedStockRows} from './erp-finished-goods-data';
import type {AssistantAliasKind} from './erp-assistant-aliases';
import {sensitiveReportCapabilities} from './erp-assistant-sensitive-read';
import {workspaceReportDefinitions} from './erp-assistant-workspace-data';
import {workspaceReportCapabilities} from './erp-assistant-workspace-report';

export const assistantSearchTool = 'erp_search';
export const assistantStockSummaryTool = 'warehouse_stock_summary';
export type AssistantGlobalTool = typeof assistantSearchTool | typeof assistantStockSummaryTool;
export const assistantGlobalEvidenceKind = 'global-read';
const stockHref = '/?view=warehouse&section=stock';
const stockLabel = 'ماندهٔ فیزیکی انبارهای مجاز';
const maxMatches = 16;
const maxPhysicalRows = 1200;
const maxStockGroups = 40;

const sources = {
  products: ['محصولات و ساختار محصول', '/?view=bom'],
  'inventory-catalog': ['شناسنامهٔ کالاهای انبار', '/?view=warehouse&section=catalog'],
  'stock-items': [stockLabel, stockHref],
  warehouses: ['انبارهای مجاز', stockHref],
  'master-definitions': ['تعاریف پایهٔ تولید، دستگاه و قالب', '/?view=master-definitions'],
  'payroll-people': ['پرسنل قابل مشاهده در حقوق و حضور و غیاب', '/?view=payroll'],
  'leave-people': ['پرسنل قابل مشاهده در مرخصی', '/?view=leave'],
  'finance-accounts': ['حساب‌های مالی قابل مشاهده', '/?view=finance&finance=ledger'],
  'finance-categories': ['دسته‌بندی مالی', '/?view=finance&finance=ledger'],
  'chat-conversations': ['گفت‌وگوهای سازمانی عضو', '/?view=chat'],
} as const;

type EntityKind = keyof typeof sources;
const entityKinds = Object.keys(sources) as EntityKind[];
const stockKinds = ['products', 'inventory-catalog', 'stock-items'] as const;
type StockKind = typeof stockKinds[number];
type Identity = {id: string; code: string; name: string};
type Entity = Identity & {kind: EntityKind; detail?: string; variant?: string; catalogCode?: string; match: 'exact' | 'related' | 'alias'; alias?: string};
type SearchInput = {query: string; kinds?: EntityKind[]};
type StockInput = {kind: StockKind; code: string; warehouseCode?: string} | ({kind: 'production-stage'} & StageSelection);
type Query = {tool: typeof assistantSearchTool; input: SearchInput} | {tool: typeof assistantStockSummaryTool; input: StockInput};
export type AssistantGlobalSpec = {kind: typeof assistantGlobalEvidenceKind; version: 1; accountId: string;
  query: Query; readAt: string; fingerprint: string};

type Cohort = {sql: string; args: unknown[]};
type EntityRow = Identity & {detail: string; variant: string; rank: number};
const entity = (select: string, from: string, where: string, args: unknown[] = []): Cohort => ({
  sql: `SELECT ${select} FROM ${from} WHERE ${where}`, args,
});
const emptyDetail = "'' AS detail,'' AS variant";

export class AssistantGlobalReadError extends Error {
  constructor(readonly code: string, readonly status: number) { super(code); }
}
const invalid = () => new AssistantGlobalReadError('INVALID_ARGUMENTS', 400);
const denied = () => new AssistantGlobalReadError('ACCESS_DENIED', 403);
const tooLarge = () => new AssistantGlobalReadError('REPORT_TOO_LARGE', 413);
const missing = () => new AssistantGlobalReadError('SELECTION_NOT_FOUND', 404);
const ambiguous = () => new AssistantGlobalReadError('SELECTION_AMBIGUOUS', 409);

function shape(value: unknown, fields: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !fields.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
function text(value: unknown, max = 120) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\p{Cc}]/u.test(value)) throw invalid();
  return value.trim();
}
function normalize(value: string) {
  return latinDigits(value.normalize('NFKC')).toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/([\p{L}])(\d)/gu, '$1 $2').replace(/(\d)([\p{L}])/gu, '$1 $2')
    .replace(/[^\p{L}\p{N}-]+/gu, ' ').trim();
}
function normalizedSql(column: string) {
  return `lower(replace(replace(replace(replace(replace(replace(${normalizeTextSql(`coalesce(${column},'')`)},
    'ي','ی'),'ى','ی'),'ك','ک'),char(8204),''),char(160),''),' ',''))`;
}
function queryArgs(tool: AssistantGlobalTool, value: unknown): Query {
  if (tool === assistantSearchTool) {
    const args = shape(value, ['query', 'kinds']);
    const query = text(args.query, 160);
    const normalized = normalize(query);
    if (normalized.length < 2 || normalized.split(/\s+/).length > 10) throw invalid();
    if (args.kinds === undefined) return {tool, input:{query}};
    if (!Array.isArray(args.kinds) || !args.kinds.length || args.kinds.length > entityKinds.length ||
        !args.kinds.every((kind): kind is EntityKind => entityKinds.includes(kind))) throw invalid();
    return {tool, input:{query, kinds:entityKinds.filter(kind => args.kinds instanceof Array && args.kinds.includes(kind))}};
  }
  if (value && typeof value === 'object' && 'kind' in value && value.kind === 'production-stage') {
    const input = shape(value,['kind','name','size','warehouseCode']);
    if (typeof input.name !== 'string' || input.name.length>160 || typeof input.size !== 'string' || !/^(?:\d{1,3}(?:\/\d{1,3}){0,3})?$/.test(input.size)) throw invalid();
    const warehouseCode = input.warehouseCode === undefined ? undefined : latinDigits(text(input.warehouseCode)).toUpperCase();
    return {tool,input:{kind:'production-stage',name:input.name,size:input.size,...(warehouseCode && {warehouseCode})}};
  }
  const args = shape(value, ['kind','code','warehouseCode']);
  if (typeof args.kind !== 'string' || !stockKinds.includes(args.kind as StockKind)) throw invalid();
  const code = args.kind === 'stock-items' ? text(args.code) : latinDigits(text(args.code)).toUpperCase();
  const warehouseCode = args.warehouseCode === undefined ? undefined : latinDigits(text(args.warehouseCode)).toUpperCase();
  return {tool, input:{kind:args.kind as StockKind, code, ...(warehouseCode && {warehouseCode})}};
}

function stockScope(user: AuthUser) {
  const global = isFactoryManager(user) || isProductionManager(user) || user.roleTitle.includes('سرپرست انبارها');
  return warehouseStockViewScope(user, global);
}

async function capabilities(user: AuthUser) {
  const has = (scope: string, action: 'view'|'record'|'export' = 'view') => hasRolePermission(user, scope, action);
  const [warehouse, stock, catalog, bom, master, payroll, leave, leaveRecord, finance, financeExport, chat] = await Promise.all([
    has('warehouse'),has('warehouse:stock'),has('warehouse:catalog'),has('bom'),has('master-definitions'),has('payroll'),
    has('leave'),has('payroll','record'),has('finance'),has('finance','export'),has('chat'),
  ]);
  return {warehouseStock:warehouse && stock, catalog:warehouse && catalog, bom, master, payroll,
    leave:payroll || leave || leaveRecord, finance, financeExport, chat};
}
type Capabilities = Awaited<ReturnType<typeof capabilities>>;

function allowedKinds(access: Capabilities) {
  return entityKinds.filter(kind => ({
    products:access.bom, 'inventory-catalog':access.catalog, 'stock-items':access.warehouseStock,
    warehouses:access.warehouseStock, 'master-definitions':access.master, 'payroll-people':access.payroll,
    'leave-people':access.leave, 'finance-accounts':access.finance, 'finance-categories':access.finance, 'chat-conversations':access.chat,
  })[kind]);
}

export async function assistantGlobalDefinitions(user: AuthUser) {
  const access = await capabilities(user);
  const kinds = allowedKinds(access);
  const definitions: {name:AssistantGlobalTool; description:string; parameters:Record<string, unknown>}[] = [];
  if (kinds.length) definitions.push({name:assistantSearchTool,
    description:'جست‌وجوی ERP با عین نام، کد، خانوادۀ محصول، اجزا، ابزار، دستگاه، قالب، اشخاص، حساب و دستهٔ مجاز. ' +
      'موضوع اصلی را از سؤال جدا کن. اختیاری kinds را برای مسیر گزارش محدود کن. نام کوتاه‌تر یا املای فارسی را برای تلاش دوم امتحان کن. ' +
      'پیشنهادها شناسه یا نام مناسب ابزار گزارش و محدودهٔ دسترسی همان حساب را دارند.',
    parameters:{type:'object',properties:{query:{type:'string'},kinds:{type:'array',items:{type:'string',enum:kinds}}},
      required:['query'],additionalProperties:false}});
  if (access.warehouseStock) definitions.push({name:assistantStockSummaryTool,
    description:'ماندهٔ فیزیکی فعلی یک کالای مشخص در همهٔ انبارهای مجاز، یا فقط یک انبار انتخابی. ' +
      'با هویت پیدا‌شده از جست‌وجو فراخوانی کن. نام یا کد را حدس نزن. محصول نهایی، فله و مرحلهٔ نامشخص و واحدها را جدا نگه دار. ' +
      'stock-items از شناسهٔ همان ردیف و شناسنامهٔ مرتبط در صورت وجود استفاده می‌کند.',
    parameters:{type:'object',properties:{kind:{type:'string',enum:stockKinds.filter(k => kinds.includes(k))},code:{type:'string'},
      warehouseCode:{type:'string'}},required:['kind','code'],additionalProperties:false}});
  return definitions;
}

async function leavePeople(db: D1Database, user: AuthUser) {
  const [access, review] = await Promise.all([readLeaveAccess(db,user,'managed-leave'),readLeaveReviewContext(db,user)]);
  if (access.all) return entity('p.id,p.personnel_no AS code,p.full_name AS name,'+emptyDetail,'personnel p','1 = 1');
  const own = JSON.stringify(access.personnelIds ?? []);
  const team = JSON.stringify([...review.teamIds].filter(id => !review.subjectIds.has(id)));
  const subjects = JSON.stringify([...review.subjectIds]);
  // A reviewer-only identity requires an actual visible pending row.
  const reviewScope = `EXISTS(SELECT 1 FROM personnel_leaves l WHERE l.personnel_id=p.id AND (
    (l.status='pending_supervisor' AND p.id IN (SELECT value FROM json_each(?)) AND (?=0 OR l.created_by_user_id<>?)) OR
    (l.status='pending_manager' AND p.id NOT IN (SELECT value FROM json_each(?)) AND
      ((?='manager-request' AND p.id=?) OR (?='staff-request' AND p.id<>?)))))`;
  return entity('p.id,p.personnel_no AS code,p.full_name AS name,'+emptyDetail, 'personnel p',
    `p.id IN (SELECT value FROM json_each(?)) OR ${reviewScope}`, [own,team,Number(!review.subjectIds.size),user.id,
      subjects,review.final ?? '',factoryManagerPersonnelId,review.final ?? '',factoryManagerPersonnelId]);
}

async function cohort(db: D1Database, user: AuthUser, kind: EntityKind, access: Capabilities): Promise<Cohort> {
  const scoped = stockScope(user);
  switch (kind) {
    case 'products': return entity('id,code,name,family AS detail,variant','products','is_active=1');
    case 'warehouses': return entity("w.id,w.code,w.name,w.warehouse_type AS detail,'' AS variant",'warehouses w',
      'w.is_active=1 AND '+scoped.sql,scoped.args);
    case 'inventory-catalog': return entity("c.id,c.code,c.name,c.category AS detail,'' AS variant",'inventory_catalog c',
      `c.is_active=1 AND (?=1 OR EXISTS(SELECT 1 FROM warehouses w WHERE w.is_active=1 AND ${scoped.sql} AND (
        EXISTS(SELECT 1 FROM inventory_items i WHERE i.warehouse_id=w.id AND i.catalog_item_id=c.id) OR
        EXISTS(SELECT 1 FROM warehouse_catalog_assignments a WHERE a.warehouse_id=w.id AND a.catalog_item_id=c.id))))`,
      [scoped.args[0],...scoped.args]);
    case 'stock-items': return entity(`i.id,i.id AS code,i.item_name AS name,w.code AS detail,COALESCE(c.code,'') AS variant`,
      'inventory_items i JOIN warehouses w ON w.id=i.warehouse_id LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id',
      'w.is_active=1 AND '+scoped.sql,scoped.args);
    case 'master-definitions': {
      const source = operationalDiscoverySource(user, 'settings/master-definitions');
      if (!source) throw denied();
      const args: unknown[] = [];
      const where = resourcePredicate(source.resource, source.reader, args);
      return entity("r.id,r.code,r.name,r.category AS detail,'' AS variant",'master_definitions r',`r.is_active=1 AND ${where}`,args);
    }
    case 'payroll-people': return entity('id,personnel_no AS code,full_name AS name,'+emptyDetail,'personnel','1=1');
    case 'leave-people': return leavePeople(db,user);
    case 'finance-accounts': return entity("id,id AS code,name,account_type AS detail,'' AS variant",'finance_accounts',
      "account_type<>'petty_cash' OR ?=1 OR created_by_user_id=?",[Number(access.financeExport),user.id]);
    case 'finance-categories': return entity('id,name AS code,name,'+emptyDetail,'master_definitions',"category='finance_expense_category' AND is_active=1");
    case 'chat-conversations': return entity('c.id,c.id AS code,c.title AS name,'+emptyDetail,'conversation_members m JOIN conversations c ON c.id=m.conversation_id',
      'm.user_id=?',[user.id]);
  }
}

async function exactEntity(db: D1Database, scope: Cohort, value: string, field: 'id'|'code'): Promise<Identity | null> {
  const column = field === 'id' ? 'id' : 'upper(trim(code))';
  const {results} = await db.prepare(`SELECT id,code,name FROM (${scope.sql}) WHERE ${column}=? ORDER BY id LIMIT 2`)
    .bind(...scope.args,field === 'id' ? value : latinDigits(value).toUpperCase()).all<Identity>();
  if (results.length > 1) throw ambiguous();
  return results[0] ?? null;
}

export async function readAssistantCanonicalEntity(request: Request, kind: AssistantAliasKind, value: string, field: 'id'|'code' = 'id') {
  const user = await requireSessionUser(request);
  const db = getRuntimeD1();
  const access = await capabilities(user);
  if (!allowedKinds(access).includes(kind)) return null;
  try {
    return await exactEntity(db,await cohort(db,user,kind,access),text(value,field==='id'?160:120),field);
  } catch (error) {
    if (error instanceof AssistantGlobalReadError && error.code === 'SELECTION_AMBIGUOUS') return null;
    throw error;
  }
}

async function findRows(db: D1Database, scope: Cohort, value: string, kind: EntityKind): Promise<{rank:number;item:Entity}[]> {
  const terms = normalize(value).split(/\s+/);
  const compact = terms.join('');
  // Bound matches in SQL. Names and codes remain data, including '%' and '_'.
  const name = normalizedSql('name'), code = normalizedSql('code'), detail = normalizedSql('detail'), variant = normalizedSql('variant');
  const id = normalizedSql('id');
  const words = terms.map(() => `instr(haystack,?)>0`).join(' AND ');
  const {results} = await db.prepare(`WITH candidates AS (${scope.sql}), search AS (
    SELECT *,${name} AS nameKey,${code} AS codeKey,${detail} AS detailKey,${id} AS idKey,
      ${name}||' '||${code}||' '||${detail}||' '||${variant} AS haystack FROM candidates)
    SELECT id,code,name,detail,variant,CASE WHEN idKey=? OR codeKey=? OR nameKey=? THEN 0 WHEN detailKey=? THEN 1 ELSE 2 END AS rank
    FROM search WHERE idKey=? OR (${words}) ORDER BY rank,code,id LIMIT ?`)
    .bind(...scope.args,compact,compact,compact,compact,compact,...terms,maxMatches+1).all<EntityRow>();
  return results.map(({rank,detail,variant,id,code,name}) => ({
    rank, item: {kind,id,code,name,...(detail && {detail}),...
      (variant && kind === 'products' && {variant}), ...(variant && kind === 'stock-items' && {catalogCode:variant}),
      match:rank===0?'exact':'related'} satisfies Entity,
  }));
}

function citation(kind: EntityKind, readAt: string): AssistantSource {
  const [label,href] = sources[kind];
  return {label,href,readAt};
}

async function linkedIdentities(db: D1Database, user: AuthUser, access: Capabilities, matches: Entity[]) {
  if (!access.bom || !access.catalog) return [];
  const products = matches.filter(row => row.kind === 'products' && row.match !== 'related').map(row => row.id);
  const catalog = matches.filter(row => row.kind === 'inventory-catalog' && row.match !== 'related').map(row => row.id);
  if (!products.length && !catalog.length) return [];
  const visible = await cohort(db,user,'inventory-catalog',access);
  const rows = await db.prepare(`WITH catalog AS (${visible.sql}), pairs AS (
    SELECT c.id AS catalogId, c.code AS itemCode,c.name AS itemName,p.id AS productId,p.code AS productCode,p.name AS productName,
      COALESCE((SELECT e.product_id FROM catalog_identity_events e WHERE e.catalog_item_id=c.id ORDER BY e.revision DESC LIMIT 1),'') AS mapped
    FROM catalog c CROSS JOIN products p WHERE p.is_active=1 AND
      (c.id IN (SELECT value FROM json_each(?)) OR p.id IN (SELECT value FROM json_each(?))))
    SELECT itemCode,itemName,productCode,productName,CASE WHEN mapped=productId OR mapped='' AND upper(itemCode)=upper(productCode)
      THEN 'stock-identity' ELSE 'active-bom-component' END AS relation FROM pairs WHERE
      (mapped=productId OR mapped='' AND upper(itemCode)=upper(productCode)) OR EXISTS(
        SELECT 1 FROM bom_revisions r JOIN bom_lines l ON l.bom_revision_id=r.id
        WHERE r.product_id=pairs.productId AND r.status='active' AND l.catalog_item_id=pairs.catalogId)
    ORDER BY productCode,itemCode,catalogId LIMIT 8`)
    .bind(...visible.args,JSON.stringify(catalog),JSON.stringify(products)).all<{
      itemCode:string;itemName:string;productCode:string;productName:string;relation:'stock-identity'|'active-bom-component';
    }>();
  return rows.results;
}

async function discover(db: D1Database, user: AuthUser, input: SearchInput, readAt: string) {
  const access = await capabilities(user);
  const allowed = allowedKinds(access);
  const kinds = allowed.filter(kind => !input.kinds || input.kinds.includes(kind));
  if (!kinds.length) throw denied();
  const cohorts = new Map(await Promise.all(kinds.map(async kind => [kind,await cohort(db,user,kind,access)] as const)));
  const rows = (await Promise.all([...cohorts].map(([kind,scope]) => findRows(db,scope,input.query,kind)))).flat();
  const {findAssistantAliasRefs,matchesAssistantAliasTarget} = await import('./erp-assistant-aliases');
  const refs = await findAssistantAliasRefs(user.id,input.query);
  for (const ref of refs) {
    const candidate = cohorts.get(ref.kind);
    if (!candidate || !(ref.targetId || ref.targetCode)) continue;
    try {
      const target = await exactEntity(db,candidate,ref.targetId ?? ref.targetCode!,ref.targetId?'id':'code');
      if (target && matchesAssistantAliasTarget(ref,target)) rows.unshift({rank:0,item:{...target,kind:ref.kind,match:'alias',alias:ref.alias}});
    } catch (error) {
      if (!(error instanceof AssistantGlobalReadError) || error.code !== 'SELECTION_AMBIGUOUS') throw error;
    }
  }
  const seen = new Set<string>();
  const matches = rows.sort((a,b) => a.rank-b.rank).flatMap(({item}) => {
    const key = JSON.stringify([item.kind,item.id]);
    if (seen.has(key)) return [];
    seen.add(key);
    return [item];
  });
  const selected = matches.slice(0,maxMatches);
  const relations = await linkedIdentities(db,user,access,selected);
  const matchedKinds = [...new Set(selected.map(row => row.kind))];
  if (relations.length) matchedKinds.push('products','inventory-catalog');
  const [workspaces,sensitive] = await Promise.all([workspaceReportCapabilities(user),sensitiveReportCapabilities(user)]);
  const needle = normalize(input.query);
  const areas = [
    ...operationalReportCapabilities(user).map(({resource,label,filters}) => ({tool:'operational_report',resource,label,filters})),
    ...workspaces.map(resource => ({tool:'workspace_report',resource,label:workspaceReportDefinitions[resource].label})),
    ...sensitive.map(({dataset,label}) => ({tool:'sensitive_report',resource:dataset,label})),
  ].filter(({resource,label}) => normalize(resource).includes(needle) || normalize(label).includes(needle));
  const sourceList = [...new Map(matchedKinds.map(kind => citation(kind,readAt)).map(source => [source.href,source])).values()];
  return {data:{matches:selected,relations,more:matches.length>maxMatches,areas,readAt}, sourceList};
}

type Warehouse = {id:string;code:string;name:string;type:string};
type PhysicalRow = {id:string;warehouseId:string;catalogId:string;catalogCode:string;name:string;unit:string;
  quantity:number;bulk:number;finished:number};
const finishedWarehouse = (warehouse: Warehouse) => warehouse.type === 'finished' || ['WH-FIN','WH-FP'].includes(warehouse.code);

type NamedStockSelection =
  | {state:'read'; warehouseId:string; args:{kind:StockKind; code:string; warehouseCode:string}}
  | {state:'warehouse-missing'|'warehouse-ambiguous'|'item-missing'|'item-ambiguous'};

export async function resolveAssistantNamedStock(request: Request, selection:{item:string;warehouse:string}): Promise<NamedStockSelection> {
  const user = await requireSessionUser(request);
  const access = await capabilities(user);
  if (!access.warehouseStock) throw denied();
  const db = getRuntimeD1();
  const scope = stockScope(user);
  const value = (name:string) => normalize(name).replaceAll(' ','');
  const findWarehouses = async (name:string) => {
    const key=value(name);
    const {results}=await db.prepare(`SELECT w.id,w.code FROM warehouses w WHERE w.is_active=1 AND ${scope.sql}
      AND (${normalizedSql('w.id')}=? OR ${normalizedSql('w.code')}=? OR ${normalizedSql('w.name')} IN (?,?)
        OR (?=1 AND (w.warehouse_type='finished' OR w.code IN ('WH-FIN','WH-FP'))))
      ORDER BY w.id LIMIT 2`).bind(...scope.args,key,key,key,value('انبار '+name),Number(['محصولنهایی','محصولاتنهایی'].includes(key)))
      .all<Pick<Warehouse,'id'|'code'>>();
    return results;
  };
  let warehouses=await findWarehouses(selection.warehouse);
  const currentWarehouse=selection.warehouse.replace(/\s+(?:امروز|الان|همین حالا)$/u,'');
  if (!warehouses.length && currentWarehouse!==selection.warehouse) warehouses=await findWarehouses(currentWarehouse);
  if (warehouses.length !== 1) return {state:warehouses.length ? 'warehouse-ambiguous' : 'warehouse-missing'};
  const warehouse=warehouses[0];
  const findItem = async (item:string) => {
    const key=value(item);
    const {results} = await db.prepare(`WITH candidates AS (
      SELECT i.id,c.id AS catalogId,${normalizedSql('i.id')} AS rowKey,${normalizedSql('c.id')} AS catalogKey,
        ${normalizedSql('c.code')} AS codeKey,${normalizedSql('c.name')} AS nameKey,${normalizedSql('i.item_name')} AS stockNameKey
      FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id
      LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
      WHERE w.is_active=1 AND ${scope.sql} AND w.id=?), matches AS (
      SELECT id,catalogId,CASE WHEN rowKey=? THEN 0 WHEN catalogKey=? OR codeKey=? THEN 1 WHEN catalogId IS NOT NULL THEN 2 ELSE 3 END AS rank FROM candidates
      WHERE rowKey=? OR stockNameKey=? OR catalogId IS NOT NULL AND (catalogKey=? OR codeKey=? OR nameKey=?))
      SELECT MIN(id) AS id, MIN(rank) AS rank FROM matches GROUP BY catalogId,CASE WHEN catalogId IS NULL THEN id END
      ORDER BY rank,id LIMIT 2`).bind(...scope.args,warehouse.id,key,key,key,key,key,key,key,key)
      .all<{id:string;rank:number}>();
    return results;
  };
  let items=await findItem(selection.item);
  const unqualifiedItem=selection.item.replace(/^(?:کالا|کالای)\s+/,'');
  if (!items.length && unqualifiedItem!==selection.item) items=await findItem(unqualifiedItem);
  if (!items.length) {
    const kinds=allowedKinds(access).filter(kind=>kind==='products' || kind==='inventory-catalog');
    if (!kinds.length) return {state:'item-missing'};
    const {data}=await discover(db,user,{query:selection.item,kinds},new Date().toISOString());
    const aliasKeys=[value(selection.item),value(unqualifiedItem)];
    const aliases=data.matches.filter(match=>match.match==='alias' && match.alias && aliasKeys.includes(value(match.alias)));
    if (aliases.length>1) return {state:'item-ambiguous'};
    const match=aliases[0];
    if (!match || (match.kind!=='products' && match.kind!=='inventory-catalog')) return {state:'item-missing'};
    return {state:'read',warehouseId:warehouse.id,args:{kind:match.kind,code:match.code,warehouseCode:warehouse.code}};
  }
  if (items[1]?.rank===items[0].rank) return {state:'item-ambiguous'};
  return {state:'read',warehouseId:warehouse.id,args:{kind:'stock-items',code:items[0].id,warehouseCode:warehouse.code}};
}

async function readyStockIds(db: D1Database, productCode: string, catalogCode: string) {
  const ready = readyProducts.find(row => productCode ? row.code===productCode.toUpperCase() :
    row.bulkCodes.includes(catalogCode) || (row.outputCodes ?? [row.outputCode]).includes(catalogCode));
  if (!ready) return {bulk:'',output:''};
  const outputCodes = ready.outputCodes ?? [ready.outputCode];
  const codes = [...new Set([...ready.bulkCodes,...outputCodes])];
  const {results} = await db.prepare(`SELECT id,code,base_unit,is_active FROM inventory_catalog
    WHERE upper(code) IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(codes))
    .all<{id:string;code:string;base_unit:string;is_active:number}>();
  const bulk = uniqueReadyProductCatalog(results,ready.bulkCodes,ready.legacyCatalogId);
  const output = uniqueReadyProductCatalog(results,outputCodes,ready.legacyCatalogId);
  return {bulk:bulk?.base_unit==='عدد' ? bulk.id : '',output:output?.base_unit==='عدد' ? output.id : ''};
}

async function summarize(db: D1Database, user: AuthUser, input: StockInput, readAt: string) {
  const access=await capabilities(user);
  if (!access.warehouseStock) throw denied();
  if (input.kind === 'production-stage') {
    const canReadRecipe = access.bom || await hasRolePermission(user,'module','view');
    const stage = await readStageStock(db,stockScope(user),input,canReadRecipe);
    if (stage.status !== 'found') throw new AssistantGlobalReadError(stage.status === 'ambiguous' ? 'STAGE_AMBIGUOUS' : 'STAGE_MISSING',409);
    return {data:{...stage.data,readAt},sourceList:[{label:stockLabel,href:stockHref,readAt}]};
  }
  if (!allowedKinds(access).includes(input.kind)) throw denied();
  const scoped=stockScope(user);
  const {results:warehouses}=await db.prepare(`SELECT w.id,w.code,w.name,w.warehouse_type AS type FROM warehouses w
    WHERE w.is_active=1 AND ${scoped.sql} AND (?='' OR upper(w.code)=?) ORDER BY w.code,w.id LIMIT 101`)
    .bind(...scoped.args,input.warehouseCode ?? '',input.warehouseCode ?? '').all<Warehouse>();
  if (!warehouses.length) throw denied();
  if (warehouses.length>100) throw tooLarge();
  const byWarehouse=new Map(warehouses.map(warehouse=>[warehouse.id,warehouse]));
  const identityScope=await cohort(db,user,input.kind,access);
  const subject=await exactEntity(db,identityScope,input.code,input.kind==='stock-items'?'id':'code');
  if (!subject) throw missing();

  const product=input.kind==='products'?subject:null;
  const finishedIds=[...byWarehouse.values()].filter(finishedWarehouse).map(row=>row.id);
  const finished=product && finishedIds.length ? await readFinishedStockRows(db,user,product,finishedIds,false,{allowLegacyName:false}) : null;
  const positiveFinished=new Set(finished?.rows.map(row=>row.id));
  const seed = input.kind==='stock-items' ? await db.prepare(`SELECT i.catalog_item_id AS catalogId,c.code AS catalogCode FROM inventory_items i
    JOIN warehouses w ON w.id=i.warehouse_id LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id
    WHERE i.id=? AND w.is_active=1 AND ${scoped.sql}`)
    .bind(subject.id,...scoped.args).first<{catalogId:string;catalogCode:string|null}>() : null;
  const catalogId=input.kind==='inventory-catalog'?subject.id:seed?.catalogId ?? '';
  const ready=await readyStockIds(db,product?.code ?? '',input.kind==='inventory-catalog'?subject.code:seed?.catalogCode ?? '');
  const productMatch = product ? `(x.productId=? OR x.id IN (SELECT value FROM json_each(?)) OR
    (x.productId='' AND ((x.catalogId IN (?,?) AND x.catalogId<>'') OR (x.catalogActive=1 AND x.catalogUnit=x.unit AND upper(x.catalogCode)=?))))`
    : "(x.catalogId=? AND x.catalogId<>'' OR x.id=?)";
  const queryParams = product ? [product.id,JSON.stringify([...positiveFinished]),ready.bulk,ready.output,product.code.toUpperCase()]
    : [catalogId,input.kind==='stock-items'?subject.id:''];
  const {results} = await db.prepare(`WITH stock AS (
    SELECT i.id,i.warehouse_id AS warehouseId,COALESCE(i.catalog_item_id,'') AS catalogId,COALESCE(c.code,'') AS catalogCode,
    i.item_name AS name,i.unit,i.current_qty AS quantity,c.is_active AS catalogActive,c.base_unit AS catalogUnit,
    COALESCE((SELECT e.product_id FROM catalog_identity_events e WHERE e.catalog_item_id=c.id ORDER BY e.revision DESC LIMIT 1),'') AS productId
    FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id
    WHERE w.is_active=1 AND ${scoped.sql} AND w.id IN (SELECT value FROM json_each(?)))
    SELECT x.id,x.warehouseId,x.catalogId,x.catalogCode,x.name,x.unit,x.quantity,
    (x.catalogId=? AND x.catalogId<>'' AND x.unit='عدد') AS bulk,
    ((x.catalogId=? AND x.catalogId<>'' AND x.unit='عدد') OR x.productId<>'' OR EXISTS(SELECT 1 FROM products p
      WHERE p.is_active=1 AND upper(p.code)=upper(x.catalogCode) AND x.catalogActive=1 AND x.unit=x.catalogUnit)) AS finished
    FROM stock x WHERE ${productMatch} ORDER BY x.warehouseId,x.id LIMIT ?`)
    .bind(...scoped.args,JSON.stringify(warehouses.map(w=>w.id)),ready.bulk,ready.output,...queryParams,maxPhysicalRows+1).all<PhysicalRow>();
  if (results.length>maxPhysicalRows) throw tooLarge();
  if (results.some(row=>typeof row.quantity!=='number' || !Number.isFinite(row.quantity) || !row.unit.trim())) {
    throw new AssistantGlobalReadError('DATA_CHANGED',409);
  }
  type Stage = 'finished'|'bulk'|'unclassified';
  type Group = {warehouseCode:string;warehouseName:string;itemCode:string;itemName:string;stage:Stage;unit:string;quantity:number;stockRows:number};
  const groups=new Map<string,Group>();
  for (const row of results) {
    const warehouse=byWarehouse.get(row.warehouseId);
    if (!warehouse) throw denied();
    const stage:Stage=finishedWarehouse(warehouse) && (positiveFinished.has(row.id) || row.finished)
      ? 'finished' : warehouse.code==='WH-PACK' && row.bulk ? 'bulk' : 'unclassified';
    const key=JSON.stringify([warehouse.id,row.catalogId || row.id,stage,row.unit]);
    const group=groups.get(key) ?? {warehouseCode:warehouse.code,warehouseName:warehouse.name,itemCode:row.catalogCode,
      itemName:row.name,stage,unit:row.unit,quantity:0,stockRows:0};
    group.quantity+=row.quantity;
    group.stockRows+=1;
    groups.set(key,group);
  }
  if (groups.size>maxStockGroups) throw tooLarge();
  const order:Stage[]=['finished','bulk','unclassified'];
  const rows=[...groups.values()].sort((a,b)=>order.indexOf(a.stage)-order.indexOf(b.stage) || a.warehouseCode.localeCompare(b.warehouseCode));
  const totals=new Map<string,{stage:Stage;unit:string;quantity:number}>();
  for (const row of rows) {
    row.quantity=roundStock(row.quantity);
    const key=JSON.stringify([row.stage,row.unit]);
    const total=totals.get(key) ?? {stage:row.stage,unit:row.unit,quantity:0};
    total.quantity+=row.quantity;
    totals.set(key,total);
  }
  for (const total of totals.values()) total.quantity=roundStock(total.quantity);
  return {data:{subject,rows,totals:[...totals.values()],stockRows:results.length,warehouseCount:warehouses.length,
    stockState:results.length?'recorded':'no-linked-rows',readAt},sourceList:[{label:stockLabel,href:stockHref,readAt}]};
}

function roundStock(value: number) {
  const scaled=Math.round(value*1e6);
  if (!Number.isSafeInteger(scaled)) throw tooLarge();
  return scaled/1e6;
}

async function readResult(request: Request, query: Query, readAt: string,
  action: 'view'|'export'|'print' = 'view', requestedFormats: readonly AssistantFileFormat[] = []) {
  request.signal.throwIfAborted();
  const user=await requireSessionUser(request);
  const canOutput=(operation:'export'|'print')=>hasRolePermission(user,inventoryOutputScopeFor(user,operation),operation);
  if (action !== 'view' && (query.tool !== assistantStockSummaryTool || !await canOutput(action))) throw denied();
  const db=getRuntimeD1();
  const result=query.tool===assistantSearchTool ? await discover(db,user,query.input,readAt) : await summarize(db,user,query.input,readAt);
  const formats = query.tool === assistantStockSummaryTool && requestedFormats.length
    ? (await Promise.all(requestedFormats.map(async format =>
      await canOutput(format === 'xlsx' ? 'export' : 'print') ? format : null)))
      .filter(format => format !== null)
    : [];
  request.signal.throwIfAborted();
  const bytes=new TextEncoder().encode(JSON.stringify(result));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  const fingerprint=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  const access:AssistantGlobalSpec={kind:assistantGlobalEvidenceKind,version:1,accountId:user.id,query,readAt,fingerprint};
  return {output:{tool:query.tool,data:result.data},sourceList:result.sourceList,access,formats};
}

export async function readAssistantGlobalTool(request: Request, tool: AssistantGlobalTool, input: unknown,
  formats: readonly AssistantFileFormat[] = []) {
  return readResult(request,queryArgs(tool,input),new Date().toISOString(),'view',formats);
}

export function parseAssistantGlobalSpec(value: unknown): AssistantGlobalSpec {
  const spec=shape(value,['kind','version','accountId','query','readAt','fingerprint']);
  const query=shape(spec.query,['tool','input']);
  if (spec.kind!==assistantGlobalEvidenceKind || spec.version!==1 ||
    (query.tool!==assistantSearchTool && query.tool!==assistantStockSummaryTool) || typeof spec.readAt!=='string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(spec.readAt) || !Number.isFinite(Date.parse(spec.readAt)) ||
    typeof spec.fingerprint!=='string' || !/^[0-9a-f]{64}$/.test(spec.fingerprint)) throw invalid();
  return {kind:assistantGlobalEvidenceKind,version:1,accountId:text(spec.accountId),query:queryArgs(query.tool,query.input),
    readAt:spec.readAt,fingerprint:spec.fingerprint};
}

async function authorizeAssistantGlobalSpec(request: Request, value: unknown, action: 'view'|'export'|'print') {
  const spec=parseAssistantGlobalSpec(value);
  const latest=await readResult(request,spec.query,spec.readAt,action);
  if (latest.access.accountId !== spec.accountId) throw denied();
  if (latest.access.fingerprint !== spec.fingerprint) throw new AssistantGlobalReadError('DATA_CHANGED',409);
  return latest.output.data;
}

export async function recheckAssistantGlobalSpec(request: Request, value: unknown, action: 'view'|'export'|'print' = 'view') {
  try {
    await authorizeAssistantGlobalSpec(request,value,action);
    return true;
  } catch { return false; }
}

export async function loadAssistantGlobalStockReport(request: Request, spec: unknown, format: AssistantFileFormat): Promise<AssistantReport> {
  const data = await authorizeAssistantGlobalSpec(request,spec,format === 'xlsx' ? 'export' : 'print');
  if (!('rows' in data)) throw invalid();
  const stage = {finished:'محصول نهایی',bulk:'فله',preproduction:'پیش‌تولید',unclassified:'نامشخص'};
  const sizeCells: Record<string,string> = 'sizes' in data ? { sizes: data.sizes } : {};
  return {
    title: 'موجودی ' + data.subject.name,
    readAt: data.readAt, sourceLabel: stockLabel,
    columns: [
      {key:'warehouse',label:'انبار',type:'text'}, {key:'itemCode',label:'کد کالا',type:'text'},
      {key:'itemName',label:'کالا',type:'text'}, {key:'stage',label:'مرحله',type:'text'},
      ...('sizes' in data ? [stageSizeColumn] : []), {key:'unit',label:'واحد',type:'text'}, {key:'quantity',label:'موجودی',type:'number'},
    ],
    rows:[
      ...data.rows.map(row => ({warehouse:row.warehouseName,itemCode:row.itemCode,itemName:row.itemName,
        ...sizeCells,stage:stage[row.stage],unit:row.unit,quantity:row.quantity})),
      ...data.totals.map(total => ({...sizeCells,warehouse:'جمع',itemCode:'',itemName:'',stage:stage[total.stage],
        unit:total.unit,quantity:total.quantity})),
    ],
  };
}
