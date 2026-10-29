import {validSummaryDate} from './personnel-summary.mjs';
import {validateManualAttendance} from './manual-attendance.mjs';

export const leaveBackupTables=['personnel_leave_entitlements','personnel_leave_allocations'];
export const manualAttendanceBackupTables=['attendance_manual_requests','attendance_manual_audit'];
const signature=value=>JSON.stringify(value&&typeof value==='object'&&!Array.isArray(value)?Object.keys(value).sort().map(k=>[k,value[k]]):value);
const equal=(a,b)=>signature(a)===signature(b);
const namesEqual=(a,b)=>a.length===b.length&&[...a].sort().every((n,i)=>n===[...b].sort()[i]);
const integer=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const stamp=value=>typeof value==='string'?Date.parse(/^\d{4}-\d\d-\d\d /.test(value)?value.replace(' ','T')+'Z':value):NaN;
const leaveMessage='مبنا، تخصیص، پرسنل و اصل مرخصی باید با ممیزی همان نسخه یکپارچه و بدون تغییر طبقه‌بندی بازیابی شوند.';
const manualMessage='درخواست، ممیزی و اصل تردد دستی باید یکپارچه باشند؛ حذف یا عقب‌گرد سابقهٔ فعلی به مسیر بازیابی تخصصی نیاز دارد.';
function parse(text,fail){try{return JSON.parse(text);}catch{fail();}}
function index(rows,key,fail){const out=new Map();for(const r of rows){if(!r||typeof r[key]!=='string'||!r[key]||out.has(r[key]))fail();out.set(r[key],r);}return out;}
const hasFields=(actual,expected)=>actual&&Object.entries(expected).every(([k,v])=>equal(actual[k],v));

