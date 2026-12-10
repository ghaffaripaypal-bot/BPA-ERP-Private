import {isSystemOwner} from './system-access.mjs';
import {permissionAllows,resolveAccess} from './access-policy.mjs';
import {actualDateError,productionDateKey} from './factory-integrity.mjs';
import {injectionEligibility} from './injection-mold-catalog.mjs';
import {reportInstantIso} from './report-time.mjs';
import {findInjectionWorkbookReference} from './injection-mold-workbook-reference.mjs';

const fail=code=>{throw Error(code);};
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
const massUnit=unit=>['kg','kilogram','kilograms','کیلو','کیلوگرم','g','gr','gram','grams','گرم'].includes(String(unit||'').trim().replace(/[\s‌]/g,'').toLowerCase());
const persianCalendar=new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'});
function validJalaliDate(value){
 if(typeof value!=='string'||!/^\d{4}\/\d{2}\/\d{2}$/.test(value))return false;
 const year=Number(value.slice(0,4));if(year<1200||year>1600)return false;
 let low=Math.floor(Date.UTC(year+621,2,18)/86400000),high=Math.floor(Date.UTC(year+622,2,25)/86400000);
 while(low<=high){const mid=Math.floor((low+high)/2),p=Object.fromEntries(persianCalendar.formatToParts(new Date(mid*86400000)).map(x=>[x.type,x.value]));
  const key=`${p.year.padStart(4,'0')}/${p.month}/${p.day}`;if(key===value)return true;if(key<value)low=mid+1;else high=mid-1;}
 return false;
}

// Snapshot the actor, permissions and all identity sources under the same SQLite
// write transaction as the insert. A changed grant, catalog or mold fails closed.
const selectState=standards=>`SELECT json_object(
 'user',json((SELECT json_object('id',id,'role',role_title,'active',is_active) FROM factory_users WHERE id=?)),
 'session',json((SELECT json_object('user',user_id,'valid',CASE WHEN expires_at>CURRENT_TIMESTAMP AND revoked_at='' THEN 1 ELSE 0 END) FROM app_sessions WHERE id=?)),
 'roles',json(COALESCE((SELECT json_group_array(json_object('v',view_id,'view',can_view,'record',can_record,'edit',can_edit,'approve',can_approve)) FROM (SELECT * FROM role_permissions WHERE role_title=? ORDER BY view_id)),'[]')),
 'overrides',json(COALESCE((SELECT json_group_array(json_object('v',view_id,'view',can_view,'record',can_record,'edit',can_edit,'approve',can_approve)) FROM (SELECT * FROM user_permission_overrides WHERE user_id=? ORDER BY view_id)),'[]')),
 'catalog',json(COALESCE((SELECT json_group_array(json_object('id',id,'code',code,'name',name,'unit',base_unit,'active',is_active)) FROM (SELECT * FROM inventory_catalog ORDER BY id)),'[]')),
 'molds',json(COALESCE((SELECT json_group_array(json_object('id',id,'code',code,'name',name,'active',is_active)) FROM (SELECT * FROM master_definitions WHERE category='mold' ORDER BY id)),'[]')),
 'standards',json(COALESCE((SELECT json_group_array(json_object('id',id,'part',part_id,'material',material_id,'mold',mold_code,'weight',grams_per_piece,'date',effective_date,'note',note,'revision',revision)) FROM (${standards})),'[]'))
 ) AS value`;
const stateSql=selectState('SELECT * FROM injection_weight_standards ORDER BY part_id,revision');
const entryStateSql=selectState(`SELECT s.* FROM injection_weight_standards s
 WHERE s.revision=(SELECT MAX(n.revision) FROM injection_weight_standards n WHERE n.part_id=s.part_id)
 ORDER BY s.part_id`);
