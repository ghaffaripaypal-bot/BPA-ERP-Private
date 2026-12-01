import { latinDigits } from '../lib/production-period.mjs';
import type { AssistantReport } from '../lib/erp-assistant-report';

export type StageSelection = { name: string; size: string; warehouseCode?: string };
type Scope = { sql: string; args: unknown[] };
type Row = { id: string; code: string; warehouseCode: string; warehouseName: string; name: string; version: string;
  entityKey: string; unit: string; quantity: number; parents: string };

function words(value: string) {
  return latinDigits(value.normalize('NFKC')).toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[‌ـ]/g,' ').replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(/\s+/)
    .map(word => word === 'درب' ? 'در' : word);
}

export function productionStageQuestion(question: string): StageSelection | null {
  const tokens = words(question);
  if (!tokens.some(word => /^(?:موجودی|مانده|stock|moj[o,u]+di[e,y]?)$/.test(word))) return null;
  const normalized = tokens.join(' ').replace(/(?:پیش\s*تولید|pish\s*tolid[e]?|pishtolid[e]?|preproduction)/,'پیش تولید');
  if (!normalized.includes('پیش تولید')) return null;
  const ignore = /^(?:پیش|تولید|موجودی|مانده|stock|moj[o,u]+di[e,y]?|از|چند|عدد|است|چقدره?|چنده|رو|را|بگو|برای|سایز|size|cheghad[e,r]*|chand(?:ta|e)?|bego)$/;
  const equivalents: Record<string,string> = { dar:'در', dare:'در', darb:'در', darbe:'در', canula:'کانولا', cannula:'کانولا', kanula:'کانولا' };
  const names = normalized.split(' ').filter(token => !ignore.test(token) && !/^\d+$/.test(token)).map(token => equivalents[token] ?? token);
  const sizes = normalized.split(' ').filter(token => /^\d+$/.test(token));
  return { name: names.join(' '), size: sizes.join('/') };
}

function documentedSizes(name: string) {
  return [...latinDigits(name).matchAll(/(?:سایز|size)\s*(\d+(?:\s*[-–/]\s*\d+)*)/gi)]
    .flatMap(match => match[1].split(/[-–/]/).map(value => value.trim()));
}

const empty = 'برای این نام و سایز، ردیف پیش‌تولید با هویت قابل تأیید در انبارهای مجاز پیدا نشد.';

export async function readStageStock(db: D1Database, scope: Scope, selection: StageSelection, canReadRecipe: boolean) {
  const terms = words(selection.name);
  const sizes = selection.size ? selection.size.split('/') : [];
  if (!terms[0]) return { status:'ambiguous' as const, message:'نام قطعهٔ پیش‌تولید را هم بنویسید.' };
  const {results} = await db.prepare(`SELECT i.id,coalesce(c.code,'') AS code,w.code AS warehouseCode,w.name AS warehouseName,
    e.name,e.version_id AS version,e.entity_key AS entityKey,i.unit,i.current_qty AS quantity,
    CASE WHEN ?=1 THEN (SELECT json_group_array(parent.name) FROM assembly_flow_inputs recipe
     JOIN assembly_flow_entities parent ON parent.version_id=recipe.version_id AND parent.entity_key=recipe.parent_key
     WHERE recipe.version_id=e.version_id AND recipe.component_key=e.entity_key) ELSE '[]' END AS parents
    FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id
    JOIN assembly_flow_stock_entities link ON link.item_id=i.id
    JOIN assembly_flow_entities member ON member.version_id=link.version_id AND member.entity_key=link.entity_key
    LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
    JOIN assembly_flow_entities e ON e.version_id=member.version_id AND e.family=member.family AND e.kind='module'
     AND e.entity_key NOT LIKE 'count-baseline:%' AND e.entity_key NOT LIKE 'count-addendum:%'
     AND (e.entity_key=member.entity_key OR (e.name=member.name AND member.kind='module'
       AND member.catalog_id=c.id AND member.catalog_code=c.code AND c.base_unit=i.unit AND member.unit=i.unit AND (
         (member.entity_key LIKE 'count-baseline:%' AND member.stock_status='approved_count_baseline' AND i.item_category='assembly_count_baseline')
         OR (member.entity_key LIKE 'count-addendum:%' AND member.stock_status='approved_count_addendum' AND i.item_category='assembly_stock_addendum'))))
    WHERE w.is_active=1 AND ${scope.sql} AND (?='' OR upper(w.code)=?) AND replace(replace(e.name,' ',''),char(8204),'') LIKE '%پیشتولید%'
    ORDER BY e.version_id,e.entity_key,w.code,i.id LIMIT 3001`).bind(Number(canReadRecipe),...scope.args,selection.warehouseCode ?? '',selection.warehouseCode ?? '').all<Row>();
  if (results.length>3000) return { status:'ambiguous' as const, message:'تعداد ردیف‌های قابل بررسی زیاد است. انبار و نام دقیق مرحله را مشخص کنید.' };
  const groups = new Map<string,{ rows: Row[]; sizes: string[] }>();
  for (const row of results) {
    const name = words(row.name);
    if (!terms.every(term => name.includes(term))) continue;
    const directSizes = documentedSizes(row.name);
    const documented = directSizes.length ? directSizes : (JSON.parse(row.parents) as string[]).flatMap(documentedSizes);
    if (!sizes.every(size => documented.includes(size))) continue;
    const key = JSON.stringify([row.version,row.entityKey]);
    const entry = groups.get(key) ?? { rows:[], sizes:[...new Set(documented)].sort((a,b)=>Number(a)-Number(b)) };
    entry.rows.push(row);
    groups.set(key,entry);
  }
  if (!groups.size) return { status:'missing' as const, message:empty };
  if (groups.size!==1) return { status:'ambiguous' as const, message:'چند مرحله با این مشخصات پیدا شد. نام کامل مرحله یا سایز را مشخص کنید.' };
  const group = [...groups.values()][0];
  const sizesLabel = group.sizes.join('، ');
  const name = group.rows[0].name;
  const rows = new Map<string,{warehouseCode:string;warehouseName:string;itemCode:string;itemName:string;stage:'preproduction';unit:string;quantity:number;stockRows:number}>();
  const totals = new Map<string,{stage:'preproduction';unit:string;quantity:number}>();
  for (const row of group.rows) {
    if (!Number.isFinite(row.quantity) || !row.unit.trim()) throw Error('INVALID_STAGE_BALANCE');
    const key = JSON.stringify([row.warehouseCode,row.code,row.unit]);
    const value = rows.get(key) ?? {warehouseCode:row.warehouseCode,warehouseName:row.warehouseName,itemCode:row.code,
      itemName:name,stage:'preproduction',unit:row.unit,quantity:0,stockRows:0};
    value.quantity+=row.quantity; value.stockRows++; rows.set(key,value);
    const total = totals.get(row.unit) ?? {stage:'preproduction',unit:row.unit,quantity:0};
    total.quantity+=row.quantity; totals.set(row.unit,total);
  }
  const codes = [...new Set(group.rows.map(row=>row.code).filter(Boolean))];
  return { status:'found' as const, data:{
    subject:{id:group.rows[0].entityKey,name,code:codes.join('، ')},sizes:sizesLabel,rows:[...rows.values()],totals:[...totals.values()],
    stockRows:group.rows.length,warehouseCount:new Set(group.rows.map(row=>row.warehouseCode)).size,stockState:'recorded' as const,
  } };
}

export const stageSizeColumn: AssistantReport['columns'][number] = {key:'sizes',label:'سایزهای مستند مرحله',type:'text'};
