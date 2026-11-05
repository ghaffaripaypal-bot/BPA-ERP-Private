import {createHash} from 'node:crypto';
import {traceableLot} from './factory-integrity.mjs';

// Offline analysis only. The physical stock-row ID already is the runtime Lot reference.
// Candidates never feed accounting item_id, physical receipt provenance, or QC decisions.
const fields=['warehouse_id','item_name','unit','lot_number','supplier'];
const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const sha=value=>createHash('sha256').update(canonical(value)).digest('hex');
const compare=(a,b)=>a<b?-1:a>b?1:0;
const sorted=rows=>rows.map(row=>({...row})).sort((a,b)=>compare(String(a.id??a.name),String(b.id??b.name)));
const nonblank=value=>typeof value==='string'&&value.trim().length>0;
const knownLot=value=>typeof value==='string'&&traceableLot(value);
const validTuple=row=>['warehouse_id','item_name','unit'].every(key=>nonblank(row[key]))&&knownLot(row.lot_number)&&typeof row.supplier==='string';
const tuple=row=>canonical(fields.map(key=>row[key]));
const signed=row=>row.quantity<0||['out','count_adjustment_out','production_consume','ledger_baseline_out'].includes(row.movement_type)?-Math.abs(row.quantity):row.quantity;

/** The caller holds a read transaction. No DDL, seed, UPDATE or write-capable apply exists. */
export function readLotTraceSnapshot(db){
 return {format:'bpa-lot-reference-source-v1',schema:db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE tbl_name IN ('inventory_items','inventory_movements') ORDER BY name").all().map(row=>({...row})),items:sorted(db.prepare('SELECT * FROM inventory_items').all()),movements:sorted(db.prepare('SELECT * FROM inventory_movements').all())};
}

/** Produce a private source-backed mapping manifest; every suggested match remains unapplied. */
export function reconcileWarehouseLotReferences(snapshot){
 if(snapshot?.format!=='bpa-lot-reference-source-v1'||!['schema','items','movements'].every(key=>Array.isArray(snapshot[key])))throw Error('WAREHOUSE_LOT_REFERENCE_SOURCE_INVALID');
 const sourceSnapshot={format:snapshot.format,schema:sorted(snapshot.schema),items:sorted(snapshot.items),movements:sorted(snapshot.movements)};
 const items=new Map(sourceSnapshot.items.map(row=>[row.id,row])),candidatesByTuple=new Map(),ledgerByItem=new Map();
 for(const item of sourceSnapshot.items)if(validTuple(item)){const key=tuple(item);candidatesByTuple.set(key,[...(candidatesByTuple.get(key)||[]),item.id]);}
 const references=[],candidates=[],unmatched=[];
 for(const movement of sourceSnapshot.movements){
  if(movement.item_id!==''){
   const inventoryItemId=movement.item_id,item=items.get(inventoryItemId),mismatchFields=item?fields.filter(key=>typeof movement[key]!=='string'||movement[key]!==item[key]):[];
   const status=typeof inventoryItemId!=='string'?'invalid_reference':!item?'missing_item':mismatchFields.length?'identity_mismatch':'valid';
   references.push({movementId:movement.id,inventoryItemId,status,lotStatus:knownLot(movement.lot_number)?'known':'unknown',mismatchFields});
  }else{
   const candidateIds=validTuple(movement)?[...(candidatesByTuple.get(tuple(movement))||[])].sort(compare):[];
   const reason=!knownLot(movement.lot_number)?'unknown_lot':!validTuple(movement)||!Number.isFinite(movement.quantity)?'invalid_legacy_tuple':candidateIds.length>1?'ambiguous_exact_tuple':candidateIds.length===0?'no_exact_tuple':null;
   if(reason)unmatched.push({movementId:movement.id,reason,candidateIds});
   else candidates.push({movementId:movement.id,inventoryItemId:candidateIds[0],matchBasis:'exact_legacy_tuple',status:'candidate-only-unapplied'});
  }
  if(items.has(movement.item_id)){const entries=ledgerByItem.get(movement.item_id)||[];entries.push(movement);ledgerByItem.set(movement.item_id,entries);}
 }
 const ledger=sourceSnapshot.items.map(item=>{
  const rows=ledgerByItem.get(item.id)||[],numeric=rows.every(row=>Number.isFinite(row.quantity));
  const grossIn=numeric?rows.reduce((sum,row)=>sum+Math.max(0,signed(row)),0):null,grossOut=numeric?rows.reduce((sum,row)=>sum+Math.max(0,-signed(row)),0):null;
  return {inventoryItemId:item.id,currentQty:item.current_qty,grossIn,grossOut,net:numeric?grossIn-grossOut:null,baselineCount:rows.filter(row=>['ledger_baseline_in','ledger_baseline_out'].includes(row.movement_type)).length,initialImportCount:rows.filter(row=>row.movement_type==='initial_import').length};
 });
 const valid=references.filter(row=>row.status==='valid'),summary={items:sourceSnapshot.items.length,movements:sourceSnapshot.movements.length,existingReferences:references.length,validExistingReferences:valid.length,invalidExistingReferences:references.length-valid.length,knownLotReferences:valid.filter(row=>row.lotStatus==='known').length,unknownLotReferences:valid.filter(row=>row.lotStatus==='unknown').length,emptyReferences:candidates.length+unmatched.length,candidateReferences:candidates.length,unmatchedReferences:unmatched.length};
 const report={format:'bpa-warehouse-lot-reconciliation-v1',sourceSha256:sha(sourceSnapshot),sourceSnapshot,summary,references,candidates,unmatched,ledger,disposition:summary.invalidExistingReferences||summary.emptyReferences?'review-required-no-writes':'no-op-existing-references',accountingDelta:0,writesPerformed:0};
 return {...report,reportSha256:sha(report)};
}