function validateLeaves(data,audits,cutoff,fail){
 const people=index(data.personnel,'id',fail),leaves=index(data.personnel_leaves,'id',fail),policies=index(data.personnel_leave_entitlements,'personnel_id',fail),allocations=index(data.personnel_leave_allocations,'leave_id',fail);
 const events=audits.filter(e=>e?.entity_type==='leave_entitlement'||e?.entity_type==='personnel_leave').map(event=>({event,after:parse(event.after_data,fail)}));
 const policyEvidence=(person,revision)=>events.filter(({event,after})=>event.entity_type==='leave_entitlement'&&event.action==='save_leave_entitlement'&&event.entity_id===person&&after?.personnelId===person&&after.revision===revision);
 for(const {event} of events)if(event.entity_type==='leave_entitlement'&&event.action==='save_leave_entitlement'&&people.has(event.entity_id)&&!policies.has(event.entity_id)&&(!Number.isFinite(cutoff)||!Number.isFinite(stamp(event.created_at))||stamp(event.created_at)<=cutoff))fail();
 for(const p of policies.values()){
  if(!people.has(p.personnel_id)||!validSummaryDate(p.effective_from)||!Number.isSafeInteger(p.opening_minutes)||!integer(p.annual_minutes)||!integer(p.carry_minutes)||!integer(p.revision,1)||!Number.isSafeInteger(p.opening_minutes+p.annual_minutes+p.carry_minutes))fail();
  const expected={personnelId:p.personnel_id,effectiveFrom:p.effective_from,openingMinutes:p.opening_minutes,annualMinutes:p.annual_minutes,carryMinutes:p.carry_minutes,revision:p.revision};
  if(!policyEvidence(p.personnel_id,p.revision).some(({event,after})=>hasFields(after,expected)&&event.created_by_user_id===p.updated_by_user_id&&event.created_by_name===p.updated_by_name))fail();
 }
 const leaveFields={personnelId:'personnel_id',personnelName:'personnel_name',leaveCategory:'leave_category',leaveType:'leave_type',leaveDate:'leave_date',durationDays:'duration_days',coveredDates:'covered_dates',startTime:'start_time',endTime:'end_time',minutes:'minutes',notes:'notes',status:'status'};
 const matchesLeave=(after,l)=>after?.id===l.id&&after.leaveEndDate===(l.leave_end_date||l.leave_date)&&Object.entries(leaveFields).every(([camel,snake])=>after[camel]===l[snake]);
 for(const a of allocations.values()){
  const l=leaves.get(a.leave_id),p=policies.get(a.personnel_id),portions=parse(a.portions,fail);
  if(!l||!people.has(a.personnel_id)||l.personnel_id!==a.personnel_id||l.status!=='registered'||![0,1].includes(a.known_basis)||!Array.isArray(portions))fail();
  if(a.known_basis===0){if(a.annual_minutes!==null||a.unpaid_minutes!==null||a.basis_revision!==0||portions.length)fail();}
  else{
   if(!p||!integer(a.basis_revision,1)||a.basis_revision>p.revision||!policyEvidence(a.personnel_id,a.basis_revision).length||!integer(a.annual_minutes)||!integer(a.unpaid_minutes))fail();
   const dates=new Set();let annual=0,unpaid=0;
   for(const part of portions){if(!part||!validSummaryDate(part.date)||dates.has(part.date)||!integer(part.annualMinutes)||!integer(part.unpaidMinutes))fail();dates.add(part.date);annual+=part.annualMinutes;unpaid+=part.unpaidMinutes;}
   if(!Number.isSafeInteger(annual+unpaid)||annual!==a.annual_minutes||unpaid!==a.unpaid_minutes)fail();
   if(l.leave_category==='annual'){
    let units;if(l.leave_type==='hourly')units=[{date:l.leave_date,minutes:l.minutes}];else{let days=parse(l.covered_dates||'[]',fail);if(!Array.isArray(days))fail();if(!days.length)days=[l.leave_date];units=[...new Set(days)].map(date=>({date,minutes:540}));}
    if(units.length!==portions.length||units.some(u=>!portions.some(part=>part.date===u.date&&part.annualMinutes+part.unpaidMinutes===u.minutes)))fail();
   }else if(portions.length||annual||unpaid)fail();
  }
  const expected={known:a.known_basis===1,annualMinutes:a.annual_minutes,unpaidMinutes:a.unpaid_minutes,portions,basisRevision:a.basis_revision};
  if(!events.some(({event,after})=>event.entity_type==='personnel_leave'&&event.entity_id===a.leave_id&&matchesLeave(after,l)&&equal(after.allocation,expected)))fail();
 }
 // Older primary leaves may legitimately predate allocations. An audit that
 // already recorded an allocation at export time makes an omitted sidecar loss.
 for(const l of leaves.values())if(l.status==='registered'&&!allocations.has(l.id)&&events.some(({event,after})=>event.entity_type==='personnel_leave'&&event.entity_id===l.id&&after?.allocation&&(!Number.isFinite(cutoff)||!Number.isFinite(stamp(event.created_at))||stamp(event.created_at)<=cutoff)))fail();
}