const snapshotArgs=user=>[user.id,user.sessionId,user.roleTitle,user.id];
function authorize(user){
 if(!user?.id||typeof user.sessionId!=='string'||!user.sessionId||!isSystemOwner(user)||!permissionAllows(user,'master-definitions','edit'))fail('INJECTION_WEIGHT_FORBIDDEN');
}
function normalize(input){
 if(!input||typeof input!=='object'||typeof input.operationId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(input.operationId)||
  typeof input.sourceName!=='string'||!input.sourceName.trim()||input.sourceName.length>200||/[\\/]/.test(input.sourceName)||[...input.sourceName].some(c=>c.charCodeAt(0)<32)||
  !/^[a-f0-9]{64}$/.test(String(input.sourceSha256||''))||!validJalaliDate(input.effectiveDate)||productionDateKey(input.effectiveDate)!==input.effectiveDate||actualDateError(input.effectiveDate)||
  typeof input.reason!=='string'||input.reason.trim().length<5||input.reason.length>500||!Array.isArray(input.rows)||!input.rows.length||input.rows.length>200)fail('INJECTION_WEIGHT_INVALID');
 const manual=input.sourceType==='manual';if(input.sourceType!==undefined&&!manual)fail('INJECTION_WEIGHT_INVALID');
 const seen=new Set(),sourceCells=new Set();
 const rows=input.rows.map(row=>{
  if(!row||typeof row.partCode!=='string'||!row.partCode.trim()||typeof row.materialName!=='string'||!row.materialName.trim()||
   typeof row.moldCode!=='string'||!row.moldCode.trim()||typeof row.gramsPerPiece!=='number'||!Number.isFinite(row.gramsPerPiece)||row.gramsPerPiece<=0||row.gramsPerPiece>1e6||
   typeof row.sourceSheet!=='string'||!row.sourceSheet.trim()||row.sourceSheet.length>100||!Number.isSafeInteger(row.sourceRow)||row.sourceRow<1||row.sourceRow>100000||
   row.note!==undefined&&typeof row.note!=='string')fail('INJECTION_WEIGHT_INVALID');
  const note=String(row.note||'').trim();if(note.length>500||/^[=+@-]/.test(note)||[...note].some(c=>c.charCodeAt(0)<32&&c!=='\n'))fail('INJECTION_WEIGHT_INVALID');
  if(manual&&(typeof row.materialId!=='string'||!row.materialId.trim())||!manual&&row.materialId!==undefined)fail('INJECTION_WEIGHT_INVALID');
  const normalized={partCode:row.partCode.trim().toUpperCase(),moldCode:row.moldCode.trim().toUpperCase(),materialName:row.materialName.trim(),gramsPerPiece:row.gramsPerPiece,note,sourceSheet:row.sourceSheet.trim(),sourceRow:row.sourceRow,...(manual?{materialId:row.materialId.trim()}:{})};
  const sourceKey=JSON.stringify([normalized.sourceSheet,normalized.sourceRow]);
  if(seen.has(normalized.partCode)||sourceCells.has(sourceKey))fail('INJECTION_WEIGHT_INVALID');seen.add(normalized.partCode);sourceCells.add(sourceKey);return normalized;
 }).sort((a,b)=>a.partCode.localeCompare(b.partCode,'en'));
 return {operationId:input.operationId,sourceName:input.sourceName.trim(),sourceSha256:input.sourceSha256,effectiveDate:input.effectiveDate,reason:input.reason.trim(),rows,...(manual?{sourceType:'manual'}:{})};
}
async function existingBatch(db,id){return db.prepare('SELECT id,manifest_hash,actor_id FROM injection_weight_batches WHERE id=?').bind(id).first();}
async function authorizedState(db,user,sql=stateSql){
 authorize(user);
 const snapshot=(await db.prepare(sql).bind(...snapshotArgs(user)).first())?.value;if(typeof snapshot!=='string')fail('INJECTION_WEIGHT_CONFLICT');
 const state=JSON.parse(snapshot);
 if(!state.user||state.user.role!==user.roleTitle||Number(state.user.active)!==1||state.session?.user!==user.id||state.session.valid!==1)fail('INJECTION_WEIGHT_FORBIDDEN');
 const permissionRows=rows=>rows.map(row=>({viewId:row.v,canView:row.view,canRecord:row.record,canEdit:row.edit,canApprove:row.approve}));
 // Re-evaluate current grants from the same snapshot that the transaction later
 // fences. Session-resolved permissions alone may already be stale.
 authorize({...user,permissions:resolveAccess(user.roleTitle,permissionRows(state.roles),permissionRows(state.overrides))});
 return {state,snapshot};
}
const storedCode=value=>String(value).trim().toUpperCase();
function collectWeightObservation(entries,key,value,order){
 let entry=entries.get(key);
 if(!entry){
  entries.set(key,{value:{...value},order,firstWeight:value.gramsPerPiece,varied:false,readings:new Map([[value.moldCode,new Set([value.gramsPerPiece])]])});
  return;
 }
 if(entry.firstWeight!==value.gramsPerPiece)entry.varied=true;
 if(order>entry.order){
  entry.value={...value};entry.order=order;
  entry.readings=new Map([[value.moldCode,new Set([value.gramsPerPiece])]]);
 }else if(order===entry.order){
  for(const field of ['moldCode','materialId','gramsPerPiece'])if(entry.value[field]!==value[field])entry.value[field]=null;
  let weights=entry.readings.get(value.moldCode);
  if(!weights)entry.readings.set(value.moldCode,weights=new Set());
  weights.add(value.gramsPerPiece);
 }
}
function describeWeightObservation({value,varied,readings}){
 const conflictingReadings=[...readings].flatMap(([moldCode,weights])=>[...weights].map(gramsPerPiece=>({moldCode,gramsPerPiece})));
 return {...value,varied,...(conflictingReadings.length>1?{conflictingReadings:conflictingReadings.sort((a,b)=>a.moldCode.localeCompare(b.moldCode,'en')||a.gramsPerPiece-b.gramsPerPiece)}:{})};
}
async function readWeightObservations(db,partsById,materialsById){
 if(!partsById.size)return [];
 // Bind the exact output receipt and its catalog item; names and estimated
 // consumption cannot supply a missing part identity or a measured weight.
 const detailsJson="CASE WHEN json_valid(d.details_json) THEN d.details_json ELSE '{}' END";
 const basisPath='$.injection.consumption';
 const rows=(await db.prepare(`SELECT o.catalog_item_id AS partId,w.work_date AS workDate,w.created_at AS createdAt,w.mold_code AS moldCode,
  json_extract(${detailsJson},'${basisPath}.version') AS basisVersion,
  json_extract(${detailsJson},'${basisPath}.pieceWeightGrams') AS grams,
  w.material_name AS workflowMaterial,r.material_name AS requestMaterial,m.item_name AS stockMaterial,m.catalog_item_id AS materialId
  FROM injection_output_receipts o
  JOIN workflow_records w ON w.id=o.workflow_record_id AND w.form_type='injection' AND w.result<>'cancelled'
  JOIN inventory_items i ON i.id=o.inventory_item_id AND i.catalog_item_id=o.catalog_item_id AND i.warehouse_id=o.warehouse_id AND i.unit='عدد'
  JOIN record_operation_details d ON d.record_id=w.id AND d.record_type='production'
  LEFT JOIN injection_material_requests r ON r.id=w.injection_material_request_id
  LEFT JOIN inventory_items m ON m.id=r.material_item_id
  WHERE o.catalog_item_id IN (SELECT value FROM json_each(?))
  AND json_type(${detailsJson},'${basisPath}.version')='integer'
  AND json_type(${detailsJson},'${basisPath}.pieceWeightGrams') IN ('integer','real')`).bind(JSON.stringify([...partsById.keys()])).all()).results;
 const latest=new Map(),latestByPartMold=new Map();
 for(const row of rows){
  const part=partsById.get(row.partId);
  const workDate=productionDateKey(row.workDate),time=reportInstantIso(row.createdAt);
  if(!part?.molds.some(mold=>mold.code===row.moldCode)||!workDate||!time||row.basisVersion!==1||!Number.isFinite(row.grams)||row.grams<=0||row.grams>1e6)continue;
  const materialId=materialsById.has(row.materialId)&&row.workflowMaterial&&row.workflowMaterial===row.requestMaterial&&row.requestMaterial===row.stockMaterial?row.materialId:null;
  const order=workDate+' '+time;
  const value={partCode:part.code,workDate,moldCode:row.moldCode,materialId,gramsPerPiece:row.grams};
  collectWeightObservation(latest,row.partId,value,order);
  if(part.molds.length>1){
   let byMold=latestByPartMold.get(row.partId);
   if(!byMold)latestByPartMold.set(row.partId,byMold=new Map());
   collectWeightObservation(byMold,row.moldCode,value,order);
  }
 }
 return [...latest].map(([partId,entry])=>{
  const moldEntries=latestByPartMold.get(partId);
  return {...describeWeightObservation(entry),...(moldEntries&&{moldObservations:[...moldEntries.values()].map(describeWeightObservation)})};
 });
}

