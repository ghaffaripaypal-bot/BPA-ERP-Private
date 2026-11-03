import {purchaseStageClock,purchaseStageEpisodeSql} from '../../db/purchase-stage-reminders.mjs';
import {isPurchaseTerminal} from './purchase-list-filters.mjs';

/** Read only. Shares the approved reminder's clock and exact audited episode. */
export async function purchaseDelayReadback(db,requests,now=new Date()){
 const ids=requests.filter(row=>['approved','purchasing','awaiting_confirmation','purchased','partially_received'].includes(row.status)).map(row=>row.id);
 const rows=ids.length?(await db.prepare(`SELECT p.id,p.status,p.approved_at,p.purchased_at,(${purchaseStageEpisodeSql}) AS episode_id FROM purchase_requests p WHERE p.id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all()).results:[];
 for(const request of requests){
  const row=rows.find(row=>row.id===request.id),asOf=now.toISOString();
  if(isPurchaseTerminal(request.status)){request.delay={known:true,overdue:false,stage:'closed',asOf};continue;}
  if(!row||row.status!==request.status||!row.episode_id){request.delay={known:false,reason:row?'unproven_episode':'no_stage_clock',asOf};continue;}
  const delivery=['purchased','partially_received'].includes(row.status),stage=delivery?'delivery':'buying';
  const clock=purchaseStageClock(delivery?row.purchased_at:row.approved_at,now),thresholdDays=delivery?10:3;
  request.delay=clock.known?{known:true,stage,workingDays:clock.days,thresholdDays,overdue:clock.days>=thresholdDays,overdueDays:Math.max(0,clock.days-thresholdDays),asOf}:{known:false,stage,reason:clock.reason,asOf};
 }
 return requests;
}
