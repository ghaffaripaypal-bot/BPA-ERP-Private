import {effectiveInjectionDeliverySql,effectiveInjectionStatusSql} from './injection-material-settlement.mjs';

const deliveryTime=value=>{
 const text=String(value||'');
 // SQLite CURRENT_TIMESTAMP is UTC although its serialized text has no zone.
 return Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(text)?`${text.replace(' ','T')}Z`:text);
};
const originKey=row=>String(row.returnOriginId||'');

// Rows are the already-authorized delivered requests in the raw-material
// warehouse. A missing catalogue identity must never match another legacy row.
export function planInjectionMaterialFifo(rows, selectedId, quantity) {
 const selected=rows.find(row=>row.id===selectedId);
 if(!selected)throw new Error('INJECTION_MATERIAL_NOT_FOUND');
 if(!Number.isFinite(quantity)||quantity<=0)throw new Error('INJECTION_MATERIAL_QUANTITY');
 const catalog=String(selected.catalogItemId||'').trim();
 const pool=rows.filter(row=>['delivered','in_use'].includes(row.status)&&
   originKey(row)===originKey(selected)&&(catalog ? String(row.catalogItemId||'').trim()===catalog : row.id===selectedId));
 for(const row of pool){
  if(originKey(row)&&row.materialLot)throw new Error('INJECTION_MATERIAL_ALLOCATION');
  if(pool.length>1&&(!row.deliveredAt||!Number.isFinite(deliveryTime(row.deliveredAt))))throw new Error('INJECTION_MATERIAL_DELIVERY_DATE');
  if(!Number.isFinite(Number(row.deliveredKg))||!Number.isFinite(Number(row.consumedKg))||Number(row.deliveredKg)<Number(row.consumedKg)||Number(row.consumedKg)<0)throw new Error('INJECTION_MATERIAL_BALANCE');
 }
 // The selected part's own document is drawn first, then the rest of the
 // shared-material pool oldest first. Two parts that share one material must not
 // show today's consumption on the other part's document, and a revision of the
 // same record must return its share to the same place it took it from.
 pool.sort((a,b)=>Number(b.id===selectedId)-Number(a.id===selectedId)||
  deliveryTime(a.deliveredAt)-deliveryTime(b.deliveredAt)||String(a.id).localeCompare(String(b.id),'en'));
 const precision=value=>Math.round((value+Number.EPSILON)*1e9)/1e9;
 let remaining=precision(quantity);
 if(remaining<=0)throw new Error('INJECTION_MATERIAL_QUANTITY');
 const allocations=[];
 for(const row of pool){
  const amount=precision(Math.min(remaining,precision(Number(row.deliveredKg)-Number(row.consumedKg))));
  if(amount>0){allocations.push({requestId:row.id,quantity:amount});remaining=precision(remaining-amount);}
  if(remaining===0)break;
 }
 if(remaining>0)throw new Error('INJECTION_MATERIAL_INSUFFICIENT');
 return {allocations, pool};
}

// A revision returns only its own recorded shares to a virtual snapshot, then
// plans the corrected amount; signed differences are persisted as new events.
export function planInjectionMaterialRevision(rows,selectedId,previous,quantity){
 const selected=rows.find(row=>row.id===selectedId);
 if(!selected)throw new Error('INJECTION_MATERIAL_NOT_FOUND');
 const catalog=String(selected.catalogItemId||'').trim();
 const seen=new Set(),original=new Map();
 const copy=rows.map(row=>({...row}));
 for(const allocation of previous){
  const row=copy.find(item=>item.id===allocation.requestId);
  const value=Number(allocation.quantity);
  if(!row||originKey(row)!==originKey(selected)||seen.has(allocation.requestId)||!Number.isFinite(value)||value<=0||value>Number(row.consumedKg)+1e-9||
   (catalog?String(row.catalogItemId||'').trim()!==catalog:row.id!==selectedId)||!['delivered','in_use','consumed'].includes(row.status))throw new Error('INJECTION_MATERIAL_ALLOCATION');
  seen.add(row.id);original.set(row.id,value);
  row.consumedKg=Math.round((Number(row.consumedKg)-value)*1e9)/1e9;
  row.status=row.consumedKg>0?'in_use':'delivered';
 }
 const plan=planInjectionMaterialFifo(copy,selectedId,quantity);
 const updated=new Map(plan.allocations.map(a=>[a.requestId,a.quantity]));
 const ids=[...new Set([...original.keys(),...updated.keys()])].sort();
 const deltas=ids.map(requestId=>({requestId,quantity:Math.round(((updated.get(requestId)||0)-(original.get(requestId)||0))*1e9)/1e9})).filter(item=>item.quantity!==0);
 return {...plan,deltas};
}

