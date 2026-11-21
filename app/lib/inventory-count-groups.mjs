import {canonicalNumericText} from './locale-format.mjs';

// Display identity only: the physical count line and write payload stay intact.
export const inventoryCountLineSelect=`SELECT l.id, l.count_id as countId, l.inventory_item_id as inventoryItemId,
 l.item_name as itemName, l.barcode, l.lot_number as lotNumber, l.unit,
 l.system_qty as systemQty, l.actual_qty as actualQty, l.variance_qty as varianceQty,
 l.notes, l.counted_by_name as countedByName, l.counted_at as countedAt,
 c.warehouse_id as warehouseId, COALESCE(cat.id,'') as catalogItemId,
 COALESCE(cat.code,'') as catalogCode, COALESCE(cat.name,'') as catalogName
 FROM inventory_count_lines l JOIN inventory_counts c ON c.id=l.count_id
 LEFT JOIN inventory_items i ON i.id=l.inventory_item_id AND i.warehouse_id=c.warehouse_id
 LEFT JOIN inventory_catalog cat ON cat.id=i.catalog_item_id`;

const amount=(value,signed=false)=>{
 if(value===null||value===undefined||value==='')return null;
 const normalized=canonicalNumericText(String(value));
 if(normalized===null||normalized==='')return null;
 const number=Number(normalized);return Number.isFinite(number)&&(signed||number>=0)?number:null;
};
export function groupInventoryCountLines(lines,draft={},warehouseId=''){
 const groups=new Map();
 for(const line of lines){
  const mapped=Boolean(line.catalogItemId&&line.catalogCode);
  const key=JSON.stringify([line.countId,line.warehouseId||warehouseId,line.unit,mapped?'catalog':'legacy',mapped?line.catalogItemId:line.id]);
  let group=groups.get(key);
  if(!group){group={key,name:mapped?(line.catalogName||line.itemName):line.itemName,catalogItemId:mapped?line.catalogItemId:'',catalogCode:mapped?line.catalogCode:'',warehouseId:line.warehouseId||warehouseId,unit:line.unit,lines:[],lots:[],systemQty:0,actualQty:0,varianceQty:null,counted:0};groups.set(key,group);}
  group.lines.push(line);if(!group.lots.includes(line.lotNumber||''))group.lots.push(line.lotNumber||'');
  const system=amount(line.systemQty,true),actual=amount(draft[line.id]?draft[line.id].actualQty:line.actualQty);
  group.systemQty=group.systemQty===null||system===null?null:group.systemQty+system;
  if(actual===null)group.actualQty=null;else{group.counted++;if(group.actualQty!==null)group.actualQty+=actual;}
 }
 for(const group of groups.values())group.varianceQty=group.actualQty===null||group.systemQty===null?null:group.actualQty-group.systemQty;
 return [...groups.values()];
}
/** Zero is unambiguous for each physical line. Nonzero aggregate allocation is
 * deliberately absent: the existing per-ID editor remains its only input path.
 */
export function varianceQuantityByUnit(lines,direction){
 const totals=new Map();
 for(const line of lines){
  if(line.actualQty===null||line.actualQty===undefined)continue;
  const qty=Number(line.varianceQty);
  if(!Number.isFinite(qty)||qty===0)continue;
  if(direction==='increase'&&!(qty>0))continue;
  if(direction==='decrease'&&!(qty<0))continue;
  const unit=String(line.unit||'').trim()||'واحد';
  totals.set(unit,(totals.get(unit)||0)+Math.abs(qty));
 }
 return [...totals].map(([unit,qty])=>({unit,qty}));
}
export function formatVarianceQuantityByUnit(lines,direction,formatNumber){
 const parts=varianceQuantityByUnit(lines,direction);
 if(!parts.length)return formatNumber(0);
 return parts.map(part=>`${formatNumber(part.qty)} ${part.unit}`).join('، ');
}
export function zeroInventoryCountDraft(lines,draft={}){
 const next={...draft};
 for(const line of lines)next[line.id]={actualQty:'0',notes:draft[line.id]?.notes??line.notes??''};
 return next;
}