function validateManual(data,current,attendanceColumns,fail){
 const requests=index(data.attendance_manual_requests,'id',fail),audits=index(data.attendance_manual_audit,'id',fail),people=index(data.personnel,'id',fail),attendance=index(data.attendance_records||[],'id',fail);
 // These originals and decisions are immutable, not a best-effort union with
 // unrelated present data. Existing rows must occur byte-for-byte in target.
 for(const table of manualAttendanceBackupTables){const target=index(data[table],'id',fail);for(const row of current.data[table])if(!target.has(row.id)||!equal(target.get(row.id),row))fail();}
 const decisions=[];
 for(const r of requests.values()){
  if(!people.has(r.personnel_id)||!['pending','approved','rejected'].includes(r.status)||!r.created_by?.trim()||!r.created_by_name?.trim()||!Number.isFinite(stamp(r.created_at)))fail();
  let proposal;try{proposal=validateManualAttendance({kind:r.kind,personnelId:r.personnel_id,workDate:r.work_date,firstIn:r.first_in,lastOut:r.last_out,reason:r.reason,notes:r.notes,sourceId:r.source_id});}catch{fail();}
  if(proposal.workedMinutes!==r.worked_minutes)fail();
  const original=parse(r.original_data,fail);
  if(r.kind==='manual'?original!==null:!original||Array.isArray(original)||!namesEqual(Object.keys(original),attendanceColumns)||original.id!==r.source_id||original.personnel_id!==r.personnel_id||original.work_date!==r.work_date)fail();
  const history=[...audits.values()].filter(a=>a.request_id===r.id),requested=history.filter(a=>a.action==='requested'),reviewed=history.filter(a=>a.action===r.status);
  if(requested.length!==1||requested[0].actor_id!==r.created_by||requested[0].actor_name!==r.created_by_name||!equal(parse(requested[0].before_data,fail),original)||!equal(parse(requested[0].after_data,fail),proposal))fail();
  if(r.status==='pending'){
   if(history.length!==1||r.revision!==0||r.attendance_id||r.reviewed_by||r.reviewed_by_name||r.reviewed_at||r.review_note)fail();
  }else{
   const review=reviewed[0];
   if(history.length!==2||reviewed.length!==1||r.revision!==1||!r.reviewed_by||!r.reviewed_at||review.actor_id!==r.reviewed_by||review.actor_name!==r.reviewed_by_name||review.note!==r.review_note||!equal(parse(review.before_data,fail),original))fail();
   const after=parse(review.after_data,fail);
   if(r.status==='rejected'){if(r.attendance_id||!r.review_note?.trim()||!equal(after,original))fail();}
   else{
    const id=original?original.id:'MATATT-'+r.id,expected=original?{...original,first_in:r.first_in,last_out:r.last_out,worked_minutes:r.worked_minutes}:{id,personnel_id:r.personnel_id,work_date:r.work_date,first_in:r.first_in,last_out:r.last_out,worked_minutes:r.worked_minutes,source_file:'manual-attendance:'+r.id};
    if(r.attendance_id!==id||!attendance.has(id)||!equal(after,expected))fail();
    if(!original){
     // Match the actual manual INSERT's provenance and storage defaults. These
     // zero defaults remain unknown measurements in the scoped display API.
     const canonical=attendance.get(id),defaults={personnel_name:r.personnel_name,device_code:'manual:'+r.personnel_id,created_by_user_id:r.reviewed_by,created_by_name:r.reviewed_by_name,weekday:'',status:'',overtime_minutes:0,undertime_minutes:0,delay_minutes:0,early_leave_minutes:0,hourly_leave_minutes:0};
     if(!hasFields(canonical,defaults))fail();
    }
    decisions.push({request:r,original,after});
   }
  }
 }
 if([...audits.values()].some(a=>!requests.has(a.request_id)))fail();
 // A later approved correction may supersede an older approved time. Every
 // saved result must still lead to the canonical attendance through originals.
 const reachesCurrent=(decision,seen=new Set())=>{
  if(seen.has(decision))return false;seen.add(decision);
  if(hasFields(attendance.get(decision.request.attendance_id),decision.after))return true;
  return decisions.some(next=>next!==decision&&next.request.attendance_id===decision.request.attendance_id&&next.original&&hasFields(next.original,decision.after)&&reachesCurrent(next,new Set(seen)));
 };
 if(decisions.some(d=>!reachesCurrent(d)))fail();
 for(const a of attendance.values())if(String(a.source_file||'').startsWith('manual-attendance:')&&!decisions.some(d=>d.request.kind==='manual'&&d.request.id===a.source_file.slice('manual-attendance:'.length)&&d.request.attendance_id===a.id))fail();
}

