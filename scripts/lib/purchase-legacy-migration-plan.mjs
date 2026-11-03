import {purchaseReceiptState,compareExactQuantity} from '../../app/lib/purchase-receipts.mjs';
import {isPurchaseTerminal} from '../../app/lib/purchase-list-filters.mjs';

const countUnits=new Set(['عدد','کارتن','بسته','ست']);
const roundable=new Set(['pending','under_review','approved','purchasing','awaiting_confirmation','purchased']);
const fail=code=>{throw Error(code);};
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function timestamp(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})?$/.test(value))return NaN;
 const [date,clock]=value.split(/[ T]/),[year,month,day]=date.split('-').map(Number),[hour,minute,second]=clock.slice(0,8).split(':').map(Number),calendar=new Date(Date.UTC(year,month-1,day));
 if(calendar.toISOString().slice(0,10)!==date||hour>23||minute>59||second>59)return NaN;
 return Date.parse(value.replace(' ','T')+(/[Zz]|[+-]\d{2}:\d{2}$/.test(value)?'':'Z'));
}

// Locate only each top-level item's quantity token. Replacing those tokens
// preserves unknown JSON values (including integers beyond JS precision),
// whitespace and nested fields byte-for-byte instead of reserializing JSON.
function quantityTokens(text){
 let position=0;const tokens=[];
 const space=()=>{while(/\s/.test(text[position]||'')&&position<text.length)position++;};
 const stringEnd=()=>{position++;while(position<text.length){const c=text[position++];if(c==='\\')position++;else if(c==='"')return;}fail('INVALID_ITEMS');};
 const valueEnd=()=>{
  if(text[position]==='"'){stringEnd();return;}
  if(text[position]==='{'||text[position]==='['){const stack=[text[position++]];while(stack.length&&position<text.length){const c=text[position];if(c==='"'){stringEnd();continue;}position++;if(c==='{'||c==='[')stack.push(c);else if(c==='}'||c===']')stack.pop();}return;}
  while(position<text.length&&!/[\s,}\]]/.test(text[position]))position++;
 };
 space();if(text[position++]!=='[')fail('INVALID_ITEMS');space();
 while(position<text.length&&text[position]!==']'){
  let quantity=null;
  if(text[position]==='{'){
   position++;space();const keys=new Set();
   while(text[position]!=='}'){
    const start=position;stringEnd();const key=JSON.parse(text.slice(start,position));
    if(keys.has(key))fail('DUPLICATE_ITEM_PROPERTY');keys.add(key);space();position++;space();
    const from=position;valueEnd();if(key==='quantity')quantity={from,to:position};space();
    if(text[position]!==',')break;position++;space();
   }position++;
  }else valueEnd();
  tokens.push(quantity);space();if(text[position]!==',')break;position++;space();
 }
 return tokens;
}

function uniqueRows(rows,name){
 const requiresId=!['claims','coverage','sources'].includes(name),seen=new Set();for(const row of rows){if(!record(row))fail('INVALID_SNAPSHOT_'+name);if(requiresId||row.id!==undefined){if(typeof row.id!=='string'||!row.id||seen.has(row.id))fail('DUPLICATE_OR_INVALID_'+name+'_ID');seen.add(row.id);}}
}
const beforeFields=request=>({items:request.items,status:request.status,receipt_tracking_version:request.receipt_tracking_version,received_at:request.received_at});
const requestRows=(rows,id)=>rows.filter(row=>row.request_id===id);
function canonicalUnits(items,catalog){
 for(const item of items){
  if(!item.catalogItemId)continue;
  const master=catalog.find(row=>row.id===item.catalogItemId);
  if(typeof item.catalogItemId!=='string'||!master||master.base_unit!==item.unit)return false;
 }return true;
}
function confirmedReceipt(request,headers,lines,movements,cutoff){
 if(!headers.length||!lines.length)return null;
 for(const header of headers)if(!header.id||!header.receipt_no||!header.operation_key||!header.received_by_user_id||!header.movement_date||!Number.isFinite(timestamp(header.received_at))||timestamp(header.received_at)>cutoff)return null;
 const state=purchaseReceiptState({...request,receiptTrackingVersion:1,status:'received'},headers,lines);
 for(const line of lines){
  const movement=movements.find(row=>row.id===line.movement_id),header=headers.find(row=>row.id===line.receipt_id);
  if(!movement||!header||movement.movement_type!=='in'||movement.warehouse_id!==line.warehouse_id||movement.item_id!==line.inventory_item_id||movement.item_name!==line.item_name||movement.unit!==line.unit||typeof movement.quantity!=='number'||!Number.isFinite(movement.quantity)||compareExactQuantity(movement.quantity,line.quantity_text)!==0||movement.supplier!==line.supplier_name||movement.lot_number!==line.lot_number||movement.reference_no!==request.request_no||movement.movement_date!==header.movement_date||movement.created_by_user_id!==header.received_by_user_id)return null;
 }
 return {state,latest:headers.reduce((latest,header)=>timestamp(header.received_at)>timestamp(latest.received_at)?header:latest).received_at};
}

/** Pure, read-only proposal. The caller owns snapshot binding, approval,
 * transactional CAS, audit and the one-time execution latch. No I/O occurs. */