export async function readWeightEntryOptions(db,user){
 const {state}=await authorizedState(db,user,entryStateSql);
 const molds=state.molds.map(m=>({id:m.id,category:'mold',code:m.code,name:m.name,isActive:m.active}));
 const counts=new Map(),materialsById=new Map(),catalogById=new Map(),partsById=new Map();
 for(const item of state.catalog){
  catalogById.set(item.id,item);
  if(Number(item.active)!==1)continue;
  const code=storedCode(item.code);
  counts.set(code,(counts.get(code)||0)+1);
  if(massUnit(item.unit))materialsById.set(item.id,{id:item.id,code:item.code,name:item.name,unit:item.unit});
 }
 for(const part of state.catalog){
  if(Number(part.active)!==1||part.unit!=='عدد'||counts.get(storedCode(part.code))!==1)continue;
  const value=injectionEligibility({id:part.id,code:part.code,isActive:part.active,baseUnit:part.unit},molds);
  if(value.status!=='unmapped')
   partsById.set(part.id,{code:part.code,name:part.name,molds:value.molds.map(mold=>({code:mold.code,name:mold.name}))});
 }
 const standards=state.standards.filter(standard=>partsById.has(standard.part)).map(standard=>({
  partCode:partsById.get(standard.part).code,
  materialId:standard.material,
  materialName:catalogById.get(standard.material)?.name||'',
  moldCode:standard.mold,
  gramsPerPiece:standard.weight,
  effectiveDate:standard.date,
  revision:standard.revision,
  note:standard.note||'',
 }));
 const parts=[...partsById.values()];
 const workbookReferences=[...partsById].flatMap(([id,part])=>part.molds.flatMap(mold=>{
  const source=findInjectionWorkbookReference(part.code,mold.code,id);
  if(!source||source.gramsPerPiece===null)return [];
  return [{partCode:source.partCode,moldCode:source.moldCode,sourceRow:source.sourceRow,gramsPerPiece:source.gramsPerPiece}];
 }));
 return {parts,materials:[...materialsById.values()],standards,workbookReferences,observations:await readWeightObservations(db,partsById,materialsById)};
}
async function prepare(db,raw,user){
 authorize(user);const input=normalize(raw),manifestHash=await digest(JSON.stringify(input));
 const {state,snapshot}=await authorizedState(db,user);
 const previous=await existingBatch(db,input.operationId);
 if(previous){if(previous.manifest_hash!==manifestHash||previous.actor_id!==user.id)fail('INJECTION_WEIGHT_CONFLICT');return {input,manifestHash,replayed:true};}
 const catalog=state.catalog,molds=state.molds.map(m=>({id:m.id,category:'mold',code:m.code,name:m.name,isActive:m.active}));
 const rows=input.rows.map(row=>{
  const parts=catalog.filter(c=>String(c.code).trim().toUpperCase()===row.partCode&&Number(c.active)===1);
  const materials=catalog.filter(c=>String(c.name).trim()===row.materialName&&Number(c.active)===1&&(!input.sourceType||c.id===row.materialId));
  if(parts.length!==1||materials.length!==1||parts[0].id===materials[0].id||!massUnit(materials[0].unit))fail('INJECTION_WEIGHT_INVALID');
  const part=parts[0],material=materials[0],eligibility=injectionEligibility({id:part.id,code:part.code,isActive:part.active,baseUnit:part.unit},molds);
  if(eligibility.status!=='eligible'||!eligibility.molds.some(m=>m.code===row.moldCode))fail('INJECTION_WEIGHT_INVALID');
  const prior=state.standards.filter(s=>s.part===part.id).sort((a,b)=>b.revision-a.revision)[0]||null;
  if(prior&&(!prior.date||input.effectiveDate<prior.date))fail('INJECTION_WEIGHT_INVALID');
  return {...row,partId:part.id,partName:part.name,materialId:material.id,materialUnit:material.unit,revision:Number(prior?.revision||0)+1,before:prior};
 });
 const sessionHash=await digest(user.sessionId);
 const previewHash=await digest(JSON.stringify({manifestHash,actorId:user.id,sessionHash,snapshot,rows}));
 return {input,manifestHash,snapshot,previewHash,rows,replayed:false};
}
export async function previewWeightStandards(db,input,user){
 const p=await prepare(db,input,user);return p.replayed?{replayed:true,operationId:p.input.operationId}:{replayed:false,previewHash:p.previewHash,rows:p.rows,warnings:p.rows.filter(r=>r.note).map(r=>({partCode:r.partCode,sourceRow:r.sourceRow,message:'توضیح مالک برای این ردیف باید پیش از ثبت بررسی و تأیید شود.'}))};
}
export async function applyWeightStandards(db,input,user){
 const p=await prepare(db,input,user);if(p.replayed)return {replayed:true,operationId:p.input.operationId};
 if(typeof input.previewHash!=='string'||input.previewHash!==p.previewHash)fail('INJECTION_WEIGHT_CONFLICT');
 if(p.rows.some(row=>row.note)&&input.acknowledgeNotes!==true)fail('INJECTION_WEIGHT_ACK_REQUIRED');
 const batch=db.prepare('INSERT INTO injection_weight_batches(id,manifest_hash,source_sha256,source_name,actor_id,actor_name) VALUES(?,?,?,?,?,?)').bind(p.input.operationId,p.manifestHash,p.input.sourceSha256,p.input.sourceName,user.id,user.displayName||'');
 const guard=db.prepare(`SELECT CASE WHEN (${stateSql.replace(/ AS value$/, '')})=? THEN 1 ELSE json('INJECTION_WEIGHT_CONFLICT') END`).bind(...snapshotArgs(user),p.snapshot);
 const inserts=p.rows.map(row=>db.prepare(`INSERT INTO injection_weight_standards(id,part_id,material_id,mold_code,grams_per_piece,effective_date,revision,batch_id,reason,note) VALUES(?,?,?,?,?,?,?,?,?,?)`).bind('IWS-'+crypto.randomUUID(),row.partId,row.materialId,row.moldCode,row.gramsPerPiece,p.input.effectiveDate,row.revision,p.input.operationId,p.input.reason,row.note));
 const audit=db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'injection-weight-standards','apply','injection_weight_batch',?,?,?,?,?,?)`).bind('AUD-'+crypto.randomUUID(),p.input.operationId,p.input.reason,JSON.stringify(p.rows.map(r=>({partId:r.partId,before:r.before}))),JSON.stringify({sourceName:p.input.sourceName,...(p.input.sourceType==='manual'?{sourceKind:'manual',sourceDigest:p.input.sourceSha256}:{sourceSha256:p.input.sourceSha256}),effectiveDate:p.input.effectiveDate,notesAcknowledged:p.rows.some(r=>r.note)?true:false,rows:p.rows.map(row=>{const value={...row};delete value.before;return value;})}),user.id,user.displayName||'');
 const revision=db.prepare('UPDATE operation_revision SET revision=revision+1 WHERE id=1');
 const revisionGuard=db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('INJECTION_WEIGHT_CONFLICT') END");
 try{await db.batch([guard,batch,...inserts,revision,revisionGuard,audit]);}catch(error){
  const saved=await existingBatch(db,p.input.operationId);if(saved?.manifest_hash===p.manifestHash&&saved.actor_id===user.id)return {replayed:true,operationId:p.input.operationId};
  throw Error('INJECTION_WEIGHT_CONFLICT',{cause:error});
 }
 return {replayed:false,operationId:p.input.operationId,rows:p.rows.length};
}
