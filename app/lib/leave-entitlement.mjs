import {canManageAllLeaves,canAccessLeavePerson} from './leave-access.mjs';
import {validSummaryDate} from './personnel-summary.mjs';
export const ENTITLEMENT_DAY_MINUTES=540;
export class LeaveEntitlementError extends Error {constructor(message,status=400){super(message);this.status=status;}}
const fail=(message,status=400)=>{throw new LeaveEntitlementError(message,status);};
export async function ensureLeaveEntitlementSchema(db){
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS personnel_leave_entitlements(personnel_id TEXT PRIMARY KEY NOT NULL REFERENCES personnel(id),effective_from TEXT NOT NULL,opening_minutes INTEGER NOT NULL,annual_minutes INTEGER NOT NULL CHECK(annual_minutes>=0),carry_minutes INTEGER NOT NULL CHECK(carry_minutes>=0),revision INTEGER NOT NULL CHECK(revision>0),updated_by_user_id TEXT NOT NULL,updated_by_name TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS personnel_leave_allocations(leave_id TEXT PRIMARY KEY NOT NULL REFERENCES personnel_leaves(id),personnel_id TEXT NOT NULL REFERENCES personnel(id),known_basis INTEGER NOT NULL CHECK(known_basis IN(0,1)),annual_minutes INTEGER,unpaid_minutes INTEGER,portions TEXT NOT NULL DEFAULT '[]',basis_revision INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_leave_allocations_person ON personnel_leave_allocations(personnel_id)')
  ]);
}
// One SQL statement captures both policy and every primary/allocation row. The
// identical expression is checked inside the caller's atomic leave-write batch.
const snapshotSql=`SELECT json_array(
  (SELECT json_array(effective_from,opening_minutes,annual_minutes,carry_minutes,revision) FROM personnel_leave_entitlements WHERE personnel_id=?),
  (SELECT json_group_array(json_array(id,leave_category,leave_type,leave_date,covered_dates,minutes,status,known_basis,annual_minutes,unpaid_minutes,portions,basis_revision)) FROM
    (SELECT l.id,l.leave_category,l.leave_type,l.leave_date,l.covered_dates,l.minutes,l.status,a.known_basis,a.annual_minutes,a.unpaid_minutes,a.portions,a.basis_revision
     FROM personnel_leaves l LEFT JOIN personnel_leave_allocations a ON a.leave_id=l.id WHERE l.personnel_id=? ORDER BY l.id))
) AS snapshot`;
async function snapshot(db,personnelId){const row=await db.prepare(snapshotSql).bind(personnelId,personnelId).first();const raw=row.snapshot;const [policyText,rowsText]=JSON.parse(raw);const p=typeof policyText==='string'?JSON.parse(policyText):policyText;const rawRows=typeof rowsText==='string'?JSON.parse(rowsText):rowsText;return {raw,policy:p?{effectiveFrom:p[0],openingMinutes:p[1],annualMinutes:p[2],carryMinutes:p[3],revision:p[4]}:null,rows:rawRows.map(r=>({id:r[0],leaveCategory:r[1],leaveType:r[2],leaveDate:r[3],coveredDates:r[4],minutes:r[5],status:r[6],knownBasis:r[7],annualMinutes:r[8],unpaidMinutes:r[9],portions:r[10],basisRevision:r[11]}))};}
function fence(db,personnelId,raw){return db.prepare(`SELECT CASE WHEN (${snapshotSql})=? THEN 1 ELSE json('LEAVE_ENTITLEMENT_CONFLICT') END`).bind(personnelId,personnelId,raw);}
function units(row){if(row.leaveType==='hourly'){if(!Number.isSafeInteger(row.minutes)||row.minutes<0)fail('مصرف مرخصی ثبت‌شده معتبر نیست؛ داده باید بررسی شود.',409);return [{date:row.leaveDate,minutes:row.minutes}];}let dates;try{dates=JSON.parse(row.coveredDates||'[]');}catch{dates=[];}if(!Array.isArray(dates)||!dates.length)dates=[row.leaveDate];return [...new Set(dates)].map(date=>({date,minutes:540}));}
function consumed(rows,policy,excludeId=''){return rows.filter(r=>r.id!==excludeId&&r.status==='registered'&&r.leaveCategory==='annual').reduce((sum,row)=>{
  if(row.leaveType==='hourly'&&row.leaveDate<=policy.effectiveFrom)return sum;
  let portions=null;if(row.knownBasis===1){try{portions=JSON.parse(row.portions);}catch{ /* best-effort: failure is intentionally ignored */ }}
  return sum+(Array.isArray(portions)?portions.filter(p=>p.date>policy.effectiveFrom).reduce((s,p)=>s+p.annualMinutes,0):units(row).filter(p=>p.date>policy.effectiveFrom).reduce((s,p)=>s+p.minutes,0));
},0);}
function summary(personnelId,s){if(!s.policy)return{personnelId,known:false,revision:0,effectiveFrom:null,openingMinutes:null,annualMinutes:null,carryMinutes:null,consumedMinutes:null,availableMinutes:null,dayMinutes:540};const used=consumed(s.rows,s.policy);return{personnelId,known:true,...s.policy,consumedMinutes:used,availableMinutes:s.policy.openingMinutes+s.policy.annualMinutes+s.policy.carryMinutes-used,dayMinutes:540};}
export async function leaveEntitlementSummary(db,personnelId){return summary(personnelId,await snapshot(db,personnelId));}
export async function leaveEntitlementData(db,user,access){
  const ids=access.all?(await db.prepare('SELECT id FROM personnel ORDER BY id').all()).results.map(r=>r.id):(access.personnelIds||[]);
  const balances=await Promise.all(ids.filter(id=>canAccessLeavePerson(access,id)).map(id=>leaveEntitlementSummary(db,id)));
  return {balances,canManage:canManageAllLeaves(user),dayMinutes:540};
}
export async function saveLeaveEntitlement(db,user,input){
  if(!canManageAllLeaves(user))fail('فقط مدیر و رستمی مجاز به تعیین مانده مرخصی هستند.',403);
  const personnelId=String(input.personnelId||''),effectiveFrom=String(input.effectiveFrom||'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if(!personnelId||!validSummaryDate(effectiveFrom))fail('پرسنل و تاریخ مبنای معتبر را وارد کنید.');
  for(const key of ['openingMinutes','annualMinutes','carryMinutes','expectedRevision'])if(typeof input[key]!=='number'||!Number.isSafeInteger(input[key])||(key!=='openingMinutes'&&input[key]<0))fail('مقادیر دستی و نسخه مبنا باید صریح و به دقیقه صحیح وارد شوند.');
  if(!Number.isSafeInteger(input.openingMinutes+input.annualMinutes+input.carryMinutes))fail('جمع مقادیر معتبر نیست.');
  const person=await db.prepare('SELECT id FROM personnel WHERE id=?').bind(personnelId).first();if(!person)fail('پرسنل یافت نشد.',404);
  const s=await snapshot(db,personnelId);if((s.policy?.revision||0)!==input.expectedRevision)fail('مانده هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);
  const after={personnelId,effectiveFrom,openingMinutes:input.openingMinutes,annualMinutes:input.annualMinutes,carryMinutes:input.carryMinutes,revision:input.expectedRevision+1};
  // Validate the proposed basis against relevant history before any policy/audit write.
  consumed(s.rows,after);
  try{await db.batch([
    fence(db,personnelId,s.raw),
    db.prepare(`INSERT INTO personnel_leave_entitlements(personnel_id,effective_from,opening_minutes,annual_minutes,carry_minutes,revision,updated_by_user_id,updated_by_name) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(personnel_id) DO UPDATE SET effective_from=excluded.effective_from,opening_minutes=excluded.opening_minutes,annual_minutes=excluded.annual_minutes,carry_minutes=excluded.carry_minutes,revision=excluded.revision,updated_by_user_id=excluded.updated_by_user_id,updated_by_name=excluded.updated_by_name,updated_at=CURRENT_TIMESTAMP`).bind(personnelId,effectiveFrom,after.openingMinutes,after.annualMinutes,after.carryMinutes,after.revision,user.id,user.displayName),
    db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'payroll','save_leave_entitlement','leave_entitlement',?,'ویرایش دستی مبنای مانده مرخصی',?,?,?,?)`).bind('AUD-'+crypto.randomUUID(),personnelId,JSON.stringify(s.policy),JSON.stringify(after),user.id,user.displayName)
  ]);}catch(error){if(String(error).includes('malformed JSON'))fail('مانده یا مصرف مرخصی هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);throw error;}
  return leaveEntitlementSummary(db,personnelId);
}
export async function prepareLeaveAllocation(db,{before=null,after=null}){
  const ids=[...new Set([before?.personnelId,after?.personnelId].filter(Boolean))],states=new Map();for(const id of ids)states.set(id,await snapshot(db,id));
  const fences=ids.map(id=>fence(db,id,states.get(id).raw));const statements=[];
  if(!after||after.status!=='registered'){if(before)statements.push(db.prepare('DELETE FROM personnel_leave_allocations WHERE leave_id=?').bind(before.id));return{fences,statements,allocation:null,warning:''};}
  const s=states.get(after.personnelId),policy=s.policy,known=Boolean(policy),portions=[];let annualMinutes=0,unpaidMinutes=0;
  if(after.leaveCategory==='annual'&&policy){let remaining=Math.max(0,policy.openingMinutes+policy.annualMinutes+policy.carryMinutes-consumed(s.rows,policy,before?.id));for(const u of units(after)){const annual=u.date<=policy.effectiveFrom?u.minutes:Math.min(remaining,u.minutes);if(u.date>policy.effectiveFrom)remaining-=annual;portions.push({date:u.date,annualMinutes:annual,unpaidMinutes:u.minutes-annual});annualMinutes+=annual;unpaidMinutes+=u.minutes-annual;}}
  const allocation={known,annualMinutes:known?annualMinutes:null,unpaidMinutes:known?unpaidMinutes:null,portions,basisRevision:policy?.revision||0};
  statements.push(db.prepare(`INSERT INTO personnel_leave_allocations(leave_id,personnel_id,known_basis,annual_minutes,unpaid_minutes,portions,basis_revision) VALUES(?,?,?,?,?,?,?) ON CONFLICT(leave_id) DO UPDATE SET personnel_id=excluded.personnel_id,known_basis=excluded.known_basis,annual_minutes=excluded.annual_minutes,unpaid_minutes=excluded.unpaid_minutes,portions=excluded.portions,basis_revision=excluded.basis_revision,updated_at=CURRENT_TIMESTAMP`).bind(after.id,after.personnelId,known?1:0,allocation.annualMinutes,allocation.unpaidMinutes,JSON.stringify(portions),allocation.basisRevision));
  const warning=after.leaveCategory!=='annual'?'':!known?'مانده مرخصی نامشخص است؛ ثبت مستقیم انجام می‌شود و مازاد بدون حقوق حدس زده نمی‌شود.':unpaidMinutes>0?`${unpaidMinutes.toLocaleString('fa-IR')} دقیقه مازاد به‌عنوان مرخصی بدون حقوق ثبت شد؛ محاسبه مبلغ حقوق انجام نشده است.`:'';
  return {fences,statements,allocation,warning};
}
