import {latinDigits,normalizeDateSql} from './production-period.mjs';
import {normalizeReportBound,reportRangeError} from './management-report-filters.mjs';
import {parseReportDate} from './daily-work-report.mjs';

const defaults={type:'all',warehouseId:'',catalogItemId:'',from:'',to:'',q:'',sort:'date',direction:'desc'};
const types=['all','in','out','transfer','other'];
const sorts=['type','date','warehouse','item','quantity','lot','requester','deliverer','keeper'];
const keyFor=(key,prefix)=>prefix?prefix+key[0].toUpperCase()+key.slice(1):key;

export function readWarehouseLedgerFilters(params,prefix='') {
 const filters={...defaults};let error='';
 for(const key of Object.keys(defaults)) {
  const values=params.getAll(keyFor(key,prefix));
  if(values.length>1)error='پارامتر تکراری فیلتر گردش معتبر نیست.';
  if(values.length)filters[key]=values[0];
 }
 filters.q=filters.q.slice(0,100);
 filters.from=normalizeReportBound(filters.from.trim().replaceAll('-','/'));
 filters.to=normalizeReportBound(filters.to.trim().replaceAll('-','/'));
 if(!types.includes(filters.type)||!sorts.includes(filters.sort)||!['asc','desc'].includes(filters.direction))error='نوع یا ترتیب فیلتر گردش معتبر نیست.';
 if([filters.warehouseId,filters.catalogItemId].some(id=>id.length>200))error='شناسهٔ فیلتر گردش معتبر نیست.';
 error=error||reportRangeError(filters.from,filters.to);
 return {filters,error};
}

export function writeWarehouseLedgerFilters(params,filters,prefix='') {
 const next=new URLSearchParams(params);
 for(const key of Object.keys(defaults)) {
  const name=keyFor(key,prefix);next.delete(name);
  if(filters[key]!==defaults[key])next.set(name,filters[key]);
 }
 return next;
}

// Transfer numbers are an explicit existing document reference, never a prefix.
// Ambiguous repeated direction/warehouse references remain unclassified.
export const warehouseTransferEvidenceSql=`EXISTS (SELECT 1 FROM warehouse_transfers t
 WHERE t.transfer_no=m.reference_no AND m.reference_no<>'' AND t.quantity=m.quantity
 AND t.unit=m.unit AND t.lot_number=m.lot_number
 AND ((((m.movement_type='out' AND t.status IN ('dispatched','received','returning','returned'))
   OR (m.movement_type='return' AND t.status='returned' AND m.id='MOV-RETURN-'||t.id)) AND t.dispatched_at<>''
   AND t.source_warehouse_id=m.warehouse_id AND t.item_id=m.item_id
   AND EXISTS (SELECT 1 FROM inventory_items source WHERE source.id=t.item_id
     AND source.warehouse_id=t.source_warehouse_id AND source.unit=t.unit AND source.lot_number=t.lot_number))
 OR (m.movement_type='in' AND t.status='received' AND t.received_at<>'' AND t.target_warehouse_id=m.warehouse_id
   AND EXISTS (SELECT 1 FROM inventory_items source JOIN inventory_items target ON target.id=m.item_id
     JOIN inventory_catalog c ON c.id=source.catalog_item_id AND c.id=target.catalog_item_id
     WHERE source.id=t.item_id AND source.warehouse_id=t.source_warehouse_id AND target.warehouse_id=m.warehouse_id
       AND source.unit=t.unit AND target.unit=t.unit AND source.lot_number=t.lot_number AND target.lot_number=t.lot_number)))
 AND (SELECT COUNT(*) FROM inventory_movements peer WHERE peer.reference_no=m.reference_no
   AND peer.movement_type=m.movement_type AND peer.warehouse_id=m.warehouse_id)=1)`;
export const productionConsumptionMovementLabel=quantity=>quantity>0?'برگشت مصرف تولید':'مصرف تولید';
export const warehouseLedgerTypeSql=`CASE WHEN ${warehouseTransferEvidenceSql} THEN 'transfer'
 WHEN m.movement_type IN ('in','out') THEN m.movement_type
 WHEN m.movement_type='production_consume' AND m.quantity>0 THEN 'in'
 WHEN m.movement_type='production_consume' AND m.quantity<0 THEN 'out'
 ELSE 'other' END`;
