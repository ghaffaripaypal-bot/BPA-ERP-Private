import {purchaseStageReminderTarget,purchaseStageRecipients} from '../../db/purchase-stage-reminders.mjs';

export const purchaseStageTables=['purchase_stage_reminder_claims','purchase_stage_reminder_events'];
export const purchaseStageGroup=['purchase_requests','purchase_request_history',...purchaseStageTables];
const claimFields=['dedupe_key','request_id','episode_id','stage','recipient_user_id','cycle','attempted_at'];
const eventFields=['id','claim_key','request_id','status','reason','created_at'];
const failMessage='دفتر یادآور خرید باید با حفظ تمام تلاش‌های فعلی و پیوند درخواست و سابقهٔ همان نسخه بازیابی شود.';
const defaultInvalid=()=>{throw Error(failMessage);};
const signature=row=>JSON.stringify(Object.keys(row).sort().map(key=>[key,row[key]]));
const validStamp=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)&&Number.isFinite(Date.parse(value));
function rowsByKey(rows,key,fields,invalid){
 if(!Array.isArray(rows))invalid(failMessage);
 const map=new Map();
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==fields.length||fields.some(field=>!Object.hasOwn(row,field))||typeof row[key]!=='string'||!row[key]||map.has(row[key]))invalid(failMessage);
  map.set(row[key],row);
 }
 return map;
}
function union(current,target,key,fields,invalid){
 const map=rowsByKey(current,key,fields,invalid);
 for(const [id,row] of rowsByKey(target,key,fields,invalid)){
  if(map.has(id)&&signature(map.get(id))!==signature(row))invalid(failMessage);
  if(!map.has(id))map.set(id,row);
 }
 return [...map.values()];
}
function validateEvidence(data,invalid){
 if(!Array.isArray(data.purchase_requests)||!Array.isArray(data.purchase_request_history))invalid(failMessage);
 const requests=new Map(data.purchase_requests.map(row=>[row.id,row])),history=new Map(data.purchase_request_history.map(row=>[row.id,row]));
 if(requests.size!==data.purchase_requests.length||history.size!==data.purchase_request_history.length)invalid(failMessage);
 const claims=rowsByKey(data.purchase_stage_reminder_claims,'dedupe_key',claimFields,invalid),events=rowsByKey(data.purchase_stage_reminder_events,'id',eventFields,invalid),identities=new Set();
 for(const claim of claims.values()){
  const target=purchaseStageReminderTarget(claim.dedupe_key,claim.recipient_user_id),request=requests.get(claim.request_id),episode=history.get(claim.episode_id);
  const identity=JSON.stringify([claim.request_id,claim.episode_id,claim.stage,claim.recipient_user_id,claim.cycle]);
  if(!target||!request||!episode||episode.purchase_request_id!==claim.request_id||target.purchaseRequestId!==claim.request_id||target.episodeId!==claim.episode_id||target.stage!==claim.stage||target.cycle!==claim.cycle||!Number.isSafeInteger(claim.cycle)||!validStamp(claim.attempted_at)||identities.has(identity))invalid(failMessage);
  identities.add(identity);
  let before,after;try{before=JSON.parse(episode.before_data);after=JSON.parse(episode.after_data);}catch{invalid(failMessage);}
  if(claim.stage==='delivery'?(episode.action!=='mark-purchased'||episode.created_by_user_id!==purchaseStageRecipients.buyer||!['purchasing','awaiting_confirmation'].includes(before?.status)||after?.status!=='purchased'):(episode.action!=='approve'||episode.created_by_user_id!==purchaseStageRecipients.manager||!['pending','under_review'].includes(before?.status)||after?.status!=='approved'))invalid(failMessage);
  const attempted=events.get(claim.dedupe_key+':attempted');
  if(!attempted||attempted.claim_key!==claim.dedupe_key||attempted.status!=='attempted'||attempted.request_id!==claim.request_id||attempted.created_at!==claim.attempted_at)invalid(failMessage);
 }
 const outcomes=new Set();
 for(const event of events.values()){
  if(!requests.has(event.request_id)||!validStamp(event.created_at)||typeof event.reason!=='string'||typeof event.claim_key!=='string')invalid(failMessage);
  if(event.status==='unknown'){if(event.claim_key)invalid(failMessage);continue;}
  const claim=claims.get(event.claim_key);
  if(!claim||claim.request_id!==event.request_id||!['attempted','accepted','failed','ambiguous','skipped'].includes(event.status)||event.id!==event.claim_key+':'+event.status||Date.parse(event.created_at)<Date.parse(claim.attempted_at))invalid(failMessage);
  if(event.status!=='attempted'){if(outcomes.has(event.claim_key))invalid(failMessage);outcomes.add(event.claim_key);}
 }
}

// Pure planning only. The caller keeps its existing current-row race guards,
// INSERT OR IGNOREs additions, and NEVER DELETEs these two append-only tables.
// A restore cannot rewind irreversible external SMS acceptance.
export function mergePurchaseStageReminderSnapshot(target,current,allowed,invalid=defaultInvalid){
 const selected=purchaseStageTables.filter(name=>allowed.includes(name));
 if(!selected.length)return target; // finance-only and unrelated partial restores
 if(selected.length!==2||!purchaseStageGroup.every(name=>allowed.includes(name))||!target?.data||!current?.data||!Array.isArray(target.tables)||!Array.isArray(current.tables))invalid(failMessage);
 const missing=purchaseStageTables.filter(name=>!Object.hasOwn(target.data,name));
 if(missing.length){
  // Genuine pre108 means both sidecars and both table-list entries are absent.
  if(missing.length!==2||purchaseStageTables.some(name=>target.tables.includes(name)))invalid(failMessage);
  target={...target,tables:[...target.tables,...purchaseStageTables],data:{...target.data,...Object.fromEntries(purchaseStageTables.map(name=>[name,[]]))}};
 }
 if(!purchaseStageTables.every(name=>target.tables.includes(name)&&current.tables.includes(name)))invalid(failMessage);
 // Validate both origins independently: merging cannot repair a fabricated
 // target result without its own original claim+attempt evidence.
 validateEvidence(target.data,invalid);validateEvidence(current.data,invalid);
 const data={...target.data,
  purchase_stage_reminder_claims:union(current.data.purchase_stage_reminder_claims,target.data.purchase_stage_reminder_claims,'dedupe_key',claimFields,invalid),
  purchase_stage_reminder_events:union(current.data.purchase_stage_reminder_events,target.data.purchase_stage_reminder_events,'id',eventFields,invalid)};
 validateEvidence(data,invalid); // preserved current claims still need target originals
 return {...target,data};
}
