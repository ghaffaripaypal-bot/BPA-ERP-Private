import {purchaseStageClock,purchaseStageEpisodeSql} from '../../db/purchase-stage-reminders.mjs';
import {isPurchaseTerminal} from './purchase-list-filters.mjs';
import {reportInstantIso} from './report-time.mjs';

const tehranDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'});
const activeStates=new Set(['pending','under_review','approved','purchasing','awaiting_confirmation','purchased','partially_received']);
const calendarDay=date=>{const parts=Object.fromEntries(tehranDay.formatToParts(date).map(part=>[part.type,part.value]));return Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day))/86400000;};
// Audit insertion order is authoritative, including multiple transitions in one second.
// Include malformed transition events so an older valid event cannot hide them.
const statusTransitionSql=`SELECT json_object('before',h.before_data,'after',h.after_data,'at',h.created_at) FROM purchase_request_history h
 WHERE h.purchase_request_id=p.id AND CASE WHEN json_valid(h.before_data) AND json_valid(h.after_data)
 THEN CASE WHEN json_type(h.before_data,'$.status')='text' AND json_type(h.after_data,'$.status')='text'
 THEN json_extract(h.before_data,'$.status')<>json_extract(h.after_data,'$.status')
 ELSE h.action IN ('create','under-review','approve','reject','await-confirmation','start-purchase','mark-purchased','mark-received') END
 ELSE h.action IN ('create','under-review','approve','reject','await-confirmation','start-purchase','mark-purchased','mark-received') END
 ORDER BY h.rowid DESC LIMIT 1`;
function statusAge(row,now){
 const asOf=now.toISOString(),unknown={known:false,asOf};
 if(!row||!activeStates.has(row.status))return unknown;
 let stamp;
 if(row.status_transition){
  try{
   const transition=JSON.parse(row.status_transition),before=JSON.parse(transition.before),after=JSON.parse(transition.after);
   if(!before||!after||typeof before!=='object'||typeof after!=='object'||after.status!==row.status||before.status===after.status)return unknown;
   if(!activeStates.has(before.status)&&!(row.status==='pending'&&before.status===undefined&&transition.at===row.created_at))return unknown;
   stamp=transition.at;
  }catch{return unknown;}
 }else if(row.status==='pending')stamp=row.created_at;
 else return unknown;
 const instant=reportInstantIso(stamp),start=instant?new Date(instant):null;
 if(!start||start>now)return unknown;
 return {known:true,calendarDays:calendarDay(now)-calendarDay(start),changedAt:instant,asOf};
}

/** Read only. Shares the approved reminder's clock and exact audited episode. */
export async function purchaseDelayReadback(db,requests,now=new Date()){
 const ids=requests.filter(row=>!isPurchaseTerminal(row.status)).map(row=>row.id);
 const rows=ids.length?(await db.prepare(`SELECT p.id,p.status,p.created_at,p.approved_at,p.purchased_at,(${purchaseStageEpisodeSql}) AS episode_id,(${statusTransitionSql}) AS status_transition FROM purchase_requests p WHERE p.id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all()).results:[];
 for(const request of requests){
  const row=rows.find(row=>row.id===request.id),asOf=now.toISOString();
  if(isPurchaseTerminal(request.status)){request.delay={known:true,overdue:false,stage:'closed',asOf};continue;}
  const age=statusAge(row?.status===request.status?row:null,now);
  if(!row||row.status!==request.status||!row.episode_id){request.delay={known:false,statusAge:age,reason:row?'unproven_episode':'no_stage_clock',asOf};continue;}
  const delivery=['purchased','partially_received'].includes(row.status),stage=delivery?'delivery':'buying';
  const clock=purchaseStageClock(delivery?row.purchased_at:row.approved_at,now),thresholdDays=delivery?10:3;
  request.delay=clock.known?{known:true,statusAge:age,stage,workingDays:clock.days,thresholdDays,overdue:clock.days>=thresholdDays,overdueDays:Math.max(0,clock.days-thresholdDays),asOf}:{known:false,statusAge:age,stage,reason:clock.reason,asOf};
 }
 return requests;
}