// Build transaction statements against a snapshot. Every eligible row is
// fenced, including rows not needed for this allocation, so a changed or
// newly delivered earlier lot cannot silently change FIFO order.
const originTable='injection_return_stock_origins';
async function materialSelect(db){
 const hasOrigin=(await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").bind(originTable).all()).results.length>0;
 const originSql=hasOrigin?"COALESCE(o.return_audit_id,'')":"''";
 const select=`SELECT r.id,r.material_item_id AS materialItemId,r.material_lot AS materialLot,r.delivered_at AS deliveredAt,
  ${effectiveInjectionDeliverySql('r')} AS deliveredKg,r.consumed_kg AS consumedKg,${effectiveInjectionStatusSql('r')} AS status,${originSql} AS returnOriginId,
  CASE WHEN c.is_active=1 THEN i.catalog_item_id ELSE '' END AS catalogItemId
  FROM injection_material_requests r JOIN inventory_items i ON i.id=r.material_item_id
  JOIN warehouses w ON w.id=i.warehouse_id AND w.code='WH-RAW' AND w.is_active=1
  LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id${hasOrigin?` LEFT JOIN ${originTable} o ON o.item_id=i.id`:''}`;
 return {select,originSql};
}
export async function injectionMaterialAllocationStatements(db,selectedId,quantity,workflowId,actor){
 if(!actor?.id||!actor?.displayName)throw new Error('INJECTION_MATERIAL_ACTOR');
 const {select,originSql}=await materialSelect(db);
 const selected=(await db.prepare(`${select} WHERE r.id=? AND r.status IN ('delivered','in_use','consumed')`).bind(selectedId).all()).results[0];
 if(!selected)throw new Error('INJECTION_MATERIAL_NOT_FOUND');
 const catalog=String(selected.catalogItemId||'').trim();
 const where=catalog?`((${effectiveInjectionStatusSql('r')}) IN ('delivered','in_use') OR r.id=?) AND c.is_active=1 AND i.catalog_item_id=? AND ${originSql}=?`:"r.id=?";
 const args=catalog?[selectedId,catalog,originKey(selected)]:[selectedId];
 const rows=(await db.prepare(`${select} WHERE ${where}`).bind(...args).all()).results;
 const plan=planInjectionMaterialFifo(rows,selectedId,quantity);
 const fence=(condition,...args)=>db.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE json('INJECTION_MATERIAL_CONFLICT') END`).bind(...args);
 const statements=[fence(`(SELECT COUNT(*) FROM (${select} WHERE ${where}))=?`,...args,rows.length)];
 for(const row of rows)statements.push(fence(`EXISTS(SELECT 1 FROM (${select} WHERE r.id=?) s WHERE s.materialItemId=? AND s.materialLot=? AND s.deliveredAt=? AND s.deliveredKg=? AND s.consumedKg=? AND s.status=? AND s.catalogItemId=? AND s.returnOriginId=?)`,row.id,row.materialItemId,row.materialLot,row.deliveredAt,row.deliveredKg,row.consumedKg,row.status,row.catalogItemId||'',originKey(row)));
 for(const allocation of plan.allocations){
  const source=rows.find(row=>row.id===allocation.requestId);
  statements.push(db.prepare(`UPDATE injection_material_requests SET consumed_kg=ROUND(consumed_kg+?,9),status=CASE WHEN consumed_kg+?>=(${effectiveInjectionDeliverySql('injection_material_requests')}) THEN 'consumed' ELSE 'in_use' END WHERE id=?`).bind(allocation.quantity,allocation.quantity,allocation.requestId));
  statements.push(db.prepare('INSERT INTO injection_material_allocations(id,workflow_record_id,request_id,revision_no,quantity_delta_kg,material_item_id,material_lot,created_by_user_id,created_by_name) VALUES(?,?,?,0,?,?,?,?,?)').bind(crypto.randomUUID(),workflowId,allocation.requestId,allocation.quantity,source.materialItemId,source.materialLot,actor.id,actor.displayName));
 }
 return {...plan,statements};
}

export async function injectionMaterialRevisionStatements(db,selectedId,oldQuantity,newQuantity,workflowId,revisionNo,actor){
 if(!actor?.id||!actor?.displayName||!Number.isSafeInteger(revisionNo)||revisionNo<1)throw new Error('INJECTION_MATERIAL_ACTOR');
 const events=(await db.prepare('SELECT request_id AS requestId,quantity_delta_kg AS delta FROM injection_material_allocations WHERE workflow_record_id=?').bind(workflowId).all()).results;
 if(!events.length)return null; // Existing single-request history keeps its established correction path.
 const totals=new Map();for(const event of events)totals.set(event.requestId,(totals.get(event.requestId)||0)+Number(event.delta));
 const previous=[...totals].map(([requestId,quantity])=>({requestId,quantity:Math.round(quantity*1e9)/1e9})).filter(item=>item.quantity!==0);
 if(previous.some(item=>item.quantity<0)||Math.abs(previous.reduce((n,item)=>n+item.quantity,0)-oldQuantity)>1e-8)throw new Error('INJECTION_MATERIAL_ALLOCATION');
 const {select,originSql}=await materialSelect(db);
 const selected=(await db.prepare(`${select} WHERE r.id=?`).bind(selectedId).all()).results[0];
 if(!selected)throw new Error('INJECTION_MATERIAL_NOT_FOUND');
 const ids=[...new Set([...previous.map(p=>p.requestId),selectedId])];
 const placeholders=ids.map(()=>'?').join(',');const catalog=String(selected.catalogItemId||'').trim();
 const where=catalog?`(((${effectiveInjectionStatusSql('r')}) IN ('delivered','in_use') AND ${originSql}=?) OR r.id IN (${placeholders})) AND c.is_active=1 AND i.catalog_item_id=?`:`r.id IN (${placeholders})`;
 const args=catalog?[originKey(selected),...ids,catalog]:ids;
 const rows=(await db.prepare(`${select} WHERE ${where}`).bind(...args).all()).results;
 const plan=planInjectionMaterialRevision(rows,selectedId,previous,newQuantity);
 const fence=(condition,...values)=>db.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE json('INJECTION_MATERIAL_CONFLICT') END`).bind(...values);
 const statements=[fence('(SELECT COUNT(*) FROM injection_material_allocations WHERE workflow_record_id=?)=?',workflowId,events.length),fence(`(SELECT COUNT(*) FROM (${select} WHERE ${where}))=?`,...args,rows.length)];
 for(const row of rows)statements.push(fence(`EXISTS(SELECT 1 FROM (${select} WHERE r.id=?) s WHERE s.materialItemId=? AND s.materialLot=? AND s.deliveredAt=? AND s.deliveredKg=? AND s.consumedKg=? AND s.status=? AND s.catalogItemId=? AND s.returnOriginId=?)`,row.id,row.materialItemId,row.materialLot,row.deliveredAt,row.deliveredKg,row.consumedKg,row.status,row.catalogItemId||'',originKey(row)));
 for(const delta of plan.deltas){
  const source=rows.find(row=>row.id===delta.requestId);
  statements.push(db.prepare(`UPDATE injection_material_requests SET consumed_kg=ROUND(consumed_kg+?,9),status=CASE WHEN consumed_kg+?>=(${effectiveInjectionDeliverySql('injection_material_requests')}) THEN 'consumed' WHEN consumed_kg+?>0 THEN 'in_use' ELSE 'delivered' END WHERE id=?`).bind(delta.quantity,delta.quantity,delta.quantity,delta.requestId));
  statements.push(db.prepare('INSERT INTO injection_material_allocations(id,workflow_record_id,request_id,revision_no,quantity_delta_kg,material_item_id,material_lot,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),workflowId,delta.requestId,revisionNo,delta.quantity,source.materialItemId,source.materialLot,actor.id,actor.displayName));
 }
 return {...plan,statements};
}