export function planPurchaseLegacyMigration(snapshot,{migrationId,cutoff,roundingApprovals=[]}={}){
 if(typeof migrationId!=='string'||!/^[A-Za-z0-9._-]{1,120}$/.test(migrationId))fail('INVALID_MIGRATION_ID');
 const cutoffTime=timestamp(cutoff);if(!Number.isFinite(cutoffTime))fail('INVALID_CUTOFF');
 if(!record(snapshot))fail('INVALID_SNAPSHOT');
 for(const key of ['requests','receipts','receiptLines','movements','catalog','claims','coverage','sources','history']){
  if(!Array.isArray(snapshot[key]))fail('INVALID_SNAPSHOT_'+key);uniqueRows(snapshot[key],key);
 }
 if(!Array.isArray(roundingApprovals))fail('INVALID_ROUNDING_APPROVALS');
 const approvalKeys=new Set();
 for(const approval of roundingApprovals){
  if(!record(approval)||typeof approval.requestId!=='string'||!Number.isInteger(approval.index)||approval.index<0||typeof approval.from!=='number'||typeof approval.to!=='number')fail('INVALID_ROUNDING_APPROVAL');
  const key=JSON.stringify([approval.requestId,approval.index]);if(approvalKeys.has(key))fail('DUPLICATE_ROUNDING_APPROVAL');approvalKeys.add(key);
  if(!snapshot.requests.some(row=>row.id===approval.requestId))fail('ROUNDING_APPROVAL_REQUEST_NOT_FOUND');
 }
 const changes=[],skipped=[];let eligibleLegacy=0;
 for(const request of snapshot.requests){
  const skip=reason=>skipped.push({id:request.id,requestNo:request.request_no,reason});
  if(request.receipt_tracking_version!==0){skip('not_legacy');continue;}
  const created=timestamp(request.created_at);if(!Number.isFinite(created)){skip('invalid_created_at');continue;}if(created>cutoffTime){skip('after_cutoff');continue;}
  eligibleLegacy++;
  let items,tokens;try{if(typeof request.items!=='string')throw Error();items=JSON.parse(request.items);if(!Array.isArray(items)||!items.length||items.some(item=>!record(item)))throw Error();tokens=quantityTokens(request.items);}catch{skip('malformed_items');continue;}
  if(!canonicalUnits(items,snapshot.catalog)){skip('canonical_unit_unresolved');continue;}
  const sourceMetadata=['orderQuantities','workOrderIds','sourceType','source_type','minimumSource'];
  if(['sources','claims','coverage'].some(key=>requestRows(snapshot[key],request.id).length)||request.source_type||request.sourceType||items.some(item=>sourceMetadata.some(key=>Object.hasOwn(item,key)))){skip('dependent_source_evidence');continue;}
  const before=beforeFields(request),after={...before},roundings=[],approvals=roundingApprovals.filter(row=>row.requestId===request.id),headers=requestRows(snapshot.receipts,request.id),lines=requestRows(snapshot.receiptLines,request.id);
  if(approvals.length){
   if(isPurchaseTerminal(request.status)||!roundable.has(request.status)||headers.length||lines.length||items.some(item=>Object.hasOwn(item,'actualPurchaseVersion'))){skip('rounding_has_existing_evidence');continue;}
   let valid=true;
   for(const approval of approvals){const item=items[approval.index],quantity=item?.quantity;if(!item||!tokens[approval.index]||!countUnits.has(item.unit)||typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<=0||Number.isInteger(quantity)||quantity!==approval.from||!Number.isFinite(approval.to)||approval.to!==Math.ceil(quantity)){valid=false;break;}roundings.push({index:approval.index,from:quantity,to:approval.to});}
   if(!valid){skip('rounding_approval_mismatch');continue;}
   after.items=[...roundings].sort((a,b)=>b.index-a.index).reduce((raw,row)=>raw.slice(0,tokens[row.index].from)+String(row.to)+raw.slice(tokens[row.index].to),before.items);
  }
  let receiptIds=[];
  if(!approvals.length&&['purchased','partially_received','received'].includes(request.status)){
   let proof;try{proof=confirmedReceipt(request,headers,lines,snapshot.movements,cutoffTime);}catch{proof=null;}
   if(proof){after.status='received';after.receipt_tracking_version=1;after.received_at=proof.latest;receiptIds=headers.map(row=>row.id).sort();}
   else if(headers.length||lines.length){skip('receipt_evidence_unconfirmed');continue;}
  }
  if(Object.keys(before).some(key=>before[key]!==after[key]))changes.push({id:request.id,requestNo:request.request_no,before,after,roundings,receiptIds});
  else skip(isPurchaseTerminal(request.status)?'terminal_unchanged':'no_approved_change_or_linked_receipt');
 }
 return {migrationId,cutoff,changes,summary:{requests:snapshot.requests.length,eligibleLegacy,changedRequests:changes.length,roundedLines:changes.reduce((n,row)=>n+row.roundings.length,0),promotedRequests:changes.filter(row=>row.receiptIds.length).length,skippedRequests:skipped.length},skipped};
}
