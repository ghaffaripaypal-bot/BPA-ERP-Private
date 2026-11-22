import {purchaseStageReminderTarget,purchaseStageRecipients,legacyApprovalAuthoritySql} from '../../db/purchase-stage-reminders.mjs';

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
function approvalBeforeAttempt(stamp,attemptedAt){
 if(typeof stamp!=='string')return false;
 const time=Date.parse(stamp.replace(' ','T')+'Z');
 return Number.isFinite(time)&&time<=Date.parse(attemptedAt)&&new Date(time).toISOString().slice(0,19).replace('T',' ')===stamp;
}
const approvalKey=(requestId,userId,stamp)=>JSON.stringify([requestId,userId,stamp]);
function approvalReceipts(data){
 return new Set((Array.isArray(data.operation_requests)?data.operation_requests:[]).filter(row=>row?.scope==='purchase:approve')
  .map(row=>approvalKey(row.entity_id,row.user_id,row.created_at)));
}
function priorApprovals(data){
 const approvals=new Set();
 // A later decision may supersede the header. Its before snapshot still identifies the prior approval.
 for(const row of data.purchase_request_history){
  if(!['under-review','approve','reject','start-purchase','await-confirmation','mark-purchased'].includes(row.action))continue;
  let before;try{before=JSON.parse(row.before_data);}catch{continue;}
  if(before?.id===row.purchase_request_id && before.requestNo===row.request_no && before.approvedByUserId && before.approvedAt && row.created_at>=before.approvedAt &&
   ['approved','purchasing','awaiting_confirmation','purchased','partially_received'].includes(before.status))
   approvals.add(approvalKey(row.purchase_request_id,before.approvedByUserId,before.approvedAt));
 }
 return approvals;
}

export async function preparePurchaseStageReminderSnapshot(d1,target,current,allowed,invalid){
 if(!purchaseStageTables.some(table=>allowed.includes(table)))return target;
 // Protected factory roles come from the local authority database, never from backup contents.
 const candidates=new Set(),episodeIds=new Set(),origins=[target?.data,current?.data];
 for(const data of origins)if(Array.isArray(data?.purchase_stage_reminder_claims)){
  for(const row of data.purchase_stage_reminder_claims)if(row?.stage!=='delivery'&&row?.episode_id)episodeIds.add(row.episode_id);
 }
 for(const data of origins){
  if(!episodeIds.size||!Array.isArray(data?.purchase_request_history))continue;
  let receipts;
  for(const row of data.purchase_request_history){
   if(!row?.created_by_user_id || !episodeIds.has(row.id) || row.created_by_user_id===purchaseStageRecipients.manager)continue;
   let after;try{after=JSON.parse(row.after_data);}catch{continue;}
   if(after?.decisionAuthorized===true)continue;
   receipts??=approvalReceipts(data);
   if(!receipts.has(approvalKey(row.purchase_request_id,row.created_by_user_id,row.created_at)))candidates.add(row.created_by_user_id);
  }
 }
 const legacyApprovers=new Set();
 if(candidates.size){
  const result=await d1.prepare(`SELECT u.id FROM factory_users u WHERE u.id IN (SELECT value FROM json_each(?)) AND (${legacyApprovalAuthoritySql})`)
   .bind(JSON.stringify([...candidates])).all();
  for(const row of result.results)legacyApprovers.add(row.id);
 }
 return mergePurchaseStageReminderSnapshot(target,current,allowed,invalid,legacyApprovers);
}

function validateEvidence(data,invalid,legacyApprovers){
 if(!Array.isArray(data.purchase_requests)||!Array.isArray(data.purchase_request_history))invalid(failMessage);
 const requests=new Map(data.purchase_requests.map(row=>[row.id,row])),history=new Map(data.purchase_request_history.map(row=>[row.id,row]));
 if(requests.size!==data.purchase_requests.length||history.size!==data.purchase_request_history.length)invalid(failMessage);
 const claims=rowsByKey(data.purchase_stage_reminder_claims,'dedupe_key',claimFields,invalid),events=rowsByKey(data.purchase_stage_reminder_events,'id',eventFields,invalid),identities=new Set();
 let prior,receipts;
 for(const claim of claims.values()){
  const target=purchaseStageReminderTarget(claim.dedupe_key,claim.recipient_user_id),request=requests.get(claim.request_id),episode=history.get(claim.episode_id);
  const identity=JSON.stringify([claim.request_id,claim.episode_id,claim.stage,claim.recipient_user_id,claim.cycle]);
  if(!target||!request||!episode||episode.purchase_request_id!==claim.request_id||target.purchaseRequestId!==claim.request_id||target.episodeId!==claim.episode_id||target.stage!==claim.stage||target.cycle!==claim.cycle||!Number.isSafeInteger(claim.cycle)||!validStamp(claim.attempted_at)||identities.has(identity))invalid(failMessage);
  identities.add(identity);
  let before,after;try{before=JSON.parse(episode.before_data);after=JSON.parse(episode.after_data);}catch{invalid(failMessage);}
  if(claim.stage==='delivery'?(episode.action!=='mark-purchased'||episode.created_by_user_id!==purchaseStageRecipients.buyer||!['purchasing','awaiting_confirmation'].includes(before?.status)||after?.status!=='purchased'):(episode.action!=='approve'||!['pending','under_review'].includes(before?.status)||after?.status!=='approved'))invalid(failMessage);
  if(claim.stage!=='delivery' && (episode.created_by_user_id!==purchaseStageRecipients.manager || request.approved_by_user_id || request.approved_at)){
   const actor=episode.created_by_user_id,at=episode.created_at;
   if(typeof actor!=='string'||!actor||!approvalBeforeAttempt(at,claim.attempted_at)||!request.request_no||request.request_no!==episode.request_no)invalid(failMessage);
   const key=approvalKey(request.id,actor,at);
   if(request.approved_by_user_id!==actor||request.approved_at!==at){
    prior??=priorApprovals(data);
    if(!prior.has(key))invalid(failMessage);
   }
   if(actor!==purchaseStageRecipients.manager&&after.decisionAuthorized!==true&&!legacyApprovers.has(actor)){
    receipts??=approvalReceipts(data);
    if(!receipts.has(key))invalid(failMessage);
   }
  }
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
export function mergePurchaseStageReminderSnapshot(target,current,allowed,invalid=defaultInvalid,legacyApprovers=new Set()){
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
 validateEvidence(target.data,invalid,legacyApprovers);validateEvidence(current.data,invalid,legacyApprovers);
 const data={...target.data,
  purchase_stage_reminder_claims:union(current.data.purchase_stage_reminder_claims,target.data.purchase_stage_reminder_claims,'dedupe_key',claimFields,invalid),
  purchase_stage_reminder_events:union(current.data.purchase_stage_reminder_events,target.data.purchase_stage_reminder_events,'id',eventFields,invalid)};
 validateEvidence(data,invalid,legacyApprovers); // preserved current claims still need target originals
 return {...target,data};
}