/** Normalize only a complete older archive. No mutation or invented HR rows. */
export async function prepareHrFinanceBackup(d1,target,current,allowed,invalid){
 const installed=(await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('personnel_leave_entitlements','personnel_leave_allocations','attendance_manual_requests','attendance_manual_audit','attendance_records')").all()).results.map(r=>r.name);
 const leaveSelected=['personnel','personnel_leaves',...leaveBackupTables].some(n=>allowed.includes(n))&&leaveBackupTables.some(n=>installed.includes(n));
 const manualSelected=['personnel','attendance_records',...manualAttendanceBackupTables].some(n=>allowed.includes(n))&&manualAttendanceBackupTables.some(n=>installed.includes(n));
 if(!leaveSelected&&!manualSelected)return target;
 const failLeave=()=>invalid(leaveMessage),failManual=()=>invalid(manualMessage);
 if(leaveSelected&&(!leaveBackupTables.every(n=>installed.includes(n))||!['personnel','personnel_leaves',...leaveBackupTables].every(n=>allowed.includes(n))))failLeave();
 const manualGroup=['personnel',...manualAttendanceBackupTables,...(installed.includes('attendance_records')?['attendance_records']:[])];
 if(manualSelected&&(!manualAttendanceBackupTables.every(n=>installed.includes(n))||!manualGroup.every(n=>allowed.includes(n))))failManual();
 if(!target?.data||!current?.data||!Array.isArray(target.tables))return target;
 const selected=[...(leaveSelected?leaveBackupTables:[]),...(manualSelected?manualAttendanceBackupTables:[])],missing=selected.filter(n=>!Object.hasOwn(target.data,n));
 const auditRows=allowed.includes('audit_events')?target.data.audit_events:(await d1.prepare("SELECT * FROM audit_events WHERE entity_type IN ('leave_entitlement','personnel_leave')").all()).results;
 if(!Array.isArray(auditRows))return target;
 const cutoff=stamp(target.exportedAt);
 if(missing.length){
  if(!Number.isFinite(cutoff)||!namesEqual(target.tables,allowed.filter(n=>!missing.includes(n)))||!namesEqual(Object.keys(target.data),target.tables))invalid('جدول‌های پشتیبان منابع انسانی ناقص است؛ فقط نسخهٔ کامل قدیمی قابل تبدیل است.');
  for(const group of [leaveBackupTables,manualAttendanceBackupTables]){const count=group.filter(n=>missing.includes(n)).length;if(count&&count!==group.length)invalid('جدول‌های مبنا و ممیزی منابع انسانی در پشتیبان ناقص است.');}
  if(missing.some(n=>leaveBackupTables.includes(n))&&auditRows.some(e=>(e.entity_type==='leave_entitlement'||e.entity_type==='personnel_leave'&&parse(e.after_data,failLeave)?.allocation)&&(!Number.isFinite(stamp(e.created_at))||stamp(e.created_at)<=cutoff)))invalid('پشتیبان ممیزی مبنا یا تخصیص مرخصی دارد ولی دفتر همان نسخه ناقص است.');
  if(missing.some(n=>manualAttendanceBackupTables.includes(n))&&(current.data.attendance_manual_requests?.length||current.data.attendance_manual_audit?.length))failManual();
  target={...target,tables:[...target.tables,...missing],data:{...target.data,...Object.fromEntries(missing.map(n=>[n,[]]))}};
 }
 const required=[...selected,...(leaveSelected?['personnel','personnel_leaves']:manualGroup)];
 if(!required.every(n=>Array.isArray(target.data[n]))||!selected.every(n=>Array.isArray(current.data[n])))return target;
 if(leaveSelected)validateLeaves(target.data,auditRows,cutoff,failLeave);
 if(manualSelected){const columns=installed.includes('attendance_records')?(await d1.prepare('PRAGMA table_info(attendance_records)').all()).results.map(r=>r.name):[];validateManual(target.data,current,columns,failManual);}
 return target;
}