export const warehouseLedgerDateSql=normalizeDateSql('m.movement_date');
// Convert only the ordering key, never historical saved dates. Intl supplies
// official Persian new-year anchors instead of an approximate leap-year cycle.
const calendar=new Intl.DateTimeFormat('en-US-u-ca-persian',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'});
const starts=[];
for(let year=1200;year<=1600;year++){
 let start;for(let day=19;day<=23;day++){const stamp=Date.UTC(year+621,2,day),parts=Object.fromEntries(calendar.formatToParts(new Date(stamp)).map(p=>[p.type,p.value]));if(parts.year===String(year)&&parts.month==='01'&&parts.day==='01'){start=stamp/86400000+2440587.5;break;}}
 if(start===undefined)throw Error('Persian calendar anchor unavailable');starts.push(`WHEN '${year}' THEN ${start}`);
}
export const warehouseLedgerSortDateSql=`(SELECT CASE WHEN n>='1700' THEN julianday(replace(n,'/','-')) ELSE (CASE substr(n,1,4) ${starts.join(' ')} END)+(CASE WHEN cast(substr(n,6,2) AS INTEGER)<=6 THEN (cast(substr(n,6,2) AS INTEGER)-1)*31 ELSE 186+(cast(substr(n,6,2) AS INTEGER)-7)*30 END)+cast(substr(n,9,2) AS INTEGER)-1 END FROM (SELECT ${warehouseLedgerDateSql} AS n))`;


export function warehouseLedgerPredicate(filters,scope,scopeArgs) {
 const terms=[`(${scope})`],args=[...scopeArgs];
 if(filters.type!=='all'){terms.push(`(${warehouseLedgerTypeSql})=?`);args.push(filters.type);}
 if(filters.warehouseId){terms.push('m.warehouse_id=?');args.push(filters.warehouseId);}
 if(filters.catalogItemId){
  terms.push(`EXISTS (SELECT 1 FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id
   WHERE i.id=m.item_id AND i.warehouse_id=m.warehouse_id AND c.id=?)`);args.push(filters.catalogItemId);
 }
 for(const [value,op] of [[filters.from,'>='],[filters.to,'<=']])if(value){
  terms.push(`((${warehouseLedgerDateSql}<'1700' AND ${warehouseLedgerDateSql}${op}?) OR (${warehouseLedgerDateSql}>='1700' AND ${warehouseLedgerDateSql}${op}?))`);
  args.push(value,parseReportDate(value).replaceAll('-','/'));
 }
 const query=latinDigits(filters.q).toLocaleLowerCase('fa').replace(/[ييى]/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').trim();
 const fields=['m.movement_date','w.name','m.item_name','m.quantity','m.lot_number','m.requester_name','m.deliverer_name','m.keeper_name','m.reference_no','m.notes','m.created_by_name',
  `CASE WHEN ${warehouseTransferEvidenceSql} THEN 'انتقال — ' || CASE m.movement_type WHEN 'in' THEN 'ورود' WHEN 'out' THEN 'خروج' WHEN 'return' THEN 'برگشت' END ELSE CASE m.movement_type WHEN 'in' THEN 'ورود' WHEN 'out' THEN 'خروج' WHEN 'return' THEN 'برگشت' WHEN 'initial_import' THEN 'موجودی اولیه' WHEN 'count_adjustment_in' THEN 'اصلاح افزایشی انبارگردانی' WHEN 'count_adjustment_out' THEN 'اصلاح کاهشی انبارگردانی' WHEN 'processing_scrap' THEN 'ضایعات عملیات پیش از کلین‌روم' WHEN 'production_consume' THEN CASE WHEN m.quantity>0 THEN '${productionConsumptionMovementLabel(1)}' ELSE '${productionConsumptionMovementLabel(-1)}' END ELSE m.movement_type END END`];
 if(query){terms.push('('+fields.map(field=>`instr(lower(replace(replace(replace(replace(coalesce(cast(${field} as text),''),'ي','ی'),'ى','ی'),'ك','ک'),char(8204),' ')),?)>0`).join(' OR ')+')');args.push(...fields.map(()=>query));}
 return {where:'WHERE '+terms.join(' AND '),args};
}
